import test from 'node:test';
import assert from 'node:assert/strict';
import {
    alignTemplateBodyVariables,
    buildTokenAad,
    buildTemplateComponents,
    computeLocalDayStartUtc,
    countTemplateBodyPlaceholders,
    extractInboundMessageText,
    isOptOutKeyword,
    isRetryableMetaError,
    mapMetaTemplateCategory,
    mapMetaTemplateStatus,
    mapWebhookStatus,
    parseMetaErrorResponse,
    parseMetaWebhookPayload,
    redactWhatsAppAccount,
    sanitizeMetaTemplateParam,
    shouldAdvanceOutboundStatus,
    shouldRestrictAccountOnMetaError,
} from '../whatsappHelpers';

test('buildTokenAad binds workspace and phoneNumberId deterministically', () => {
    assert.equal(buildTokenAad('ws_1', '12345'), 'wa-token:ws_1:12345');
    assert.equal(buildTokenAad(' ws_1 ', ' 12345 '), 'wa-token:ws_1:12345');
    assert.notEqual(buildTokenAad('ws_1', '12345'), buildTokenAad('ws_2', '12345'));
});

test('isOptOutKeyword matches compliance commands without false positives', () => {
    const optOuts = [
        'STOP',
        'stop!',
        '  Unsubscribe. ',
        'OPT OUT',
        'optout',
        'Stop All',
        "Don't message",
        'remove me',
        'NO MORE MESSAGES',
        'Cancel',
        'QUIT',
    ];
    for (const msg of optOuts) {
        assert.equal(isOptOutKeyword(msg), true, `Expected opt-out match for: "${msg}"`);
    }

    const nonOptOuts = [
        '',
        null,
        undefined,
        'Please stop by our restaurant tomorrow at 6pm!',
        'We cannot stop loving the platters',
        'Yes I want to cancel my 2pm booking and move it to 5pm',
        'Hello, is there a table available?',
        'How much is the corporate menu?',
    ];
    for (const msg of nonOptOuts) {
        assert.equal(isOptOutKeyword(msg), false, `Expected NO opt-out match for: "${msg}"`);
    }
});

test('shouldAdvanceOutboundStatus enforces monotonic delivery state transitions', () => {
    assert.equal(shouldAdvanceOutboundStatus('SENDING', 'SENT'), true);
    assert.equal(shouldAdvanceOutboundStatus('SENT', 'DELIVERED'), true);
    assert.equal(shouldAdvanceOutboundStatus('DELIVERED', 'READ'), true);
    assert.equal(shouldAdvanceOutboundStatus('SENT', 'READ'), true);
    assert.equal(shouldAdvanceOutboundStatus('SENDING', 'FAILED'), true);
    assert.equal(shouldAdvanceOutboundStatus('SENT', 'FAILED'), true);

    // Out-of-order regressions must be rejected
    assert.equal(shouldAdvanceOutboundStatus('DELIVERED', 'SENT'), false);
    assert.equal(shouldAdvanceOutboundStatus('READ', 'DELIVERED'), false);
    assert.equal(shouldAdvanceOutboundStatus('READ', 'SENT'), false);
    assert.equal(shouldAdvanceOutboundStatus('DELIVERED', 'FAILED'), false);
    assert.equal(shouldAdvanceOutboundStatus('READ', 'FAILED'), false);
    assert.equal(shouldAdvanceOutboundStatus('SENT', 'SENT'), false);
    assert.equal(shouldAdvanceOutboundStatus('FAILED', 'FAILED'), false);

    // Terminal user-canceled / suppressed never advance
    assert.equal(shouldAdvanceOutboundStatus('CANCELED', 'SENT'), false);
    assert.equal(shouldAdvanceOutboundStatus('SUPPRESSED', 'DELIVERED'), false);

    // Late Meta delivery/read recovery from FAILED is allowed
    assert.equal(shouldAdvanceOutboundStatus('FAILED', 'DELIVERED'), true);
    assert.equal(shouldAdvanceOutboundStatus('FAILED', 'READ'), true);
});

