/**
 * Pure, side-effect-free helpers for Meta WhatsApp Cloud API integration,
 * webhook parsing, opt-out compliance detection, status transitions, and local-day math.
 */

export type OutboundStatusValue =
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'QUEUED'
    | 'SENDING'
    | 'SENT'
    | 'DELIVERED'
    | 'READ'
    | 'FAILED'
    | 'CANCELED'
    | 'SUPPRESSED';

export type TemplateStatusValue =
    | 'DRAFT'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'REJECTED'
    | 'PAUSED';

export type TemplateCategoryValue = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';

export type MessageKindValue =
    | 'B2B_GROUP_INVITE'
    | 'VIP_WELCOME'
    | 'VIP_BROADCAST'
    | 'BIRTHDAY_OFFER'
    | 'REVIEW_REQUEST'
    | 'SERVICE_REPLY';

export const B2C_CONSENT_REQUIRED_KINDS: ReadonlySet<MessageKindValue> = new Set([
    'VIP_WELCOME',
    'VIP_BROADCAST',
    'BIRTHDAY_OFFER',
    'REVIEW_REQUEST',
]);

/**
 * Builds deterministic Additional Authenticated Data (AAD) binding an encrypted
 * Meta access token to its exact workspace and phoneNumberId row.
 */
export function buildTokenAad(workspaceId: string, phoneNumberId: string): string {
    return `wa-token:${workspaceId.trim()}:${phoneNumberId.trim()}`;
}

const OPT_OUT_EXACT_PHRASES: ReadonlySet<string> = new Set([
    'stop',
    'stopall',
    'stop all',
    'stop messaging',
    'stop messages',
    'unsubscribe',
    'unsub',
    'optout',
    'opt out',
    'cancel',
    'end',
    'quit',
    'remove',
    'remove me',
    'do not message',
    'donotmessage',
    'dont message',
    'no more',
    'no more messages',
    'leave me alone',
]);

/**
 * Strict opt-out command detector matching industry WhatsApp/SMS compliance keywords.
 * Avoids false positives in conversational sentences (e.g. "Please stop by at 6pm").
 */
export function isOptOutKeyword(text: string | null | undefined): boolean {
    if (typeof text !== 'string') return false;
    const normalized = text
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!normalized) return false;
    return OPT_OUT_EXACT_PHRASES.has(normalized);
}

/**
 * Outbound delivery state ranking used to prevent out-of-order webhooks
 * from regressing status (e.g. READ -> DELIVERED).
 */
const DELIVERY_RANK: Readonly<Partial<Record<OutboundStatusValue, number>>> = {
    PENDING_APPROVAL: 0,
    APPROVED: 1,
    QUEUED: 2,
    SENDING: 3,
    SENT: 4,
    DELIVERED: 5,
    READ: 6,
};

export function mapWebhookStatus(rawStatus: string): 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | null {
    switch (rawStatus.toLowerCase()) {
        case 'sent':
            return 'SENT';
        case 'delivered':
            return 'DELIVERED';
        case 'read':
            return 'READ';
        case 'failed':
            return 'FAILED';
        default:
            return null;
    }
}

export function shouldAdvanceOutboundStatus(
    current: OutboundStatusValue,
    incoming: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'
): boolean {
    if (current === 'CANCELED' || current === 'SUPPRESSED') {
        return false;
    }
    if (incoming === 'FAILED') {
        // Never downgrade a message that was already delivered or read.
        return current !== 'DELIVERED' && current !== 'READ' && current !== 'FAILED';
    }
    if (current === 'FAILED') {
        // Allow Meta late delivery/read recovery if it actually went through.
        return incoming === 'DELIVERED' || incoming === 'READ';
    }
    const currentRank = DELIVERY_RANK[current] ?? -1;
    const incomingRank = DELIVERY_RANK[incoming] ?? -1;
    return incomingRank > currentRank;
}

export interface WebhookStatusEvent {
    phoneNumberId: string;
    wabaId: string;
    metaMessageId: string;
    status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    timestamp: Date;
    recipientId?: string;
    errorSummary?: string;
}

export interface WebhookInboundEvent {
    phoneNumberId: string;
    wabaId: string;
    metaMessageId: string;
    fromRaw: string;
    contactName?: string;
    messageType: string;
    bodyText: string | null;
    receivedAt: Date;
    rawPayload: Record<string, unknown>;
}

export interface WebhookQualityEvent {
    phoneNumberId?: string;
    wabaId: string;
    displayPhoneNumber?: string;
    event: string;
    currentLimit?: string;
}

export interface ParsedMetaWebhook {
    statuses: WebhookStatusEvent[];
    inboundMessages: WebhookInboundEvent[];
    qualityUpdates: WebhookQualityEvent[];
}

