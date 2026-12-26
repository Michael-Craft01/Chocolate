/**
 * Strict, zero-dependency input validators for HyprLead v2 serverless API routes.
 */

import { isValidTimeZone } from './http';

export type ValidationResult<T> =
  | { ok: true; data: T; error?: never }
  | { ok: false; error: string; data?: never };

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const DIGITS_ID_RE = /^\d{5,32}$/;
const COUNTRY_RE = /^[A-Za-z]{2}$/;

const PURPOSES = new Set(['MAIN_RESERVATION', 'OUTREACH_B2B', 'VIP_BROADCAST']);
const CONNECTION_TYPES = new Set(['CLOUD_API', 'COEXISTENCE']);
const ACCOUNT_STATUSES = new Set(['PENDING_SETUP', 'CONNECTED', 'RESTRICTED', 'DISCONNECTED']);
const SUPPRESSION_REASONS = new Set(['USER_STOP', 'SPAM_REPORT', 'INVALID_NUMBER', 'MANUAL_BLOCK', 'LEGAL_REQUEST']);

function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asTrimmedString(v: unknown): string | undefined {
  return typeof v === 'string' ? v.trim() : undefined;
}

function asIntInRange(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) return undefined;
  return n;
}

function asBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function asOptionalHttpsUrl(v: unknown): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (v === undefined) return { ok: true, value: undefined };
  if (v === null || v === '') return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false, error: 'URL must be a string' };
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:') return { ok: false, error: 'googleReviewUrl must use HTTPS' };
    return { ok: true, value: u.toString() };
  } catch {
    return { ok: false, error: 'googleReviewUrl must be a valid URL' };
  }
}

function asOptionalIsoDate(v: unknown): { ok: true; value: Date | null | undefined } | { ok: false; error: string } {
  if (v === undefined) return { ok: true, value: undefined };
  if (v === null || v === '') return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false, error: 'expiresAt must be an ISO date string' };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'expiresAt must be a valid ISO date string' };
  return { ok: true, value: d };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CreateWorkspaceInput {
  ownerId: string | null;
  ownerEmail: string | null;
  name: string;
  slug: string;
  industry: string;
  timezone: string;
  countryCode: string;
  googleReviewUrl: string | null;
  defaultPerkTitle: string | null;
  defaultPerkTerms: string | null;
  address: string | null;
  tagline: string | null;
  monthlyB2bTarget: number;
  dailyLeadLimit: number;
  leadsPerCycle: number;
  autoDiscoveryEnabled: boolean;
}

