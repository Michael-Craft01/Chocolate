import test from 'node:test';
import assert from 'node:assert/strict';
import {
    computeCycleDeadlineMs,
    DEFAULT_CYCLE_RUNTIME_MS,
    MAX_CYCLE_RUNTIME_MS,
    MIN_CYCLE_RUNTIME_MS,
    resolveCycleCompletionOutcome,
    shouldContinueCycleLoop,
} from '../src/lib/cycleRuntimeHelpers.ts';
import { buildStaleLeadCleanupWhere } from '../src/services/databaseCleanup.ts';

test('computeCycleDeadlineMs respects configured runtime and clamps safely without 24h override', () => {
    const start = 1_700_000_000_000;

    // 15-minute cycle stays 15 minutes (never overridden to 24h)
    assert.equal(computeCycleDeadlineMs(start, 900_000), start + 900_000);

    // 45-minute default stays 45 minutes
    assert.equal(computeCycleDeadlineMs(start, undefined), start + DEFAULT_CYCLE_RUNTIME_MS);

    // Too small clamps up to 5 min
    assert.equal(computeCycleDeadlineMs(start, 10_000), start + MIN_CYCLE_RUNTIME_MS);

    // Excessively large (e.g. 24h) clamps down to 3h
    assert.equal(computeCycleDeadlineMs(start, 24 * 60 * 60 * 1000), start + MAX_CYCLE_RUNTIME_MS);
});

test('shouldContinueCycleLoop stops on target reached, deadline reached, or zero-yield exhaustion', () => {
    const base = {
        leadsFound: 5,
        maxLeads: 20,
        nowMs: 1_000,
        deadlineMs: 10_000,
        zeroYieldRounds: 2,
        maxZeroYieldRounds: 4,
    };

    assert.deepEqual(shouldContinueCycleLoop(base), { shouldContinue: true, stopReason: null });
    assert.deepEqual(
        shouldContinueCycleLoop({ ...base, leadsFound: 20 }),
        { shouldContinue: false, stopReason: 'TARGET_REACHED' }
    );
    assert.deepEqual(
        shouldContinueCycleLoop({ ...base, nowMs: 10_000 }),
        { shouldContinue: false, stopReason: 'DEADLINE_REACHED' }
    );
    assert.deepEqual(
        shouldContinueCycleLoop({ ...base, zeroYieldRounds: 4 }),
        { shouldContinue: false, stopReason: 'ZERO_YIELD_EXHAUSTED' }
    );
});

test('resolveCycleCompletionOutcome marks paused mid-run cycles as PARTIAL rather than leaving RUNNING', () => {
    const pausedPartial = resolveCycleCompletionOutcome({
        leadsFound: 4,
        maxLeads: 20,
        abortedDueToPause: true,
        stopReason: null,
    });
    assert.equal(pausedPartial.status, 'PARTIAL');
    assert.match(pausedPartial.failureReason || '', /paused/i);

    const zeroYield = resolveCycleCompletionOutcome({
        leadsFound: 0,
        maxLeads: 20,
        abortedDueToPause: false,
        stopReason: 'ZERO_YIELD_EXHAUSTED',
    });
    assert.equal(zeroYield.status, 'PARTIAL');
    assert.match(zeroYield.failureReason || '', /zero-yield/i);

    const done = resolveCycleCompletionOutcome({
        leadsFound: 20,
        maxLeads: 20,
        abortedDueToPause: false,
        stopReason: 'TARGET_REACHED',
    });
    assert.deepEqual(done, { status: 'COMPLETED', failureReason: null });
});

test('buildStaleLeadCleanupWhere protects contacted, converted, and engaged CRM leads', () => {
    const cutoff = new Date('2026-12-01T00:00:00.000Z');
    const where = buildStaleLeadCleanupWhere(cutoff);

    assert.deepEqual(where.status, { in: ['NEW', 'REJECTED'] });
    assert.equal(where.dispatchedAt, null);
    assert.deepEqual(where.outboundMessages, { none: {} });
    assert.deepEqual(where.inboundMessages, { none: {} });
    assert.deepEqual(where.conversations, { none: {} });
    assert.deepEqual(where.outboundSequences, { none: {} });
});