test('parseMetaWebhookPayload extracts statuses, inbound messages, and quality updates', () => {
    const payload = {
        object: 'whatsapp_business_account',
        entry: [
            {
                id: 'waba_999',
                changes: [
                    {
                        field: 'messages',
                        value: {
                            metadata: { phone_number_id: 'phone_123' },
                            statuses: [
                                {
                                    id: 'wamid.status1',
                                    status: 'read',
                                    timestamp: '1700000100',
                                    recipient_id: '263771234567',
                                },
                                {
                                    id: 'wamid.status2',
                                    status: 'failed',
                                    timestamp: '1700000200',
                                    errors: [
                                        {
                                            code: 131026,
                                            title: 'Message undeliverable',
                                            error_data: { details: 'Recipient not on WhatsApp' },
                                        },
                                    ],
                                },
                            ],
                            messages: [
                                {
                                    id: 'wamid.in1',
                                    from: '263771234567',
                                    timestamp: '1700000300',
                                    type: 'text',
                                    text: { body: 'STOP' },
                                },
                                {
                                    id: 'wamid.in2',
                                    from: '263782345678',
                                    timestamp: '1700000400',
                                    type: 'button',
                                    button: { text: 'Unsubscribe', payload: 'STOP_BTN' },
                                },
                                {
                                    id: 'wamid.in3',
                                    from: '263712345678',
                                    timestamp: '1700000500',
                                    type: 'interactive',
                                    interactive: { button_reply: { id: 'yes', title: 'Reserve Table' } },
                                },
                            ],
                        },
                    },
                    {
                        field: 'phone_number_quality_update',
                        value: {
                            display_phone_number: '+263771234567',
                            event: 'FLAGGED',
                            current_limit: 'TIER_1K',
                        },
                    },
                ],
            },
        ],
    };

    const parsed = parseMetaWebhookPayload(payload);
    assert.equal(parsed.statuses.length, 2);
    assert.equal(parsed.statuses[0]?.status, 'READ');
    assert.equal(parsed.statuses[0]?.phoneNumberId, 'phone_123');
    assert.equal(parsed.statuses[1]?.status, 'FAILED');
    assert.match(parsed.statuses[1]?.errorSummary || '', /131026.*Recipient not on WhatsApp/);

    assert.equal(parsed.inboundMessages.length, 3);
    assert.equal(parsed.inboundMessages[0]?.bodyText, 'STOP');
    assert.equal(parsed.inboundMessages[1]?.bodyText, 'Unsubscribe');
    assert.equal(parsed.inboundMessages[2]?.bodyText, 'Reserve Table');

    assert.equal(parsed.qualityUpdates.length, 1);
    assert.equal(parsed.qualityUpdates[0]?.wabaId, 'waba_999');
    assert.equal(parsed.qualityUpdates[0]?.currentLimit, 'TIER_1K');

    // Non-WhatsApp webhook ignored cleanly
    assert.deepEqual(parseMetaWebhookPayload({ object: 'page', entry: [] }), {
        statuses: [],
        inboundMessages: [],
        qualityUpdates: [],
    });
    assert.equal(extractInboundMessageText({ type: 'image' }), null);
    assert.equal(mapWebhookStatus('unknown'), null);
});

test('Meta error classification and redaction protect tokens and reliability', () => {
    assert.equal(isRetryableMetaError(429), true);
    assert.equal(isRetryableMetaError(503), true);
    assert.equal(isRetryableMetaError(400, 130429), true);
    assert.equal(isRetryableMetaError(400, 131026), false);
    assert.equal(isRetryableMetaError(401, 190), false);

    assert.equal(shouldRestrictAccountOnMetaError(190), true);
    assert.equal(shouldRestrictAccountOnMetaError(368), true);
    assert.equal(shouldRestrictAccountOnMetaError(131026), false);

    const parsedErr = parseMetaErrorResponse({
        error: {
            code: 190,
            message: 'Invalid OAuth token EAAGm0PX4ZCpsBA1234567890abcdef',
        },
    }, 401);
    assert.equal(parsedErr.code, 190);
    assert.equal(parsedErr.message.includes('EAAGm0PX4ZCpsBA'), false);
    assert.match(parsedErr.message, /\[REDACTED_TOKEN\]/);
});