export function validateCreateWorkspace(raw: Record<string, unknown>): ValidationResult<CreateWorkspaceInput> {
  const rawOwnerId = asTrimmedString(raw.ownerId);
  const rawOwnerEmail = asTrimmedString(raw.ownerEmail);

  const ownerId = rawOwnerId && rawOwnerId.length <= 128 ? rawOwnerId : null;
  const ownerEmail = rawOwnerEmail ? rawOwnerEmail.toLowerCase() : null;

  if (!ownerId && !ownerEmail) {
    return { ok: false, error: 'ownerId or ownerEmail is required' };
  }
  if (rawOwnerId && rawOwnerId.length > 128) {
    return { ok: false, error: 'ownerId is too long' };
  }
  if (ownerEmail && (ownerEmail.length > 254 || !EMAIL_RE.test(ownerEmail))) {
    return { ok: false, error: 'ownerEmail must be a valid email address' };
  }

  const name = asTrimmedString(raw.name);
  if (!name || name.length > 120) return { ok: false, error: 'name must be 1-120 characters' };

  const slug = asTrimmedString(raw.slug);
  if (!slug || !SLUG_RE.test(slug)) return { ok: false, error: 'slug must be lowercase alphanumeric with hyphens (2-49 chars)' };

  const industry = asTrimmedString(raw.industry) || 'RESTAURANT';
  if (industry.length > 60) return { ok: false, error: 'industry must be at most 60 characters' };

  const timezone = asTrimmedString(raw.timezone) || 'Africa/Harare';
  if (!isValidTimeZone(timezone)) return { ok: false, error: `Invalid IANA timezone: ${timezone}` };

  const countryCode = (asTrimmedString(raw.countryCode) || 'ZW').toUpperCase();
  if (!COUNTRY_RE.test(countryCode)) return { ok: false, error: 'countryCode must be a 2-letter ISO code' };

  const reviewCheck = asOptionalHttpsUrl(raw.googleReviewUrl);
  if (!reviewCheck.ok) return { ok: false, error: reviewCheck.error };

  const defaultPerkTitle = raw.defaultPerkTitle === undefined || raw.defaultPerkTitle === null
    ? null
    : asTrimmedString(raw.defaultPerkTitle)?.slice(0, 160) || null;
  const defaultPerkTerms = raw.defaultPerkTerms === undefined || raw.defaultPerkTerms === null
    ? null
    : asTrimmedString(raw.defaultPerkTerms)?.slice(0, 1000) || null;
  const address = raw.address === undefined || raw.address === null
    ? null
    : asTrimmedString(raw.address)?.slice(0, 240) || null;
  const tagline = raw.tagline === undefined || raw.tagline === null
    ? null
    : asTrimmedString(raw.tagline)?.slice(0, 160) || null;

  const monthlyB2bTarget = raw.monthlyB2bTarget === undefined ? 200 : asIntInRange(raw.monthlyB2bTarget, 0, 10_000);
  if (monthlyB2bTarget === undefined) return { ok: false, error: 'monthlyB2bTarget must be an integer between 0 and 10000' };

  const dailyLeadLimit = raw.dailyLeadLimit === undefined ? 20 : asIntInRange(raw.dailyLeadLimit, 0, 500);
  if (dailyLeadLimit === undefined) return { ok: false, error: 'dailyLeadLimit must be an integer between 0 and 500' };

  const leadsPerCycle = raw.leadsPerCycle === undefined ? 10 : asIntInRange(raw.leadsPerCycle, 1, 200);
  if (leadsPerCycle === undefined) return { ok: false, error: 'leadsPerCycle must be an integer between 1 and 200' };

  const autoDiscoveryEnabled = raw.autoDiscoveryEnabled === undefined ? false : asBoolean(raw.autoDiscoveryEnabled);
  if (autoDiscoveryEnabled === undefined) return { ok: false, error: 'autoDiscoveryEnabled must be a boolean' };

  return {
    ok: true,
    data: {
      ownerId,
      ownerEmail,
      name,
      slug,
      industry,
      timezone,
      countryCode,
      googleReviewUrl: reviewCheck.value ?? null,
      defaultPerkTitle,
      defaultPerkTerms,
      address,
      tagline,
      monthlyB2bTarget,
      dailyLeadLimit,
      leadsPerCycle,
      autoDiscoveryEnabled,
    },
  };
}

export function validateUpdateWorkspaceLimits(raw: Record<string, unknown>): ValidationResult<Record<string, unknown>> {
  const data: Record<string, unknown> = {};

  if (raw.isActive !== undefined) {
    const v = asBoolean(raw.isActive);
    if (v === undefined) return { ok: false, error: 'isActive must be a boolean' };
    data.isActive = v;
  }
  if (raw.monthlyB2bTarget !== undefined) {
    const v = asIntInRange(raw.monthlyB2bTarget, 0, 10_000);
    if (v === undefined) return { ok: false, error: 'monthlyB2bTarget must be 0-10000' };
    data.monthlyB2bTarget = v;
  }
  if (raw.dailyLeadLimit !== undefined) {
    const v = asIntInRange(raw.dailyLeadLimit, 0, 500);
    if (v === undefined) return { ok: false, error: 'dailyLeadLimit must be 0-500' };
    data.dailyLeadLimit = v;
  }
  if (raw.leadsPerCycle !== undefined) {
    const v = asIntInRange(raw.leadsPerCycle, 1, 200);
    if (v === undefined) return { ok: false, error: 'leadsPerCycle must be 1-200' };
    data.leadsPerCycle = v;
  }
  if (raw.autoDiscoveryEnabled !== undefined) {
    const v = asBoolean(raw.autoDiscoveryEnabled);
    if (v === undefined) return { ok: false, error: 'autoDiscoveryEnabled must be a boolean' };
    data.autoDiscoveryEnabled = v;
  }
  if (raw.googleReviewUrl !== undefined) {
    const r = asOptionalHttpsUrl(raw.googleReviewUrl);
    if (!r.ok) return { ok: false, error: r.error };
    data.googleReviewUrl = r.value ?? null;
  }
  if (raw.defaultPerkTitle !== undefined) {
    data.defaultPerkTitle = raw.defaultPerkTitle === null ? null : asTrimmedString(raw.defaultPerkTitle)?.slice(0, 160) || null;
  }
  if (raw.defaultPerkTerms !== undefined) {
    data.defaultPerkTerms = raw.defaultPerkTerms === null ? null : asTrimmedString(raw.defaultPerkTerms)?.slice(0, 1000) || null;
  }

  return { ok: true, data };
}

