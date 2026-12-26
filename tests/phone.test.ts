import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizePhoneToE164,
    tryNormalizePhoneToE164,
    isValidE164,
    formatPhoneForMeta,
    maskPhoneForLog,
    PhoneValidationError,
} from '../src/lib/phone.ts';

test('normalizePhoneToE164 handles Zimbabwe mobile and landline formats', () => {
    assert.equal(normalizePhoneToE164('0771234567'), '+263771234567');
    assert.equal(normalizePhoneToE164('077 123 4567'), '+263771234567');
    assert.equal(normalizePhoneToE164('(077) 123-4567'), '+263771234567');
    assert.equal(normalizePhoneToE164('0712345678'), '+263712345678');
    assert.equal(normalizePhoneToE164('0732345678'), '+263732345678');
    assert.equal(normalizePhoneToE164('0782345678'), '+263782345678');
    assert.equal(normalizePhoneToE164('771234567'), '+263771234567');
    assert.equal(normalizePhoneToE164('263771234567'), '+263771234567');
    assert.equal(normalizePhoneToE164('00263771234567'), '+263771234567');
    assert.equal(normalizePhoneToE164('+263 77 123 4567'), '+263771234567');
    assert.equal(normalizePhoneToE164('+263 0771234567'), '+263771234567');
    assert.equal(normalizePhoneToE164('0242123456'), '+263242123456');
});

test('normalizePhoneToE164 handles regional and international formats', () => {
    assert.equal(normalizePhoneToE164('+27 82 123 4567'), '+27821234567');
    assert.equal(normalizePhoneToE164('0821234567', 'ZA'), '+27821234567');
    assert.equal(normalizePhoneToE164('+267 71 234 567'), '+26771234567');
    assert.equal(normalizePhoneToE164('0971234567', 'ZM'), '+260971234567');
    assert.equal(normalizePhoneToE164('+44 7700 900123'), '+447700900123');
    assert.equal(normalizePhoneToE164('+1 (415) 555-0199'), '+14155550199');
    // Unlisted international country code (Kenya +254)
    assert.equal(normalizePhoneToE164('+254 712 345678'), '+254712345678');
});

test('normalizePhoneToE164 rejects malformed, injected, and invalid numbers', () => {
    const invalidInputs = [
        '',
        '   ',
        '077123456',          // Too short for ZW
        '07712345678',        // Too long for ZW
        '0771234567 ext 99',  // Letters
        '<script>077</script>',
        '00+263771234567',    // Misplaced +
        '++263771234567',     // Double +
        '000123456789',       // Country code starts with 0
        '+0263771234567',     // Country code starts with 0
        '0791234567',         // Invalid ZW mobile prefix
        '1'.repeat(40),       // Exceeds max length
    ];

    for (const input of invalidInputs) {
        assert.throws(() => normalizePhoneToE164(input), PhoneValidationError, `Should reject: ${input}`);
    }

    assert.throws(() => normalizePhoneToE164('0771234567', 'XX'), PhoneValidationError);
});

test('tryNormalizePhoneToE164 returns null on invalid values', () => {
    assert.equal(tryNormalizePhoneToE164('0771234567'), '+263771234567');
    assert.equal(tryNormalizePhoneToE164('not-a-phone'), null);
    assert.equal(tryNormalizePhoneToE164(null), null);
    assert.equal(tryNormalizePhoneToE164(undefined), null);
});

test('isValidE164, formatPhoneForMeta, and maskPhoneForLog behave strictly', () => {
    assert.equal(isValidE164('+263771234567'), true);
    assert.equal(isValidE164('263771234567'), false);
    assert.equal(isValidE164('+0123456789'), false);
    assert.equal(isValidE164('+12345'), false);

    assert.equal(formatPhoneForMeta('+263771234567'), '263771234567');
    assert.throws(() => formatPhoneForMeta('0771234567'), PhoneValidationError);

    assert.equal(maskPhoneForLog('+263771234567'), '+26377****567');
    assert.equal(maskPhoneForLog('123'), '***');
});