test('template status/category mapping and component builder work properly', () => {
    assert.equal(mapMetaTemplateStatus('APPROVED'), 'APPROVED');
    assert.equal(mapMetaTemplateStatus('PENDING'), 'PENDING_APPROVAL');
    assert.equal(mapMetaTemplateStatus('REJECTED'), 'REJECTED');
    assert.equal(mapMetaTemplateStatus('PAUSED'), 'PAUSED');
    assert.equal(mapMetaTemplateStatus('OTHER'), 'DRAFT');

    assert.equal(mapMetaTemplateCategory('UTILITY'), 'UTILITY');
    assert.equal(mapMetaTemplateCategory('AUTHENTICATION'), 'AUTHENTICATION');
    assert.equal(mapMetaTemplateCategory('MARKETING'), 'MARKETING');

    const comps = buildTemplateComponents({
        headerImageUrl: 'https://example.com/banner.jpg',
        bodyVariables: ['Rudo', 'PAB-7K2M'],
    });
    assert.equal(comps.length, 2);
    assert.equal(comps[0]?.type, 'header');
    assert.equal(comps[1]?.type, 'body');
});

test('computeLocalDayStartUtc calculates exact UTC midnight for Africa/Harare (UTC+2)', () => {
    // 2026-12-26 01:00 Harare is 2026-12-25 23:00 UTC -> local day start is 2026-12-25 22:00 UTC
    const now = new Date('2026-12-25T23:00:00.000Z');
    const dayStart = computeLocalDayStartUtc('Africa/Harare', now);
    assert.equal(dayStart.toISOString(), '2026-12-25T22:00:00.000Z');

    // 2026-12-26 12:30 Harare is 2026-12-26 10:30 UTC -> same local day start 2026-12-25 22:00 UTC
    const midday = new Date('2026-12-26T10:30:00.000Z');
    assert.equal(computeLocalDayStartUtc('Africa/Harare', midday).toISOString(), '2026-12-25T22:00:00.000Z');
});

test('redactWhatsAppAccount strips encryptedAccessToken completely', () => {
    const redacted = redactWhatsAppAccount({
        id: 'acc_1',
        displayPhoneNumber: '+263771234567',
        encryptedAccessToken: 'iv:tag:secretciphertext',
    });

    assert.equal('encryptedAccessToken' in redacted, false);
    assert.equal(redacted.hasAccessToken, true);
    assert.equal(redacted.displayPhoneNumber, '+263771234567');
});

test('parseMetaWebhookPayload extracts contact profile name when present', () => {
    const parsed = parseMetaWebhookPayload({
        object: 'whatsapp_business_account',
        entry: [
            {
                id: 'waba_1',
                changes: [
                    {
                        field: 'messages',
                        value: {
                            metadata: { phone_number_id: 'pn_1' },
                            contacts: [{ wa_id: '263771234567', profile: { name: 'Rudo Moyo' } }],
                            messages: [
                                {
                                    id: 'wamid_1',
                                    from: '263771234567',
                                    type: 'text',
                                    timestamp: '1700000000',
                                    text: { body: 'Hi, is Friday available?' },
                                },
                            ],
                        },
                    },
                ],
            },
        ],
    });

    assert.equal(parsed.inboundMessages.length, 1);
    assert.equal(parsed.inboundMessages[0]?.contactName, 'Rudo Moyo');
});

test('countTemplateBodyPlaceholders and alignTemplateBodyVariables prevent Meta #132000 mismatches', () => {
    assert.equal(countTemplateBodyPlaceholders('Static welcome message with no placeholders'), 0);
    assert.equal(countTemplateBodyPlaceholders('Hi {{1}}, your code is {{2}}!'), 2);
    assert.equal(countTemplateBodyPlaceholders('Hi {{1}}, enjoy {{3}} using {{2}}'), 3);
    assert.equal(countTemplateBodyPlaceholders(null), 0);

    // 0 placeholders -> always returns empty array even if caller passes 3 candidates
    assert.deepEqual(
        alignTemplateBodyVariables('Static message', ['Rudo', 'PAB-1234', 'Free Dessert']),
        []
    );

    // 2 placeholders with 3 candidates -> trims to 2 and strips newlines/tabs/multi-spaces
    assert.deepEqual(
        alignTemplateBodyVariables('Hi {{1}}, code {{2}}', ['Rudo\nMoyo', 'PAB-7K2M    VIP', 'Ignored']),
        ['Rudo Moyo', 'PAB-7K2M VIP']
    );

    // 3 placeholders with 1 candidate -> pads safely with non-empty values
    assert.deepEqual(
        alignTemplateBodyVariables('Hi {{1}}, {{2}} - {{3}}', ['Rudo'], 'Guest'),
        ['Rudo', 'Rudo', 'Rudo']
    );

    // Empty / whitespace param falls back safely (prevents Meta #131008)
    assert.equal(sanitizeMetaTemplateParam('   \n\t  ', 'VIP Guest'), 'VIP Guest');
});
