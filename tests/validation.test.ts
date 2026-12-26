import test from 'node:test';
import assert from 'node:assert/strict';
import {
    leadStatusSchema,
    campaignStatusSchema,
    campaignSchema,
    validate,
} from '../src/web/middleware/validation.ts';

test('leadStatusSchema accepts all Prisma LeadStatus values including CONTACT_ROUTE_OPENED', () => {
    for (const status of ['NEW', 'CONTACT_ROUTE_OPENED', 'CONTACTED', 'CONVERTED', 'REJECTED']) {
        assert.deepEqual(leadStatusSchema.parse({ status }), { status });
    }
    assert.throws(() => leadStatusSchema.parse({ status: 'HACKED' }));
});

test('validate middleware strips unexpected mass-assignment fields from req.body', () => {
    const req: any = {
        body: {
            status: 'CONTACTED',
            campaignId: 'attacker-campaign-id',
            id: 'other-lead-id',
        },
    };
    let nextCalled = false;
    const res: any = {
        status() {
            throw new Error('Should not respond with error');
        },
    };

    validate(leadStatusSchema)(req, res, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.body, { status: 'CONTACTED' });
});

test('validate middleware returns 400 with field details on invalid input', () => {
    const req: any = { body: { status: 'INVALID_STATUS' } };
    let statusCode = 0;
    let payload: any = null;
    const res: any = {
        status(code: number) {
            statusCode = code;
            return {
                json(body: any) {
                    payload = body;
                },
            };
        },
    };

    validate(campaignStatusSchema)(req, res, () => {
        throw new Error('next() should not be called');
    });

    assert.equal(statusCode, 400);
    assert.equal(payload.error, 'Validation Failed');
    assert.ok(Array.isArray(payload.details) && payload.details.length > 0);
});

test('campaignSchema validates workspaceId and rejects oversized arrays', () => {
    const valid = campaignSchema.parse({
        name: 'Harare Corporate Outreach',
        productName: 'Team Dinner Packages',
        workspaceId: 'ws_123',
    });
    assert.equal(valid.workspaceId, 'ws_123');
    assert.equal(valid.targetCountry, 'ZW');

    assert.throws(() => campaignSchema.parse({
        name: 'Too Many Locations',
        productName: 'Offer',
        locations: Array.from({ length: 51 }, (_, i) => `Loc ${i}`),
    }));
});
