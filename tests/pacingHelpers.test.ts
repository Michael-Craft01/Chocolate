import test from 'node:test';
import assert from 'node:assert/strict';
import {
    canAccountDispatchNow,
    computeNextWindowStartUtc,
    computeRandomGapMs,
    computeRetryBackoffMs,
    getLocalHour,
    hasMinimumGapElapsed,
    isInsideSendWindow,
    recommendGapRange,
} from '../src/lib/pacingHelpers.ts';

test('getLocalHour and isInsideSendWindow respect workspace timezone (Africa/Harare UTC+2)', () => {
    // 07:00 UTC = 09:00 Harare (start of window)
    const startUtc = new Date('2026-12-26T07:00:00Z');
    assert.equal(getLocalHour('Africa/Harare', startUtc), 9);
    assert.equal(isInsideSendWindow({ timeZone: 'Africa/Harare', startHour: 9, endHour: 18, now: startUtc }), true);

    // 06:59 UTC = 08:59 Harare (before window)
    const beforeUtc = new Date('2026-12-26T06:59:00Z');
    assert.equal(isInsideSendWindow({ timeZone: 'Africa/Harare', startHour: 9, endHour: 18, now: beforeUtc }), false);

    // 15:59 UTC = 17:59 Harare (inside window)
    const nearEndUtc = new Date('2026-12-26T15:59:00Z');
    assert.equal(isInsideSendWindow({ timeZone: 'Africa/Harare', startHour: 9, endHour: 18, now: nearEndUtc }), true);

    // 16:00 UTC = 18:00 Harare (exclusive end of window)
    const endUtc = new Date('2026-12-26T16:00:00Z');
    assert.equal(isInsideSendWindow({ timeZone: 'Africa/Harare', startHour: 9, endHour: 18, now: endUtc }), false);

    // Invalid window range
    assert.equal(isInsideSendWindow({ timeZone: 'Africa/Harare', startHour: 18, endHour: 9, now: startUtc }), false);
});

test('computeRandomGapMs stays strictly inside [minGapMinutes, maxGapMinutes]', () => {
    assert.equal(computeRandomGapMs(12, 24, () => 0), 12 * 60_000);
    assert.equal(computeRandomGapMs(12, 24, () => 0.5), 18 * 60_000);
    assert.equal(computeRandomGapMs(12, 24, () => 1), 24 * 60_000);
    assert.equal(computeRandomGapMs(15, 10, () => 0.5), 15 * 60_000); // swaps safely if max < min
    assert.equal(computeRandomGapMs(0, 5, () => 0), 60_000); // clamps min >= 1 min
});

test('hasMinimumGapElapsed enforces cooling gap between sends', () => {
    const now = new Date('2026-12-26T10:00:00Z');
    assert.equal(hasMinimumGapElapsed(null, 12, now), true);
    assert.equal(hasMinimumGapElapsed(new Date('2026-12-26T09:49:00Z'), 12, now), false);
    assert.equal(hasMinimumGapElapsed(new Date('2026-12-26T09:48:00Z'), 12, now), true);
    assert.equal(hasMinimumGapElapsed(new Date('2026-12-26T09:30:00Z'), 12, now), true);
});

test('computeRetryBackoffMs grows exponentially and caps at 60m (before jitter)', () => {
    const mid = () => 0.5; // jitter multiplier = 1.0
    assert.equal(computeRetryBackoffMs(1, mid), 2 * 60_000);
    assert.equal(computeRetryBackoffMs(2, mid), 6 * 60_000);
    assert.equal(computeRetryBackoffMs(3, mid), 18 * 60_000);
    assert.equal(computeRetryBackoffMs(4, mid), 54 * 60_000);
    assert.equal(computeRetryBackoffMs(5, mid), 60 * 60_000);
});

test('canAccountDispatchNow validates every eligibility guard independently', () => {
    const base = {
        workspaceIsActive: true,
        accountStatus: 'CONNECTED',
        autoSendEnabled: true,
        sentToday: 10,
        dailySendCap: 30,
        timeZone: 'Africa/Harare',
        sendWindowStartHour: 9,
        sendWindowEndHour: 18,
        lastSentAt: new Date('2026-12-26T09:30:00Z'),
        minGapMinutes: 12,
        now: new Date('2026-12-26T10:00:00Z'), // 12:00 Harare
    };

    assert.deepEqual(canAccountDispatchNow(base), { eligible: true });
    assert.deepEqual(canAccountDispatchNow({ ...base, workspaceIsActive: false }), { eligible: false, reason: 'WORKSPACE_INACTIVE' });
    assert.deepEqual(canAccountDispatchNow({ ...base, accountStatus: 'RESTRICTED' }), { eligible: false, reason: 'ACCOUNT_NOT_CONNECTED' });
    assert.deepEqual(canAccountDispatchNow({ ...base, autoSendEnabled: false }), { eligible: false, reason: 'AUTO_SEND_DISABLED' });
    assert.deepEqual(canAccountDispatchNow({ ...base, sentToday: 30 }), { eligible: false, reason: 'DAILY_CAP_REACHED' });
    assert.deepEqual(canAccountDispatchNow({ ...base, now: new Date('2026-12-26T05:00:00Z') }), { eligible: false, reason: 'OUTSIDE_SEND_WINDOW' });
    assert.deepEqual(canAccountDispatchNow({ ...base, lastSentAt: new Date('2026-12-26T09:55:00Z') }), { eligible: false, reason: 'MIN_GAP_NOT_ELAPSED' });
});

test('recommendGapRange matches 30 msgs/day over 09:00-18:00 -> ~12-24 min', () => {
    const rec = recommendGapRange(30, 9, 18);
    assert.equal(rec.avgGapMinutes, 18);
    assert.equal(rec.minGapMinutes, 12);
    assert.equal(rec.maxGapMinutes, 24);
});

test('computeNextWindowStartUtc returns today or tomorrow 09:00 Harare accurately', () => {
    // 06:00 UTC = 08:00 Harare -> today 09:00 Harare = 07:00 UTC
    const earlyMorning = new Date('2026-12-26T06:00:00Z');
    assert.equal(computeNextWindowStartUtc('Africa/Harare', 9, earlyMorning).toISOString(), '2026-12-26T07:00:00.000Z');

    // 10:00 UTC = 12:00 Harare -> tomorrow 09:00 Harare = 2026-12-27T07:00:00Z
    const midday = new Date('2026-12-26T10:00:00Z');
    assert.equal(computeNextWindowStartUtc('Africa/Harare', 9, midday).toISOString(), '2026-12-27T07:00:00.000Z');
});