function parseUnixTimestamp(value: unknown): Date {
    const seconds = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
    if (Number.isFinite(seconds) && seconds > 0) {
        return new Date(seconds * 1000);
    }
    return new Date();
}

export function extractInboundMessageText(message: Record<string, unknown>): string | null {
    const type = typeof message.type === 'string' ? message.type : '';
    if (type === 'text') {
        const textObj = message.text as Record<string, unknown> | undefined;
        return typeof textObj?.body === 'string' ? textObj.body : null;
    }
    if (type === 'button') {
        const buttonObj = message.button as Record<string, unknown> | undefined;
        if (typeof buttonObj?.text === 'string') return buttonObj.text;
        if (typeof buttonObj?.payload === 'string') return buttonObj.payload;
        return null;
    }
    if (type === 'interactive') {
        const interactive = message.interactive as Record<string, unknown> | undefined;
        const buttonReply = interactive?.button_reply as Record<string, unknown> | undefined;
        if (typeof buttonReply?.title === 'string') return buttonReply.title;
        if (typeof buttonReply?.id === 'string') return buttonReply.id;
        const listReply = interactive?.list_reply as Record<string, unknown> | undefined;
        if (typeof listReply?.title === 'string') return listReply.title;
        if (typeof listReply?.id === 'string') return listReply.id;
        return null;
    }
    return null;
}

/**
 * Parses a verified Meta WhatsApp Business webhook JSON payload into typed events.
 * Gracefully skips unrelated fields or malformed items without throwing.
 */
export function parseMetaWebhookPayload(payload: unknown): ParsedMetaWebhook {
    const result: ParsedMetaWebhook = {
        statuses: [],
        inboundMessages: [],
        qualityUpdates: [],
    };

    if (!payload || typeof payload !== 'object') return result;
    const root = payload as Record<string, unknown>;
    if (root.object !== 'whatsapp_business_account') return result;

    const entries = Array.isArray(root.entry) ? root.entry : [];
    for (const rawEntry of entries) {
        if (!rawEntry || typeof rawEntry !== 'object') continue;
        const entry = rawEntry as Record<string, unknown>;
        const wabaId = typeof entry.id === 'string' ? entry.id : '';
        const changes = Array.isArray(entry.changes) ? entry.changes : [];

        for (const rawChange of changes) {
            if (!rawChange || typeof rawChange !== 'object') continue;
            const change = rawChange as Record<string, unknown>;
            const field = typeof change.field === 'string' ? change.field : '';
            const value = (change.value && typeof change.value === 'object')
                ? (change.value as Record<string, unknown>)
                : null;
            if (!value) continue;

            if (field === 'phone_number_quality_update') {
                result.qualityUpdates.push({
                    wabaId,
                    displayPhoneNumber: typeof value.display_phone_number === 'string' ? value.display_phone_number : undefined,
                    event: typeof value.event === 'string' ? value.event : 'UNKNOWN',
                    currentLimit: typeof value.current_limit === 'string' ? value.current_limit : undefined,
                });
                continue;
            }

            if (field !== 'messages') continue;

            const metadata = (value.metadata && typeof value.metadata === 'object')
                ? (value.metadata as Record<string, unknown>)
                : null;
            const phoneNumberId = typeof metadata?.phone_number_id === 'string' ? metadata.phone_number_id : '';
            if (!phoneNumberId) continue;

            const statuses = Array.isArray(value.statuses) ? value.statuses : [];
            for (const rawStatus of statuses) {
                if (!rawStatus || typeof rawStatus !== 'object') continue;
                const st = rawStatus as Record<string, unknown>;
                const metaMessageId = typeof st.id === 'string' ? st.id : '';
                const mappedStatus = typeof st.status === 'string' ? mapWebhookStatus(st.status) : null;
                if (!metaMessageId || !mappedStatus) continue;

                let errorSummary: string | undefined;
                if (mappedStatus === 'FAILED' && Array.isArray(st.errors) && st.errors.length > 0) {
                    const firstErr = st.errors[0] as Record<string, unknown>;
                    const code = firstErr?.code !== undefined ? String(firstErr.code) : 'unknown';
                    const title = typeof firstErr?.title === 'string' ? firstErr.title : 'Delivery failed';
                    const details = (firstErr?.error_data as Record<string, unknown> | undefined)?.details;
                    errorSummary = `[${code}] ${title}${typeof details === 'string' ? `: ${details}` : ''}`.slice(0, 500);
                }

                result.statuses.push({
                    phoneNumberId,
                    wabaId,
                    metaMessageId,
                    status: mappedStatus,
                    timestamp: parseUnixTimestamp(st.timestamp),
                    recipientId: typeof st.recipient_id === 'string' ? st.recipient_id : undefined,
                    errorSummary,
                });
            }

            const contactNames = new Map<string, string>();
            const contacts = Array.isArray(value.contacts) ? value.contacts : [];
            for (const rawContact of contacts) {
                if (!rawContact || typeof rawContact !== 'object') continue;
                const c = rawContact as Record<string, unknown>;
                const waId = typeof c.wa_id === 'string' ? c.wa_id.trim() : '';
                const profile = c.profile && typeof c.profile === 'object' ? (c.profile as Record<string, unknown>) : null;
                const name = typeof profile?.name === 'string' ? profile.name.trim().slice(0, 120) : '';
                if (waId && name) {
                    contactNames.set(waId, name);
                }
            }

            const messages = Array.isArray(value.messages) ? value.messages : [];
            for (const rawMsg of messages) {
                if (!rawMsg || typeof rawMsg !== 'object') continue;
                const msg = rawMsg as Record<string, unknown>;
                const metaMessageId = typeof msg.id === 'string' ? msg.id : '';
                const fromRaw = typeof msg.from === 'string' ? msg.from : '';
                if (!metaMessageId || !fromRaw) continue;

                result.inboundMessages.push({
                    phoneNumberId,
                    wabaId,
                    metaMessageId,
                    fromRaw,
                    contactName: contactNames.get(fromRaw),
                    messageType: typeof msg.type === 'string' ? msg.type : 'unknown',
                    bodyText: extractInboundMessageText(msg),
                    receivedAt: parseUnixTimestamp(msg.timestamp),
                    rawPayload: msg,
                });
            }
        }
    }

    return result;
}

