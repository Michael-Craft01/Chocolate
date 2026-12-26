import prisma from '../lib/prisma.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { decryptSecret, loadTokenKeyring, type TokenKeyring } from '../lib/crypto.js';
import { formatPhoneForMeta, maskPhoneForLog, normalizePhoneToE164 } from '../lib/phone.js';
import {
    B2C_CONSENT_REQUIRED_KINDS,
    buildTemplateComponents,
    buildTokenAad,
    computeLocalDayStartUtc,
    isRetryableMetaError,
    mapMetaTemplateCategory,
    mapMetaTemplateStatus,
    parseMetaErrorResponse,
    shouldRestrictAccountOnMetaError,
    type MessageKindValue,
} from '../lib/whatsappHelpers.js';

const GRAPH_BASE_URL = 'https://graph.facebook.com';
const META_REQUEST_TIMEOUT_MS = 15_000;
const CUSTOMER_CARE_WINDOW_MS = 24 * 60 * 60 * 1000;

export class WhatsAppSendError extends Error {
    public readonly retryable: boolean;
    public readonly suppressed: boolean;
    public readonly httpStatus?: number;
    public readonly metaErrorCode?: number;

    constructor(
        message: string,
        options: {
            retryable: boolean;
            suppressed?: boolean;
            httpStatus?: number;
            metaErrorCode?: number;
        }
    ) {
        super(message);
        this.name = 'WhatsAppSendError';
        this.retryable = options.retryable;
        this.suppressed = Boolean(options.suppressed);
        this.httpStatus = options.httpStatus;
        this.metaErrorCode = options.metaErrorCode;
    }
}

export interface VerifiedPhoneMetadata {
    displayPhoneNumber: string;
    verifiedName: string | null;
    qualityRating: string | null;
}

export interface SendResult {
    metaMessageId: string;
    recipientPhoneE164: string;
}

function getKeyring(): TokenKeyring {
    return loadTokenKeyring(process.env);
}