export interface CreateWhatsAppAccountInput {
  purpose: 'MAIN_RESERVATION' | 'OUTREACH_B2B' | 'VIP_BROADCAST';
  connectionType: 'CLOUD_API' | 'COEXISTENCE';
  displayPhoneNumber: string;
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  dailySendCap: number;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  minGapMinutes: number;
  maxGapMinutes: number;
  autoSendEnabled: boolean;
  verifyWithMeta: boolean;
}

export function validateCreateWhatsAppAccount(raw: Record<string, unknown>): ValidationResult<CreateWhatsAppAccountInput> {
  const purpose = asTrimmedString(raw.purpose) || 'VIP_BROADCAST';
  if (!PURPOSES.has(purpose)) return { ok: false, error: 'Invalid purpose' };

  const connectionType = asTrimmedString(raw.connectionType) || 'CLOUD_API';
  if (!CONNECTION_TYPES.has(connectionType)) return { ok: false, error: 'Invalid connectionType' };

  const displayPhoneNumber = asTrimmedString(raw.displayPhoneNumber);
  if (!displayPhoneNumber || displayPhoneNumber.length < 6 || displayPhoneNumber.length > 32) {
    return { ok: false, error: 'displayPhoneNumber is required (6-32 chars)' };
  }

  const wabaId = asTrimmedString(raw.wabaId);
  if (!wabaId || !DIGITS_ID_RE.test(wabaId)) return { ok: false, error: 'wabaId must be digits only (5-32 digits)' };

  const phoneNumberId = asTrimmedString(raw.phoneNumberId);
  if (!phoneNumberId || !DIGITS_ID_RE.test(phoneNumberId)) {
    return { ok: false, error: 'phoneNumberId must be digits only (5-32 digits)' };
  }

  const accessToken = asString(raw.accessToken)?.trim();
  if (!accessToken || accessToken.length < 20 || accessToken.length > 2048) {
    return { ok: false, error: 'accessToken must be 20-2048 characters' };
  }

  const dailySendCap = raw.dailySendCap === undefined ? 30 : asIntInRange(raw.dailySendCap, 1, 250);
  if (dailySendCap === undefined) return { ok: false, error: 'dailySendCap must be 1-250' };

  const sendWindowStartHour = raw.sendWindowStartHour === undefined ? 9 : asIntInRange(raw.sendWindowStartHour, 0, 23);
  if (sendWindowStartHour === undefined) return { ok: false, error: 'sendWindowStartHour must be 0-23' };

  const sendWindowEndHour = raw.sendWindowEndHour === undefined ? 18 : asIntInRange(raw.sendWindowEndHour, 1, 24);
  if (sendWindowEndHour === undefined) return { ok: false, error: 'sendWindowEndHour must be 1-24' };

  if (sendWindowEndHour <= sendWindowStartHour) {
    return { ok: false, error: 'sendWindowEndHour must be greater than sendWindowStartHour' };
  }

  const minGapMinutes = raw.minGapMinutes === undefined ? 12 : asIntInRange(raw.minGapMinutes, 1, 180);
  if (minGapMinutes === undefined) return { ok: false, error: 'minGapMinutes must be 1-180' };

  const maxGapMinutes = raw.maxGapMinutes === undefined ? 24 : asIntInRange(raw.maxGapMinutes, 1, 240);
  if (maxGapMinutes === undefined) return { ok: false, error: 'maxGapMinutes must be 1-240' };

  if (maxGapMinutes < minGapMinutes) {
    return { ok: false, error: 'maxGapMinutes must be greater than or equal to minGapMinutes' };
  }

  const autoSendEnabled = raw.autoSendEnabled === undefined ? false : asBoolean(raw.autoSendEnabled);
  if (autoSendEnabled === undefined) return { ok: false, error: 'autoSendEnabled must be a boolean' };

  const verifyWithMeta = raw.verifyWithMeta === undefined ? true : asBoolean(raw.verifyWithMeta);
  if (verifyWithMeta === undefined) return { ok: false, error: 'verifyWithMeta must be a boolean' };

  return {
    ok: true,
    data: {
      purpose: purpose as CreateWhatsAppAccountInput['purpose'],
      connectionType: connectionType as CreateWhatsAppAccountInput['connectionType'],
      displayPhoneNumber,
      wabaId,
      phoneNumberId,
      accessToken,
      dailySendCap,
      sendWindowStartHour,
      sendWindowEndHour,
      minGapMinutes,
      maxGapMinutes,
      autoSendEnabled,
      verifyWithMeta,
    },
  };
}

