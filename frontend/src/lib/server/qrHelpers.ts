import crypto from 'node:crypto';

/**
 * Pure, side-effect-free helpers for the NFC/QR VIP Diner Club, single-use
 * vouchers, safe Google review links, and public endpoint rate limiting.
 */

// Unambiguous Base32 alphabet (excludes 0, O, 1, I, L) for easy staff reading & typing.
const VOUCHER_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const QR_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{2,47}$/;
const VOUCHER_CODE_PATTERN = /^[A-Z0-9]{2,6}-[A-Z0-9]{4,10}$/;

export function isValidQrSlug(code: unknown): code is string {
    return typeof code === 'string' && QR_SLUG_PATTERN.test(code);
}

export function isValidVoucherCode(code: unknown): code is string {
    return typeof code === 'string' && VOUCHER_CODE_PATTERN.test(code);
}

export function generateQrSlug(label: string, randomHex?: string): string {
    const base = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24) || 'vip';
    const suffix = (randomHex ?? crypto.randomBytes(3).toString('hex'))
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 6);
    const slug = `${base}-${suffix}`;
    return slug.length >= 3 ? slug.slice(0, 48) : `${slug}vip`.slice(0, 48);
}

/**
 * Generates a collision-resistant human-readable voucher code (e.g. "PAB-7K2M9Q").
 * With 6 chars from a 31-char alphabet: 31^6 = 887,503,681 combinations per prefix.
 */
export function generateVoucherCode(workspaceSlug: string, length = 6): string {
    const prefix = workspaceSlug
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4) || 'VIP';

    const safeLength = Math.min(10, Math.max(4, length));
    const randomBytes = crypto.randomBytes(safeLength);
    let body = '';
    for (let i = 0; i < safeLength; i++) {
        const byte = randomBytes[i] ?? 0;
        body += VOUCHER_ALPHABET[byte % VOUCHER_ALPHABET.length];
    }
    return `${prefix}-${body}`;
}

export function normalizeVoucherCodeInput(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const normalized = raw.trim().toUpperCase().replace(/\s+/g, '');
    return isValidVoucherCode(normalized) ? normalized : null;
}

export function isQrCodeAvailable(
    qr: {
        isActive: boolean;
        expiresAt: Date | null;
        workspace: { isActive: boolean };
    },
    now: Date = new Date()
): boolean {
    if (!qr.isActive || !qr.workspace.isActive) return false;
    if (qr.expiresAt && qr.expiresAt.getTime() <= now.getTime()) return false;
    return true;
}

export function isVoucherRedeemable(
    voucher: { status: string; expiresAt: Date | null },
    now: Date = new Date()
): boolean {
    if (voucher.status !== 'ISSUED') return false;
    if (voucher.expiresAt && voucher.expiresAt.getTime() <= now.getTime()) return false;
    return true;
}

/**
 * Strictly validates that an external review link uses HTTPS so public confirmation
 * pages can never render javascript:, data:, or insecure http: redirect targets.
 */
export function getSafeHttpsUrl(rawUrl: string | null | undefined): string | null {
    if (typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return null;
        if (!parsed.hostname) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

export function buildPublicOptInUrl(frontendUrl: string, code: string): string {
    const cleanBase = frontendUrl.replace(/\/+$/, '');
    return `${cleanBase}/c/${encodeURIComponent(code)}`;
}

/**
 * Cleans a diner's first name: collapses whitespace, strips control chars,
 * rejects angle brackets (HTML/script injection), and bounds length.
 */
export function sanitizeFirstName(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleaned || cleaned.length > 60) return null;
    if (/[<>]/.test(cleaned)) return null;
    return cleaned;
}

export function isValidBirthdayMonth(value: unknown): value is number | null | undefined {
    if (value === undefined || value === null || value === '') return true;
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12;
}

export function buildWelcomeMessagePreview(params: {
    firstName: string;
    workspaceName: string;
    perkTitle: string;
    voucherCode: string;
    googleReviewUrl?: string | null;
}): string {
    const lines = [
        `Hi ${params.firstName}! Welcome to ${params.workspaceName} Member Club.`,
        `Your perk: ${params.perkTitle}`,
        `Voucher code: ${params.voucherCode} (show to staff to redeem).`,
    ];
    const safeReview = getSafeHttpsUrl(params.googleReviewUrl);
    if (safeReview) {
        lines.push(`Enjoyed your visit? Share an honest review: ${safeReview}`);
    }
    lines.push('Reply STOP anytime to opt out.');
    return lines.join('\n');
}

export interface RateLimitDecision {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
}

/**
 * Bounded in-memory sliding-window rate limiter for public NFC/QR endpoints.
 * Replace with Redis/Upstash when scaling across multiple server instances.
 */
export class SlidingWindowRateLimiter {
    private readonly buckets = new Map<string, number[]>();
    private readonly windowMs: number;
    private readonly maxRequests: number;
    private readonly maxBuckets: number;

    constructor(options: { windowMs: number; maxRequests: number; maxBuckets?: number }) {
        this.windowMs = options.windowMs;
        this.maxRequests = options.maxRequests;
        this.maxBuckets = options.maxBuckets ?? 10_000;
    }

    public check(key: string, nowMs: number = Date.now()): RateLimitDecision {
        const cutoff = nowMs - this.windowMs;
        const timestamps = this.buckets.get(key) ?? [];
        const active = timestamps.filter((t) => t > cutoff);

        if (active.length >= this.maxRequests) {
            const oldest = active[0] ?? nowMs;
            const retryAfterMs = Math.max(1000, this.windowMs - (nowMs - oldest));
            this.buckets.set(key, active);
            return {
                allowed: false,
                remaining: 0,
                retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
            };
        }

        active.push(nowMs);
        this.buckets.set(key, active);

        if (this.buckets.size > this.maxBuckets) {
            this.prune(nowMs);
        }

        return {
            allowed: true,
            remaining: Math.max(0, this.maxRequests - active.length),
            retryAfterSeconds: 0,
        };
    }

    private prune(nowMs: number): void {
        const cutoff = nowMs - this.windowMs;
        for (const [bucketKey, timestamps] of this.buckets.entries()) {
            const fresh = timestamps.filter((t) => t > cutoff);
            if (fresh.length === 0) {
                this.buckets.delete(bucketKey);
            } else {
                this.buckets.set(bucketKey, fresh);
            }
        }
        // Hard cap eviction if still oversized under attack
        while (this.buckets.size > this.maxBuckets) {
            const firstKey = this.buckets.keys().next().value;
            if (firstKey === undefined) break;
            this.buckets.delete(firstKey);
        }
    }
}
