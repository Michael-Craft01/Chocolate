/**
 * Pure, side-effect-free scheduling and pacing math for the spaced per-account
 * WhatsApp dispatch engine (e.g. ~30 msgs/day spaced 12-24 min during business hours).
 */

export function getLocalHour(timeZone: string, now: Date = new Date()): number {
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        hourCycle: 'h23',
    });
    const hourStr = formatter.format(now);
    const parsed = Number.parseInt(hourStr, 10);
    return Number.isFinite(parsed) ? parsed % 24 : now.getUTCHours();
}

export function isInsideSendWindow(params: {
    timeZone: string;
    startHour: number;
    endHour: number;
    now?: Date;
}): boolean {
    const hour = getLocalHour(params.timeZone, params.now ?? new Date());
    if (params.endHour <= params.startHour) return false;
    return hour >= params.startHour && hour < params.endHour;
}

export function computeRandomGapMs(
    minGapMinutes: number,
    maxGapMinutes: number,
    randomFn: () => number = Math.random
): number {
    const safeMin = Math.max(1, minGapMinutes);
    const safeMax = Math.max(safeMin, maxGapMinutes);
    const r = Math.min(1, Math.max(0, randomFn()));
    const gapMinutes = safeMin + r * (safeMax - safeMin);
    return Math.round(gapMinutes * 60_000);
}

export function hasMinimumGapElapsed(
    lastSentAt: Date | null | undefined,
    minGapMinutes: number,
    now: Date = new Date()
): boolean {
    if (!lastSentAt) return true;
    const minMs = Math.max(1, minGapMinutes) * 60_000;
    return now.getTime() - lastSentAt.getTime() >= minMs;
}

/**
 * Exponential retry backoff with cap (attempt 1 -> ~2m, attempt 2 -> ~6m, attempt 3 -> ~18m, max 60m).
 */
export function computeRetryBackoffMs(attempts: number, randomFn: () => number = Math.random): number {
    const safeAttempt = Math.max(1, attempts);
    const baseMinutes = Math.min(60, 2 * Math.pow(3, safeAttempt - 1));
    const jitterMultiplier = 0.85 + Math.min(1, Math.max(0, randomFn())) * 0.3; // +/-15%
    return Math.round(baseMinutes * jitterMultiplier * 60_000);
}

export type DispatchSkipReason =
    | 'WORKSPACE_INACTIVE'
    | 'ACCOUNT_NOT_CONNECTED'
    | 'AUTO_SEND_DISABLED'
    | 'DAILY_CAP_REACHED'
    | 'OUTSIDE_SEND_WINDOW'
    | 'MIN_GAP_NOT_ELAPSED';

export interface AccountDispatchEligibility {
    eligible: boolean;
    reason?: DispatchSkipReason;
}

export function canAccountDispatchNow(params: {
    workspaceIsActive: boolean;
    accountStatus: string;
    autoSendEnabled: boolean;
    sentToday: number;
    dailySendCap: number;
    timeZone: string;
    sendWindowStartHour: number;
    sendWindowEndHour: number;
    lastSentAt: Date | null;
    minGapMinutes: number;
    now?: Date;
}): AccountDispatchEligibility {
    const now = params.now ?? new Date();

    if (!params.workspaceIsActive) {
        return { eligible: false, reason: 'WORKSPACE_INACTIVE' };
    }
    if (params.accountStatus !== 'CONNECTED') {
        return { eligible: false, reason: 'ACCOUNT_NOT_CONNECTED' };
    }
    if (!params.autoSendEnabled) {
        return { eligible: false, reason: 'AUTO_SEND_DISABLED' };
    }
    if (params.sentToday >= params.dailySendCap) {
        return { eligible: false, reason: 'DAILY_CAP_REACHED' };
    }
    if (
        !isInsideSendWindow({
            timeZone: params.timeZone,
            startHour: params.sendWindowStartHour,
            endHour: params.sendWindowEndHour,
            now,
        })
    ) {
        return { eligible: false, reason: 'OUTSIDE_SEND_WINDOW' };
    }
    if (!hasMinimumGapElapsed(params.lastSentAt, params.minGapMinutes, now)) {
        return { eligible: false, reason: 'MIN_GAP_NOT_ELAPSED' };
    }

    return { eligible: true };
}

/**
 * Suggests a natural jittered gap range so `dailySendCap` messages spread evenly
 * across [windowStartHour, windowEndHour) (e.g. 30 msgs in 09:00-18:00 -> 12-24 min).
 */
export function recommendGapRange(
    dailySendCap: number,
    windowStartHour: number,
    windowEndHour: number
): { avgGapMinutes: number; minGapMinutes: number; maxGapMinutes: number } {
    const safeCap = Math.max(1, dailySendCap);
    const windowMinutes = Math.max(60, (windowEndHour - windowStartHour) * 60);
    const avgGapMinutes = Math.max(1, Math.round(windowMinutes / safeCap));
    const minGapMinutes = Math.max(1, Math.floor(avgGapMinutes * 0.67));
    const maxGapMinutes = Math.max(minGapMinutes + 1, Math.ceil(avgGapMinutes * 1.33));
    return { avgGapMinutes, minGapMinutes, maxGapMinutes };
}

/**
 * Returns the UTC timestamp of the next send window start (today if still before
 * startHour, otherwise tomorrow at startHour local time).
 */
export function computeNextWindowStartUtc(
    timeZone: string,
    startHour: number,
    now: Date = new Date()
): Date {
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

    const localAsUtcMs = Date.UTC(
        parts.year ?? now.getUTCFullYear(),
        (parts.month ?? now.getUTCMonth() + 1) - 1,
        parts.day ?? now.getUTCDate(),
        parts.hour ?? now.getUTCHours(),
        parts.minute ?? now.getUTCMinutes(),
        parts.second ?? now.getUTCSeconds()
    );
    const offsetMs = localAsUtcMs - Math.floor(now.getTime() / 1000) * 1000;

    const currentHour = parts.hour ?? 0;
    const dayOffset = currentHour >= startHour ? 1 : 0;

    const targetLocalAsUtcMs = Date.UTC(
        parts.year ?? now.getUTCFullYear(),
        (parts.month ?? now.getUTCMonth() + 1) - 1,
        (parts.day ?? now.getUTCDate()) + dayOffset,
        startHour,
        0,
        0
    );

    return new Date(targetLocalAsUtcMs - offsetMs);
}