export function validateUpdatePacing(raw: Record<string, unknown>, allowToken = false): ValidationResult<Record<string, unknown>> {
  const data: Record<string, unknown> = {};

  if (allowToken && raw.purpose !== undefined) {
    const v = asTrimmedString(raw.purpose);
    if (!v || !PURPOSES.has(v)) return { ok: false, error: 'Invalid purpose' };
    data.purpose = v;
  }
  if (allowToken && raw.connectionType !== undefined) {
    const v = asTrimmedString(raw.connectionType);
    if (!v || !CONNECTION_TYPES.has(v)) return { ok: false, error: 'Invalid connectionType' };
    data.connectionType = v;
  }
  if (raw.status !== undefined) {
    const v = asTrimmedString(raw.status);
    if (!v || !ACCOUNT_STATUSES.has(v)) return { ok: false, error: 'Invalid status' };
    data.status = v;
  }
  if (raw.dailySendCap !== undefined) {
    const v = asIntInRange(raw.dailySendCap, 1, 250);
    if (v === undefined) return { ok: false, error: 'dailySendCap must be 1-250' };
    data.dailySendCap = v;
  }
  if (raw.sendWindowStartHour !== undefined) {
    const v = asIntInRange(raw.sendWindowStartHour, 0, 23);
    if (v === undefined) return { ok: false, error: 'sendWindowStartHour must be 0-23' };
    data.sendWindowStartHour = v;
  }
  if (raw.sendWindowEndHour !== undefined) {
    const v = asIntInRange(raw.sendWindowEndHour, 1, 24);
    if (v === undefined) return { ok: false, error: 'sendWindowEndHour must be 1-24' };
    data.sendWindowEndHour = v;
  }
  if (raw.minGapMinutes !== undefined) {
    const v = asIntInRange(raw.minGapMinutes, 1, 180);
    if (v === undefined) return { ok: false, error: 'minGapMinutes must be 1-180' };
    data.minGapMinutes = v;
  }
  if (raw.maxGapMinutes !== undefined) {
    const v = asIntInRange(raw.maxGapMinutes, 1, 240);
    if (v === undefined) return { ok: false, error: 'maxGapMinutes must be 1-240' };
    data.maxGapMinutes = v;
  }
  if (raw.autoSendEnabled !== undefined) {
    const v = asBoolean(raw.autoSendEnabled);
    if (v === undefined) return { ok: false, error: 'autoSendEnabled must be a boolean' };
    data.autoSendEnabled = v;
  }
  if (allowToken && raw.accessToken !== undefined) {
    const v = asString(raw.accessToken)?.trim();
    if (!v || v.length < 20 || v.length > 2048) return { ok: false, error: 'accessToken must be 20-2048 chars' };
    data.accessToken = v;
  }
  if (allowToken && raw.verifyWithMeta !== undefined) {
    const v = asBoolean(raw.verifyWithMeta);
    if (v === undefined) return { ok: false, error: 'verifyWithMeta must be a boolean' };
    data.verifyWithMeta = v;
  }

  return { ok: true, data };
}

export function validateSuppression(
  raw: Record<string, unknown>
): ValidationResult<{ phone: string; reason: 'USER_STOP' | 'SPAM_REPORT' | 'INVALID_NUMBER' | 'MANUAL_BLOCK' | 'LEGAL_REQUEST' }> {
  const phone = asTrimmedString(raw.phone);
  if (!phone || phone.length < 6 || phone.length > 32) {
    return { ok: false, error: 'phone is required (6-32 chars)' };
  }
  const reason = asTrimmedString(raw.reason) || 'MANUAL_BLOCK';
  if (!SUPPRESSION_REASONS.has(reason)) {
    return { ok: false, error: 'Invalid suppression reason' };
  }
  return { ok: true, data: { phone, reason: reason as 'USER_STOP' | 'SPAM_REPORT' | 'INVALID_NUMBER' | 'MANUAL_BLOCK' | 'LEGAL_REQUEST' } };
}

