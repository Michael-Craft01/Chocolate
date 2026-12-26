import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateCreateQrCode,
  validateCreateWhatsAppAccount,
  validateCreateWorkspace,
  validatePublicOptIn,
  validateSendTestMessage,
  validateSuppression,
  validateUpdatePacing,
  validateUpdateWorkspaceLimits,
} from '../validators';

test('validateCreateWorkspace accepts valid input and applies defaults', () => {
  const res = validateCreateWorkspace({
    ownerId: 'user-123',
    name: "Pablo's Grill",
    slug: 'pablos-grill',
    googleReviewUrl: 'https://g.page/r/example/review',
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.ownerId, 'user-123');
    assert.equal(res.data.ownerEmail, null);
    assert.equal(res.data.timezone, 'Africa/Harare');
    assert.equal(res.data.countryCode, 'ZW');
    assert.equal(res.data.monthlyB2bTarget, 200);
    assert.equal(res.data.dailyLeadLimit, 20);
  }

  const byEmail = validateCreateWorkspace({
    ownerEmail: 'Owner@Restaurant.co.zw',
    name: 'Garden Cafe',
    slug: 'garden-cafe',
    address: "Sam Levy's Village, Borrowdale, Harare",
    tagline: 'Fresh wood-fired plates',
  });
  assert.equal(byEmail.ok, true);
  if (byEmail.ok) {
    assert.equal(byEmail.data.ownerId, null);
    assert.equal(byEmail.data.ownerEmail, 'owner@restaurant.co.zw');
    assert.equal(byEmail.data.address, "Sam Levy's Village, Borrowdale, Harare");
    assert.equal(byEmail.data.tagline, 'Fresh wood-fired plates');
  }

  const badEmail = validateCreateWorkspace({
    ownerEmail: 'not-an-email',
    name: 'Garden Cafe',
    slug: 'garden-cafe',
  });
  assert.equal(badEmail.ok, false);
});

test('validateCreateWorkspace rejects insecure review URL and bad timezone', () => {
  assert.equal(
    validateCreateWorkspace({
      ownerId: 'user-123',
      name: 'Test',
      slug: 'test-place',
      googleReviewUrl: 'http://insecure.example.com',
    }).ok,
    false
  );
  assert.equal(
    validateCreateWorkspace({
      ownerId: 'user-123',
      name: 'Test',
      slug: 'test-place',
      googleReviewUrl: 'javascript:alert(1)',
    }).ok,
    false
  );
  assert.equal(
    validateCreateWorkspace({
      ownerId: 'user-123',
      name: 'Test',
      slug: 'test-place',
      timezone: 'Mars/Olympus',
    }).ok,
    false
  );
});

test('validateCreateWhatsAppAccount enforces digits-only IDs and pacing ranges', () => {
  const ok = validateCreateWhatsAppAccount({
    displayPhoneNumber: '+263771234567',
    wabaId: '123456789012',
    phoneNumberId: '987654321098',
    accessToken: 'EAAG' + 'a'.repeat(30),
    dailySendCap: 30,
    sendWindowStartHour: 9,
    sendWindowEndHour: 18,
    minGapMinutes: 12,
    maxGapMinutes: 24,
  });
  assert.equal(ok.ok, true);

  assert.equal(
    validateCreateWhatsAppAccount({
      displayPhoneNumber: '+263771234567',
      wabaId: 'abc123',
      phoneNumberId: '987654321098',
      accessToken: 'EAAG' + 'a'.repeat(30),
    }).ok,
    false
  );

  assert.equal(
    validateCreateWhatsAppAccount({
      displayPhoneNumber: '+263771234567',
      wabaId: '123456789012',
      phoneNumberId: '987654321098',
      accessToken: 'EAAG' + 'a'.repeat(30),
      sendWindowStartHour: 18,
      sendWindowEndHour: 9,
    }).ok,
    false
  );

  assert.equal(
    validateCreateWhatsAppAccount({
      displayPhoneNumber: '+263771234567',
      wabaId: '123456789012',
      phoneNumberId: '987654321098',
      accessToken: 'EAAG' + 'a'.repeat(30),
      minGapMinutes: 30,
      maxGapMinutes: 10,
    }).ok,
    false
  );
});

test('validateUpdatePacing blocks token rotation when allowToken is false', () => {
  const res = validateUpdatePacing(
    { dailySendCap: 25, accessToken: 'EAAG' + 'x'.repeat(30), purpose: 'OUTREACH_B2B' },
    false
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.dailySendCap, 25);
    assert.equal('accessToken' in res.data, false);
    assert.equal('purpose' in res.data, false);
  }
});

test('validateUpdateWorkspaceLimits validates integer bounds', () => {
  assert.equal(validateUpdateWorkspaceLimits({ monthlyB2bTarget: 500, isActive: false }).ok, true);
  assert.equal(validateUpdateWorkspaceLimits({ dailyLeadLimit: 9999 }).ok, false);
  assert.equal(validateUpdateWorkspaceLimits({ leadsPerCycle: 0 }).ok, false);
});

test('validatePublicOptIn requires explicit consentAccepted === true and preserves omitted birthdayMonth', () => {
  assert.equal(validatePublicOptIn({ firstName: 'Rudo', phone: '0771234567', consentAccepted: false }).ok, false);
  assert.equal(validatePublicOptIn({ firstName: 'Rudo', phone: '0771234567', consentAccepted: 'true' }).ok, false);

  const ok = validatePublicOptIn({ firstName: 'Rudo', phone: '0771234567', consentAccepted: true });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.birthdayMonth, undefined);
  }

  const withMonth = validatePublicOptIn({
    firstName: 'Rudo',
    phone: '0771234567',
    birthdayMonth: '7',
    consentAccepted: true,
  });
  assert.equal(withMonth.ok, true);
  if (withMonth.ok) {
    assert.equal(withMonth.data.birthdayMonth, 7);
  }

  assert.equal(
    validatePublicOptIn({ firstName: 'Rudo', phone: '0771234567', birthdayMonth: 13, consentAccepted: true }).ok,
    false
  );
});

test('validateSuppression, validateCreateQrCode, and validateSendTestMessage enforce rules', () => {
  assert.equal(validateSuppression({ phone: '0771234567', reason: 'USER_STOP' }).ok, true);
  assert.equal(validateSuppression({ phone: '0771234567', reason: 'BOGUS' }).ok, false);

  assert.equal(validateCreateQrCode({ label: 'Table 4', perkTitle: 'Free Drink' }).ok, true);
  assert.equal(validateCreateQrCode({ label: 'Table 4', perkTitle: 'Free Drink', expiresAt: 'not-a-date' }).ok, false);

  const sendOk = validateSendTestMessage({
    templateId: 'tpl_1',
    recipientPhone: '0771234567',
    bodyVariables: ['Rudo', 'VIP-1234'],
    mode: 'queue',
  });
  assert.equal(sendOk.ok, true);
  assert.equal(
    validateSendTestMessage({
      templateId: 'tpl_1',
      recipientPhone: '0771234567',
      bodyVariables: Array(11).fill('x'),
    }).ok,
    false
  );
});