export function mapMetaTemplateStatus(rawStatus: string | undefined): TemplateStatusValue {
    switch ((rawStatus || '').toUpperCase()) {
        case 'APPROVED':
            return 'APPROVED';
        case 'PENDING':
        case 'IN_APPEAL':
        case 'PENDING_DELETION':
            return 'PENDING_APPROVAL';
        case 'REJECTED':
        case 'DISABLED':
        case 'FLAGGED':
            return 'REJECTED';
        case 'PAUSED':
        case 'LIMIT_EXCEEDED':
            return 'PAUSED';
        default:
            return 'DRAFT';
    }
}

export function mapMetaTemplateCategory(rawCategory: string | undefined): TemplateCategoryValue {
    switch ((rawCategory || '').toUpperCase()) {
        case 'UTILITY':
            return 'UTILITY';
        case 'AUTHENTICATION':
            return 'AUTHENTICATION';
        default:
            return 'MARKETING';
    }
}

const RETRYABLE_META_ERROR_CODES: ReadonlySet<number> = new Set([
    1,      // Unknown transient API error
    2,      // Temporary service issue
    4,      // Application request limit reached
    17,     // User request limit reached
    130429, // Rate limit hit
    131048, // Spam rate limit (back off)
    131056, // Pair rate limit hit
    133004, // Server temporarily unavailable
]);

const ACCOUNT_RESTRICTING_META_CODES: ReadonlySet<number> = new Set([
    190, // Invalid/expired access token
    368, // Temporarily blocked for policies violations
]);

export function isRetryableMetaError(httpStatus: number, metaErrorCode?: number): boolean {
    if (httpStatus === 429 || httpStatus >= 500) return true;
    if (metaErrorCode !== undefined && RETRYABLE_META_ERROR_CODES.has(metaErrorCode)) return true;
    return false;
}

export function shouldRestrictAccountOnMetaError(metaErrorCode?: number): boolean {
    return metaErrorCode !== undefined && ACCOUNT_RESTRICTING_META_CODES.has(metaErrorCode);
}

/**
 * Extracts a safe, concise error summary from a Meta Graph API JSON error response
 * without leaking access tokens or HTTP headers.
 */
export function parseMetaErrorResponse(body: unknown, fallbackStatus: number): {
    code?: number;
    subcode?: number;
    message: string;
} {
    if (body && typeof body === 'object' && 'error' in body) {
        const err = (body as { error?: Record<string, unknown> }).error;
        if (err && typeof err === 'object') {
            const code = typeof err.code === 'number' ? err.code : undefined;
            const subcode = typeof err.error_subcode === 'number' ? err.error_subcode : undefined;
            const msg = typeof err.message === 'string' ? err.message : `Meta API HTTP ${fallbackStatus}`;
            return {
                code,
                subcode,
                message: msg.replace(/EA[A-Za-z0-9_-]{20,}/g, '[REDACTED_TOKEN]').slice(0, 400),
            };
        }
    }
    return { message: `Meta API HTTP ${fallbackStatus}` };
}

/**
 * Counts the highest positional Meta template placeholder (`{{1}}`, `{{2}}`, ...)
 * present in a template body. Returns 0 when the template has no body placeholders.
 */