export interface CreateQrCodeInput {
  label: string;
  code?: string;
  perkTitle: string;
  perkDescription: string | null;
  termsText: string | null;
  consentTextVersion: string;
  expiresAt: Date | null;
}

export function validateCreateQrCode(raw: Record<string, unknown>): ValidationResult<CreateQrCodeInput> {
  const label = asTrimmedString(raw.label);
  if (!label || label.length > 80) return { ok: false, error: 'label must be 1-80 characters' };

  const code = raw.code === undefined ? undefined : asTrimmedString(raw.code);
  const perkTitle = asTrimmedString(raw.perkTitle);
  if (!perkTitle || perkTitle.length > 160) return { ok: false, error: 'perkTitle must be 1-160 characters' };

  const exp = asOptionalIsoDate(raw.expiresAt);
  if (!exp.ok) return { ok: false, error: exp.error };

  const consentTextVersion = asTrimmedString(raw.consentTextVersion) || 'v1';
  if (consentTextVersion.length > 20) return { ok: false, error: 'consentTextVersion must be 1-20 characters' };

  return {
    ok: true,
    data: {
      label,
      code,
      perkTitle,
      perkDescription: raw.perkDescription === undefined || raw.perkDescription === null ? null : asTrimmedString(raw.perkDescription)?.slice(0, 1000) || null,
      termsText: raw.termsText === undefined || raw.termsText === null ? null : asTrimmedString(raw.termsText)?.slice(0, 1000) || null,
      consentTextVersion,
      expiresAt: exp.value ?? null,
    },
  };
}

export function validateUpdateQrCode(raw: Record<string, unknown>): ValidationResult<Record<string, unknown>> {
  const data: Record<string, unknown> = {};
  if (raw.label !== undefined) {
    const v = asTrimmedString(raw.label);
    if (!v || v.length > 80) return { ok: false, error: 'label must be 1-80 characters' };
    data.label = v;
  }
  if (raw.perkTitle !== undefined) {
    const v = asTrimmedString(raw.perkTitle);
    if (!v || v.length > 160) return { ok: false, error: 'perkTitle must be 1-160 characters' };
    data.perkTitle = v;
  }
  if (raw.perkDescription !== undefined) {
    data.perkDescription = raw.perkDescription === null ? null : asTrimmedString(raw.perkDescription)?.slice(0, 1000) || null;
  }
  if (raw.termsText !== undefined) {
    data.termsText = raw.termsText === null ? null : asTrimmedString(raw.termsText)?.slice(0, 1000) || null;
  }
  if (raw.consentTextVersion !== undefined) {
    const v = asTrimmedString(raw.consentTextVersion);
    if (!v || v.length > 20) return { ok: false, error: 'consentTextVersion must be 1-20 characters' };
    data.consentTextVersion = v;
  }
  if (raw.isActive !== undefined) {
    const v = asBoolean(raw.isActive);
    if (v === undefined) return { ok: false, error: 'isActive must be a boolean' };
    data.isActive = v;
  }
  if (raw.expiresAt !== undefined) {
    const exp = asOptionalIsoDate(raw.expiresAt);
    if (!exp.ok) return { ok: false, error: exp.error };
    data.expiresAt = exp.value ?? null;
  }
  return { ok: true, data };
}

export interface PublicOptInInput {
  firstName: string;
  fullName: string | null;
  phone: string;
  birthdayMonth: number | null | undefined;
  favoriteDishes: string[] | undefined;
  reviewRating: number | null | undefined;
  reviewNote: string | null | undefined;
  consentAccepted: true;
}

