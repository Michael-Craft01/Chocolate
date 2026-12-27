export const DEFAULT_CYCLE_RUNTIME_MS = 45 * 60 * 1000; // 45 minutes
export const MIN_CYCLE_RUNTIME_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_CYCLE_RUNTIME_MS = 180 * 60 * 1000; // 3 hours (safely below 4h GH Actions cap)
export const DEFAULT_ZERO_YIELD_ROUNDS = 4;

/**
 * Computes a bounded cycle deadline timestamp in ms.
 * Never overrides a configured cycle runtime upward to 24 hours; clamps safely
 * between MIN_CYCLE_RUNTIME_MS (5m) and MAX_CYCLE_RUNTIME_MS (180m).
 */
export function computeCycleDeadlineMs(startedAtMs: number, requestedRuntimeMs?: number | null): number {
    const validRequested =
        typeof requestedRuntimeMs === 'number' && Number.isFinite(requestedRuntimeMs) && requestedRuntimeMs > 0
            ? requestedRuntimeMs
            : DEFAULT_CYCLE_RUNTIME_MS;

    const clampedMs = Math.min(MAX_CYCLE_RUNTIME_MS, Math.max(MIN_CYCLE_RUNTIME_MS, validRequested));
    return startedAtMs + clampedMs;
}

export type CycleStopReason = 'TARGET_REACHED' | 'DEADLINE_REACHED' | 'ZERO_YIELD_EXHAUSTED';

export function shouldContinueCycleLoop(params: {
    leadsFound: number;
    maxLeads: number;
    nowMs: number;
    deadlineMs: number;
    zeroYieldRounds: number;
    maxZeroYieldRounds: number;
}): { shouldContinue: boolean; stopReason: CycleStopReason | null } {
    if (params.leadsFound >= params.maxLeads) {
        return { shouldContinue: false, stopReason: 'TARGET_REACHED' };
    }
    if (params.nowMs >= params.deadlineMs) {
        return { shouldContinue: false, stopReason: 'DEADLINE_REACHED' };
    }
    if (params.zeroYieldRounds >= params.maxZeroYieldRounds) {
        return { shouldContinue: false, stopReason: 'ZERO_YIELD_EXHAUSTED' };
    }
    return { shouldContinue: true, stopReason: null };
}

export function resolveCycleCompletionOutcome(params: {
    leadsFound: number;
    maxLeads: number;
    abortedDueToPause: boolean;
    stopReason: CycleStopReason | null;
}): { status: 'COMPLETED' | 'PARTIAL'; failureReason: string | null } {
    if (params.abortedDueToPause) {
        return {
            status: params.leadsFound >= params.maxLeads ? 'COMPLETED' : 'PARTIAL',
            failureReason: 'Campaign paused or deactivated mid-run',
        };
    }

    if (params.leadsFound >= params.maxLeads) {
        return { status: 'COMPLETED', failureReason: null };
    }

    if (params.stopReason === 'ZERO_YIELD_EXHAUSTED') {
        return {
            status: params.leadsFound > 0 ? 'PARTIAL' : 'PARTIAL',
            failureReason:
                params.leadsFound > 0
                    ? 'Stopped early after consecutive zero-yield rounds'
                    : 'No new qualified leads found after consecutive zero-yield rounds',
        };
    }

    if (params.stopReason === 'DEADLINE_REACHED') {
        return {
            status: 'PARTIAL',
            failureReason: 'Cycle runtime budget reached before target lead count',
        };
    }

    return {
        status: params.leadsFound > 0 ? 'COMPLETED' : 'PARTIAL',
        failureReason: params.leadsFound > 0 ? null : 'No new qualified leads found',
    };
}