async function metaGraphFetch(
    path: string,
    accessToken: string,
    init: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<Record<string, unknown>> {
    const version = config.META_GRAPH_API_VERSION;
    const url = `${GRAPH_BASE_URL}/${version}/${path.replace(/^\/+/, '')}`;

    let response: Response;
    try {
        response = await fetch(url, {
            method: init.method ?? 'GET',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
            signal: AbortSignal.timeout(META_REQUEST_TIMEOUT_MS),
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Network error';
        throw new WhatsAppSendError(`Meta Graph API network failure: ${message}`, { retryable: true });
    }

    let json: unknown = null;
    try {
        json = await response.json();
    } catch {
        json = null;
    }

    if (!response.ok) {
        const parsed = parseMetaErrorResponse(json, response.status);
        throw new WhatsAppSendError(
            `Meta Graph API error${parsed.code !== undefined ? ` [${parsed.code}]` : ''}: ${parsed.message}`,
            {
                retryable: isRetryableMetaError(response.status, parsed.code),
                httpStatus: response.status,
                metaErrorCode: parsed.code,
            }
        );
    }

    return (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
}

function decryptAccountToken(account: {
    workspaceId: string;
    phoneNumberId: string;
    encryptedAccessToken: string;
    tokenKeyVersion: number;
}): string {
    const keyring = getKeyring();
    const aad = buildTokenAad(account.workspaceId, account.phoneNumberId);
    return decryptSecret(account.encryptedAccessToken, keyring, account.tokenKeyVersion, aad);
}

async function restrictAccountIfNeeded(
    accountId: string,
    workspaceId: string,
    metaErrorCode?: number,
    reason?: string
): Promise<void> {
    if (!shouldRestrictAccountOnMetaError(metaErrorCode)) return;

    try {
        await prisma.$transaction([
            prisma.whatsAppAccount.update({
                where: { id: accountId },
                data: { status: 'RESTRICTED', autoSendEnabled: false },
            }),
            prisma.auditLog.create({
                data: {
                    workspaceId,
                    action: 'whatsapp.account_restricted',
                    targetType: 'WhatsAppAccount',
                    targetId: accountId,
                    metadata: { metaErrorCode, reason: reason?.slice(0, 300) },
                },
            }),
        ]);
        logger.warn({ accountId, workspaceId, metaErrorCode }, 'WhatsApp account automatically marked RESTRICTED');
    } catch (err) {
        logger.error({ err, accountId }, 'Failed to mark WhatsApp account RESTRICTED');
    }
}

export interface PreSendCheckResult {
    account: {
        id: string;
        workspaceId: string;
        wabaId: string;
        phoneNumberId: string;
        encryptedAccessToken: string;
        tokenKeyVersion: number;
        dailySendCap: number;
        workspace: { id: string; isActive: boolean; timezone: string; countryCode: string };
    };
    recipientPhoneE164: string;
}

/**
 * Enforces every tenant, suppression, consent, account-health, and daily-cap
 * guard BEFORE any outbound WhatsApp API call is made.
 */
export async function assertCanSendMessage(params: {
    whatsappAccountId: string;
    recipientPhone: string;
    messageKind: MessageKindValue;
    subscriberId?: string | null;
    enforceDailyCap?: boolean;
}): Promise<PreSendCheckResult> {
    const account = await prisma.whatsAppAccount.findUnique({
        where: { id: params.whatsappAccountId },
        include: {
            workspace: {
                select: { id: true, isActive: true, timezone: true, countryCode: true },
            },
        },
    });

    if (!account) {
        throw new WhatsAppSendError('WhatsApp account not found', { retryable: false });
    }
    if (!account.workspace.isActive) {
        throw new WhatsAppSendError('Client workspace is paused/inactive', { retryable: false });
    }
    if (account.status !== 'CONNECTED') {
        throw new WhatsAppSendError(`WhatsApp account is ${account.status} and cannot send messages`, { retryable: false });
    }

    let recipientPhoneE164: string;
    try {
        recipientPhoneE164 = normalizePhoneToE164(params.recipientPhone, account.workspace.countryCode || 'ZW');
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid recipient phone number';
        throw new WhatsAppSendError(message, { retryable: false });
    }

    // Check global (workspaceId: null) and workspace-specific suppression lists.
    const suppression = await prisma.suppressionEntry.findFirst({
        where: {
            phoneE164: recipientPhoneE164,
            OR: [
                { workspaceId: null },
                { workspaceId: account.workspaceId },
            ],
        },
        select: { id: true, reason: true, workspaceId: true },
    });

    if (suppression) {
        throw new WhatsAppSendError(
            `Recipient is suppressed (${suppression.reason}${suppression.workspaceId === null ? ', global' : ''})`,
            { retryable: false, suppressed: true }
        );
    }

    // B2C marketing/club messages strictly require OPTED_IN subscriber consent.
    if (B2C_CONSENT_REQUIRED_KINDS.has(params.messageKind)) {
        const subscriber = params.subscriberId
            ? await prisma.subscriber.findFirst({
                  where: { id: params.subscriberId, workspaceId: account.workspaceId },
                  select: { consentStatus: true, phoneE164: true },
              })
            : await prisma.subscriber.findUnique({
                  where: { workspaceId_phoneE164: { workspaceId: account.workspaceId, phoneE164: recipientPhoneE164 } },
                  select: { consentStatus: true, phoneE164: true },
              });

        if (!subscriber || subscriber.consentStatus !== 'OPTED_IN') {
            throw new WhatsAppSendError('Recipient does not have active OPTED_IN consent for this workspace', {
                retryable: false,
                suppressed: true,
            });
        }
    }

    if (params.enforceDailyCap !== false) {
        const dayStartUtc = computeLocalDayStartUtc(account.workspace.timezone || 'Africa/Harare');
        const sentToday = await prisma.outboundMessage.count({
            where: {
                whatsappAccountId: account.id,
                OR: [
                    { status: 'SENDING' },
                    {
                        status: { in: ['SENT', 'DELIVERED', 'READ'] },
                        sentAt: { gte: dayStartUtc },
                    },
                ],
            },
        });
        if (sentToday >= account.dailySendCap) {
            throw new WhatsAppSendError(`Daily send cap reached (${sentToday}/${account.dailySendCap})`, {
                retryable: true,
            });
        }
    }

    return { account, recipientPhoneE164 };
}

/**
 * Verifies per-client Meta Cloud API credentials during onboarding by querying
 * phone number metadata directly from Meta Graph API.
 */
export async function verifyPhoneNumberCredentials(params: {
    phoneNumberId: string;
    accessToken: string;
    defaultCountryCode?: string;
}): Promise<VerifiedPhoneMetadata> {
    const cleanPhoneId = params.phoneNumberId.trim();
    if (!/^\d{5,32}$/.test(cleanPhoneId)) {
        throw new WhatsAppSendError('Invalid Meta phoneNumberId format (expected digits only)', { retryable: false });
    }

    const data = await metaGraphFetch(
        `${cleanPhoneId}?fields=display_phone_number,verified_name,quality_rating`,
        params.accessToken
    );

    const rawDisplay = typeof data.display_phone_number === 'string' ? data.display_phone_number : '';
    const displayPhoneNumber = rawDisplay
        ? normalizePhoneToE164(rawDisplay, params.defaultCountryCode || 'ZW')
        : '';

    return {
        displayPhoneNumber,
        verifiedName: typeof data.verified_name === 'string' ? data.verified_name : null,
        qualityRating: typeof data.quality_rating === 'string' ? data.quality_rating : null,
    };
}

/**
 * Sends a pre-approved Meta WhatsApp template message from a specific client account.
 */
export async function sendTemplateMessage(params: {
    whatsappAccountId: string;
    templateId: string;
    recipientPhone: string;
    messageKind: MessageKindValue;
    subscriberId?: string | null;
    bodyVariables?: string[];
    headerVariables?: string[];
    headerImageUrl?: string;
    enforceDailyCap?: boolean;
}): Promise<SendResult> {
    const { account, recipientPhoneE164 } = await assertCanSendMessage({
        whatsappAccountId: params.whatsappAccountId,
        recipientPhone: params.recipientPhone,
        messageKind: params.messageKind,
        subscriberId: params.subscriberId,
        enforceDailyCap: params.enforceDailyCap,
    });

    const template = await prisma.messageTemplate.findFirst({
        where: {
            id: params.templateId,
            whatsappAccountId: account.id,
            workspaceId: account.workspaceId,
        },
        select: { name: true, language: true, status: true },
    });

    if (!template) {
        throw new WhatsAppSendError('Template not found for this WhatsApp account', { retryable: false });
    }
    if (template.status !== 'APPROVED') {
        throw new WhatsAppSendError(`Template "${template.name}" is ${template.status} (must be APPROVED)`, {
            retryable: false,
        });
    }

    const components = buildTemplateComponents({
        bodyVariables: params.bodyVariables,
        headerVariables: params.headerVariables,
        headerImageUrl: params.headerImageUrl,
    });

    const accessToken = decryptAccountToken(account);
    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: formatPhoneForMeta(recipientPhoneE164),
        type: 'template',
        template: {
            name: template.name,
            language: { code: template.language },
            ...(components.length > 0 ? { components } : {}),
        },
    };

    try {
        const res = await metaGraphFetch(`${account.phoneNumberId}/messages`, accessToken, {
            method: 'POST',
            body: payload,
        });

        const messages = Array.isArray(res.messages) ? res.messages : [];
        const firstMsg = messages[0] as { id?: unknown } | undefined;
        const metaMessageId = typeof firstMsg?.id === 'string' ? firstMsg.id : '';
        if (!metaMessageId) {
            throw new WhatsAppSendError('Meta API accepted request but did not return a message ID', {
                retryable: false,
            });
        }

        logger.info(
            {
                accountId: account.id,
                workspaceId: account.workspaceId,
                to: maskPhoneForLog(recipientPhoneE164),
                template: template.name,
                metaMessageId,
            },
            'WhatsApp template message sent'
        );

        return { metaMessageId, recipientPhoneE164 };
    } catch (err) {
        if (err instanceof WhatsAppSendError) {
            await restrictAccountIfNeeded(account.id, account.workspaceId, err.metaErrorCode, err.message);
        }
        throw err;
    }
}

/**
 * Sends a free-form text reply ONLY inside Meta's 24-hour customer care window
 * (verified via the most recent InboundMessage from this phone to this account).
 */
export async function sendTextReply(params: {
    whatsappAccountId: string;
    recipientPhone: string;
    bodyText: string;
    subscriberId?: string | null;
    enforceDailyCap?: boolean;
}): Promise<SendResult> {
    const trimmedBody = params.bodyText.trim();
    if (!trimmedBody || trimmedBody.length > 4096) {
        throw new WhatsAppSendError('Reply text must be between 1 and 4096 characters', { retryable: false });
    }

    const { account, recipientPhoneE164 } = await assertCanSendMessage({
        whatsappAccountId: params.whatsappAccountId,
        recipientPhone: params.recipientPhone,
        messageKind: 'SERVICE_REPLY',
        subscriberId: params.subscriberId,
        enforceDailyCap: params.enforceDailyCap,
    });

    const cutoff = new Date(Date.now() - CUSTOMER_CARE_WINDOW_MS);
    const recentInbound = await prisma.inboundMessage.findFirst({
        where: {
            whatsappAccountId: account.id,
            fromPhoneE164: recipientPhoneE164,
            receivedAt: { gte: cutoff },
        },
        select: { id: true },
    });

    if (!recentInbound) {
        throw new WhatsAppSendError(
            'No inbound message from this recipient within the last 24 hours; use an approved template instead.',
            { retryable: false }
        );
    }

    const accessToken = decryptAccountToken(account);
    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: formatPhoneForMeta(recipientPhoneE164),
        type: 'text',
        text: { preview_url: false, body: trimmedBody },
    };

    try {
        const res = await metaGraphFetch(`${account.phoneNumberId}/messages`, accessToken, {
            method: 'POST',
            body: payload,
        });

        const messages = Array.isArray(res.messages) ? res.messages : [];
        const firstMsg = messages[0] as { id?: unknown } | undefined;
        const metaMessageId = typeof firstMsg?.id === 'string' ? firstMsg.id : '';
        if (!metaMessageId) {
            throw new WhatsAppSendError('Meta API accepted reply but did not return a message ID', {
                retryable: false,
            });
        }

        return { metaMessageId, recipientPhoneE164 };
    } catch (err) {
        if (err instanceof WhatsAppSendError) {
            await restrictAccountIfNeeded(account.id, account.workspaceId, err.metaErrorCode, err.message);
        }
        throw err;
    }
}

/**
 * Syncs approved/pending/rejected message templates from Meta Graph API
 * for a single client WhatsApp account.
 */
export async function syncTemplatesForAccount(whatsappAccountId: string): Promise<{ syncedCount: number }> {
    const account = await prisma.whatsAppAccount.findUnique({
        where: { id: whatsappAccountId },
    });
    if (!account) {
        throw new WhatsAppSendError('WhatsApp account not found', { retryable: false });
    }

    const accessToken = decryptAccountToken(account);
    let syncedCount = 0;

    try {
        const data = await metaGraphFetch(
            `${account.wabaId}/message_templates?fields=id,name,language,category,status,components,rejected_reason&limit=100`,
            accessToken
        );

        const templates = Array.isArray(data.data) ? data.data : [];
        const now = new Date();

        for (const rawTpl of templates) {
            if (!rawTpl || typeof rawTpl !== 'object') continue;
            const tpl = rawTpl as Record<string, unknown>;
            const name = typeof tpl.name === 'string' ? tpl.name.trim() : '';
            const language = typeof tpl.language === 'string' ? tpl.language.trim() : 'en';
            if (!name) continue;

            const components = Array.isArray(tpl.components) ? tpl.components : [];
            const bodyComp = components.find((c) => c && typeof c === 'object' && (c as Record<string, unknown>).type === 'BODY') as Record<string, unknown> | undefined;
            const footerComp = components.find((c) => c && typeof c === 'object' && (c as Record<string, unknown>).type === 'FOOTER') as Record<string, unknown> | undefined;
            const buttonsComp = components.find((c) => c && typeof c === 'object' && (c as Record<string, unknown>).type === 'BUTTONS') as Record<string, unknown> | undefined;

            const bodyText = typeof bodyComp?.text === 'string' ? bodyComp.text : '';
            const footerText = typeof footerComp?.text === 'string' ? footerComp.text : null;
            const buttons = Array.isArray(buttonsComp?.buttons) ? buttonsComp.buttons : undefined;

            await prisma.messageTemplate.upsert({
                where: {
                    whatsappAccountId_name_language: {
                        whatsappAccountId: account.id,
                        name,
                        language,
                    },
                },
                update: {
                    metaTemplateId: typeof tpl.id === 'string' ? tpl.id : null,
                    category: mapMetaTemplateCategory(typeof tpl.category === 'string' ? tpl.category : undefined),
                    status: mapMetaTemplateStatus(typeof tpl.status === 'string' ? tpl.status : undefined),
                    bodyText,
                    footerText,
                    buttons: buttons as object | undefined,
                    rejectionReason: typeof tpl.rejected_reason === 'string' ? tpl.rejected_reason : null,
                    lastSyncedAt: now,
                },
                create: {
                    workspaceId: account.workspaceId,
                    whatsappAccountId: account.id,
                    metaTemplateId: typeof tpl.id === 'string' ? tpl.id : null,
                    name,
                    language,
                    category: mapMetaTemplateCategory(typeof tpl.category === 'string' ? tpl.category : undefined),
                    status: mapMetaTemplateStatus(typeof tpl.status === 'string' ? tpl.status : undefined),
                    bodyText,
                    footerText,
                    buttons: buttons as object | undefined,
                    rejectionReason: typeof tpl.rejected_reason === 'string' ? tpl.rejected_reason : null,
                    lastSyncedAt: now,
                },
            });
            syncedCount++;
        }

        await prisma.auditLog.create({
            data: {
                workspaceId: account.workspaceId,
                action: 'whatsapp.templates_synced',
                targetType: 'WhatsAppAccount',
                targetId: account.id,
                metadata: { syncedCount },
            },
        });

        return { syncedCount };
    } catch (err) {
        if (err instanceof WhatsAppSendError) {
            await restrictAccountIfNeeded(account.id, account.workspaceId, err.metaErrorCode, err.message);
        }
        throw err;
    }
}