export function validatePublicOptIn(raw: Record<string, unknown>): ValidationResult<PublicOptInInput> {
  const rawFullName = asTrimmedString(raw.fullName);
  const rawFirstName = asTrimmedString(raw.firstName);

  let fullName: string | null = null;
  let firstName = '';

  if (rawFullName) {
    if (rawFullName.length > 120) {
      return { ok: false, error: 'Full name must be 120 characters or fewer.' };
    }
    fullName = rawFullName;
    const token = rawFullName.split(/\s+/)[0] || '';
    firstName = token.slice(0, 80);
  } else if (rawFirstName) {
    if (rawFirstName.length > 80) {
      return { ok: false, error: 'Please enter a valid name.' };
    }
    firstName = rawFirstName;
    fullName = rawFirstName;
  }

  if (!firstName) {
    return { ok: false, error: 'Please enter your full name.' };
  }

  const phone = asTrimmedString(raw.phone);
  if (!phone || phone.length < 6 || phone.length > 32) return { ok: false, error: 'Please enter a valid WhatsApp number.' };

  let birthdayMonth: number | null | undefined = undefined;
  if (raw.birthdayMonth !== undefined && raw.birthdayMonth !== null && raw.birthdayMonth !== '') {
    const parsed = asIntInRange(raw.birthdayMonth, 1, 12);
    if (parsed === undefined) return { ok: false, error: 'Birthday month must be between 1 and 12.' };
    birthdayMonth = parsed;
  }

  let favoriteDishes: string[] | undefined = undefined;
  if (raw.favoriteDishes !== undefined && raw.favoriteDishes !== null) {
    if (!Array.isArray(raw.favoriteDishes)) {
      return { ok: false, error: 'Favourite dishes must be a list.' };
    }
    const cleaned: string[] = [];
    for (const item of raw.favoriteDishes) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (trimmed.length > 60) {
        return { ok: false, error: 'Each favourite dish must be 60 characters or fewer.' };
      }
      cleaned.push(trimmed);
    }
    if (cleaned.length > 3) {
      return { ok: false, error: 'Please list up to 3 favourite dishes.' };
    }
    favoriteDishes = cleaned;
  }

  let reviewRating: number | null | undefined = undefined;
  if (raw.reviewRating !== undefined && raw.reviewRating !== null && raw.reviewRating !== '') {
    const parsed = asIntInRange(raw.reviewRating, 1, 5);
    if (parsed === undefined) return { ok: false, error: 'Rating must be between 1 and 5.' };
    reviewRating = parsed;
  }

  let reviewNote: string | null | undefined = undefined;
  if (raw.reviewNote !== undefined) {
    if (raw.reviewNote === null || raw.reviewNote === '') {
      reviewNote = null;
    } else if (typeof raw.reviewNote === 'string') {
      const trimmed = raw.reviewNote.trim();
      if (trimmed.length > 600) {
        return { ok: false, error: 'Review note must be 600 characters or fewer.' };
      }
      reviewNote = trimmed || null;
    } else {
      return { ok: false, error: 'Review note must be text.' };
    }
  }

  if (raw.consentAccepted !== true) {
    return { ok: false, error: 'Please accept WhatsApp messaging consent to join.' };
  }

  return {
    ok: true,
    data: {
      firstName,
      fullName,
      phone,
      birthdayMonth,
      favoriteDishes,
      reviewRating,
      reviewNote,
      consentAccepted: true,
    },
  };
}

export interface SendTestMessageInput {
  templateId: string;
  recipientPhone: string;
  bodyVariables: string[];
  mode: 'send_now' | 'queue';
}

export function validateSendTestMessage(raw: Record<string, unknown>): ValidationResult<SendTestMessageInput> {
  const templateId = asTrimmedString(raw.templateId);
  if (!templateId || templateId.length > 128) return { ok: false, error: 'templateId is required' };

  const recipientPhone = asTrimmedString(raw.recipientPhone);
  if (!recipientPhone || recipientPhone.length < 6 || recipientPhone.length > 32) {
    return { ok: false, error: 'recipientPhone is required (6-32 chars)' };
  }

  let bodyVariables: string[] = [];
  if (raw.bodyVariables !== undefined) {
    if (!Array.isArray(raw.bodyVariables) || raw.bodyVariables.length > 10) {
      return { ok: false, error: 'bodyVariables must be an array of at most 10 strings' };
    }
    bodyVariables = raw.bodyVariables.map((v) => String(v ?? '').slice(0, 500));
  }

  const mode = raw.mode === 'queue' ? 'queue' : 'send_now';
  return { ok: true, data: { templateId, recipientPhone, bodyVariables, mode } };
}