export function countTemplateBodyPlaceholders(bodyText: string | null | undefined): number {
    if (typeof bodyText !== 'string' || !bodyText) return 0;
    const matches = bodyText.matchAll(/\{\{(\d+)\}\}/g);
    let maxIdx = 0;
    for (const m of matches) {
        const idx = Number.parseInt(m[1] ?? '0', 10);
        if (Number.isSafeInteger(idx) && idx > maxIdx && idx <= 20) {
            maxIdx = idx;
        }
    }
    return maxIdx;
}

/**
 * Sanitizes a single Meta WhatsApp template text parameter:
 * Meta rejects empty parameters, newlines/tabs, and >3 consecutive spaces (#131008 / #132018).
 */
export function sanitizeMetaTemplateParam(value: unknown, fallback = 'Guest', maxLength = 500): string {
    const raw = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    const cleaned = raw
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, maxLength);
    if (cleaned) return cleaned;
    return fallback.replace(/\s+/g, ' ').trim().slice(0, maxLength) || '-';
}

/**
 * Aligns candidate body variables to the exact placeholder count required by `bodyText`
 * so Meta Graph API never rejects a send with #132000 (parameter count mismatch).
 */
export function alignTemplateBodyVariables(
    bodyText: string | null | undefined,
    candidates: readonly string[] | undefined,
    fallback = 'Guest'
): string[] {
    const expected = countTemplateBodyPlaceholders(bodyText);
    if (expected === 0) return [];

    const source = Array.isArray(candidates) ? candidates : [];
    const aligned: string[] = [];
    for (let i = 0; i < expected; i++) {
        const raw = source[i] ?? source[source.length - 1] ?? fallback;
        aligned.push(sanitizeMetaTemplateParam(raw, fallback));
    }
    return aligned;
}

/**
 * Builds the `components` array for a Meta WhatsApp template send payload.
 */
export function buildTemplateComponents(params: {
    bodyVariables?: string[];
    headerVariables?: string[];
    headerImageUrl?: string;
}): Array<Record<string, unknown>> {
    const components: Array<Record<string, unknown>> = [];

    if (params.headerImageUrl) {
        components.push({
            type: 'header',
            parameters: [{ type: 'image', image: { link: params.headerImageUrl } }],
        });
    } else if (params.headerVariables && params.headerVariables.length > 0) {
        components.push({
            type: 'header',
            parameters: params.headerVariables.map((text) => ({
                type: 'text',
                text: sanitizeMetaTemplateParam(text, '-'),
            })),
        });
    }

    if (params.bodyVariables && params.bodyVariables.length > 0) {
        components.push({
            type: 'body',
            parameters: params.bodyVariables.map((text) => ({
                type: 'text',
                text: sanitizeMetaTemplateParam(text, '-'),
            })),
        });
    }

    return components;
}

/**
 * Computes the UTC Date representing 00:00:00 local midnight in the given IANA timezone.
 * Used to enforce `dailySendCap` per client's real local day (e.g. Africa/Harare).
 */
export function computeLocalDayStartUtc(timeZone: string, now: Date = new Date()): Date {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });

    const parts: Record<string, number> = {};
    for (const part of formatter.formatToParts(now)) {
        if (part.type !== 'literal') {
            parts[part.type] = Number.parseInt(part.value, 10);
        }
    }

    // Reconstruct local wall clock as if it were UTC to derive the timezone offset at `now`.
    const localAsUtcMs = Date.UTC(
        parts.year ?? now.getUTCFullYear(),
        (parts.month ?? now.getUTCMonth() + 1) - 1,
        parts.day ?? now.getUTCDate(),
        parts.hour ?? now.getUTCHours(),
        parts.minute ?? now.getUTCMinutes(),
        parts.second ?? now.getUTCSeconds()
    );
    const offsetMs = localAsUtcMs - Math.floor(now.getTime() / 1000) * 1000;

    const localMidnightAsUtcMs = Date.UTC(
        parts.year ?? now.getUTCFullYear(),
        (parts.month ?? now.getUTCMonth() + 1) - 1,
        parts.day ?? now.getUTCDate(),
        0,
        0,
        0
    );

    return new Date(localMidnightAsUtcMs - offsetMs);
}

/**
 * Removes sensitive token fields before returning a WhatsAppAccount record via API.
 */
export function redactWhatsAppAccount<T extends Record<string, unknown>>(account: T): Omit<T, 'encryptedAccessToken'> & { hasAccessToken: boolean } {
    const { encryptedAccessToken, ...safe } = account;
    return {
        ...safe,
        hasAccessToken: typeof encryptedAccessToken === 'string' && encryptedAccessToken.length > 0,
    };
}
