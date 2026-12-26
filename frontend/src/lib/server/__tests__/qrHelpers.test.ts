import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildPublicOptInUrl,
    buildWelcomeMessagePreview,
    generateQrSlug,
    generateVoucherCode,
    getSafeHttpsUrl,
    isQrCodeAvailable,
    isValidBirthdayMonth,
    isValidQrSlug,
    isValidVoucherCode,
    isVoucherRedeemable,
    normalizeVoucherCodeInput,
    sanitizeFirstName,
    SlidingWindowRateLimiter,
} from '../qrHelpers';

test('QR slug generation and validation are strictly URL-safe', () => {
    const slug = generateQrSlug('Pabloz Table 4!', 'ab12cd');
    assert.equal(slug, 'pabloz-table-4-ab12cd');
    assert.equal(isValidQrSlug(slug), true);

    assert.equal(isValidQrSlug('pabloz-t4'), true);
    assert.equal(isValidQrSlug('a'), false);
    assert.equal(isValidQrSlug('../admin'), false);
    assert.equal(isValidQrSlug('UPPERCASE'), false);
    assert.equal(isValidQrSlug('has space'), false);
});

test('voucher code generation avoids ambiguous chars and validates cleanly', () => {
    const code = generateVoucherCode('pabloz-zw', 6);
    assert.match(code, /^PABL-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(isValidVoucherCode(code), true);
    assert.equal(normalizeVoucherCodeInput(`  ${code.toLowerCase()}  `), code);
    assert.equal(normalizeVoucherCodeInput('INVALID!'), null);

    // Ensure randomness
    const another = generateVoucherCode('pabloz-zw', 6);
    assert.notEqual(code, another);
});

test('isQrCodeAvailable and isVoucherRedeemable honor active and expiry flags', () => {
    const now = new Date('2026-12-26T12:00:00Z');
    const future = new Date('2027-01-01T00:00:00Z');
    const past = new Date('2026-01-01T00:00:00Z');

    assert.equal(isQrCodeAvailable({ isActive: true, expiresAt: future, workspace: { isActive: true } }, now), true);
    assert.equal(isQrCodeAvailable({ isActive: true, expiresAt: null, workspace: { isActive: true } }, now), true);
    assert.equal(isQrCodeAvailable({ isActive: false, expiresAt: future, workspace: { isActive: true } }, now), false);
    assert.equal(isQrCodeAvailable({ isActive: true, expiresAt: past, workspace: { isActive: true } }, now), false);
    assert.equal(isQrCodeAvailable({ isActive: true, expiresAt: future, workspace: { isActive: false } }, now), false);

    assert.equal(isVoucherRedeemable({ status: 'ISSUED', expiresAt: future }, now), true);
    assert.equal(isVoucherRedeemable({ status: 'ISSUED', expiresAt: past }, now), false);
    assert.equal(isVoucherRedeemable({ status: 'REDEEMED', expiresAt: future }, now), false);
    assert.equal(isVoucherRedeemable({ status: 'VOID', expiresAt: null }, now), false);
});

test('getSafeHttpsUrl blocks non-https schemes and XSS vectors', () => {
    assert.equal(getSafeHttpsUrl('https://g.page/r/example/review'), 'https://g.page/r/example/review');
    assert.equal(getSafeHttpsUrl('http://insecure.example.com'), null);
    assert.equal(getSafeHttpsUrl('javascript:alert(1)'), null);
    assert.equal(getSafeHttpsUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(getSafeHttpsUrl('not a url'), null);
    assert.equal(getSafeHttpsUrl(''), null);
});

test('buildPublicOptInUrl builds clean NFC/QR URL without double slashes', () => {
    assert.equal(buildPublicOptInUrl('https://app.hyprlead.com/', 'pabloz-t4'), 'https://app.hyprlead.com/c/pabloz-t4');
});

test('sanitizeFirstName and isValidBirthdayMonth reject invalid input', () => {
    assert.equal(sanitizeFirstName('  Rudo   M.  '), 'Rudo M.');
    assert.equal(sanitizeFirstName(''), null);
    assert.equal(sanitizeFirstName('<script>alert(1)</script>'), null);
    assert.equal(sanitizeFirstName('A'.repeat(61)), null);

    assert.equal(isValidBirthdayMonth(undefined), true);
    assert.equal(isValidBirthdayMonth(null), true);
    assert.equal(isValidBirthdayMonth(1), true);
    assert.equal(isValidBirthdayMonth(12), true);
    assert.equal(isValidBirthdayMonth(0), false);
    assert.equal(isValidBirthdayMonth(13), false);
    assert.equal(isValidBirthdayMonth(3.5), false);
});

test('buildWelcomeMessagePreview includes voucher, opt-out, and safe review link only', () => {
    const withSafeUrl = buildWelcomeMessagePreview({
        firstName: 'Rudo',
        workspaceName: 'Pabloz',
        perkTitle: 'Free Dessert',
        voucherCode: 'PABL-7K2M9Q',
        googleReviewUrl: 'https://g.page/r/pabloz/review',
    });
    assert.match(withSafeUrl, /Hi Rudo!/);
    assert.match(withSafeUrl, /Member Club/);
    assert.match(withSafeUrl, /PABL-7K2M9Q/);
    assert.match(withSafeUrl, /https:\/\/g\.page\/r\/pabloz\/review/);
    assert.match(withSafeUrl, /Reply STOP/);

    const withUnsafeUrl = buildWelcomeMessagePreview({
        firstName: 'Rudo',
        workspaceName: 'Pabloz',
        perkTitle: 'Free Dessert',
        voucherCode: 'PABL-7K2M9Q',
        googleReviewUrl: 'javascript:alert(1)',
    });
    assert.equal(withUnsafeUrl.includes('javascript:'), false);
});

test('SlidingWindowRateLimiter enforces limits, resets after window, and bounds memory', () => {
    const limiter = new SlidingWindowRateLimiter({ windowMs: 1000, maxRequests: 2, maxBuckets: 3 });

    assert.equal(limiter.check('ip1', 100).allowed, true);
    assert.equal(limiter.check('ip1', 200).allowed, true);
    const blocked = limiter.check('ip1', 300);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    // After window passes, allowed again
    assert.equal(limiter.check('ip1', 1200).allowed, true);

    // Trigger pruning/cap safely
    limiter.check('ip2', 1300);
    limiter.check('ip3', 1300);
    limiter.check('ip4', 1300);
    assert.equal(limiter.check('ip4', 1350).allowed, true);
});
