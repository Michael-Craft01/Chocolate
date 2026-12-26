/**
 * Strict E.164 phone number normalization and validation.
 * Tuned for Zimbabwe (+263) and common regional / international markets.
 */

export interface CountryDialRule {
    dialCode: string; // Digits only, e.g. "263"
    /** Valid national significant number (NSN) digit lengths (excluding leading trunk 0) */
    nsnLengths: readonly number[];
    /** Optional regex validating mobile/subscriber NSN prefixes for stricter checks */
    nationalPattern?: RegExp;
}

const COUNTRY_RULES: Readonly<Record<string, CountryDialRule>> = {
    ZW: {
        dialCode: '263',
        nsnLengths: [9], // e.g. 771234567, 712345678, 782345678, 242123456
        nationalPattern: /^(?:7[13478]\d{7}|[1-68]\d{8})$/,
    },
    ZA: {
        dialCode: '27',
        nsnLengths: [9],
        nationalPattern: /^[1-8]\d{8}$/,
    },
    BW: {
        dialCode: '267',
        nsnLengths: [7, 8],
        nationalPattern: /^[2-7]\d{6,7}$/,
    },
    ZM: {
        dialCode: '260',
        nsnLengths: [9],
        nationalPattern: /^[279]\d{8}$/,
    },
    GB: {
        dialCode: '44',
        nsnLengths: [9, 10],
        nationalPattern: /^[1-9]\d{8,9}$/,
    },
    US: {
        dialCode: '1',
        nsnLengths: [10],
        nationalPattern: /^[2-9]\d{2}[2-9]\d{6}$/,
    },
};

const E164_PATTERN = /^\+[1-9]\d{6,14}$/;
const ALLOWED_INPUT_CHARS = /^[+\d\s().-]+$/;

const DIAL_CODE_TO_COUNTRY: ReadonlyArray<readonly [string, string]> = Object.entries(COUNTRY_RULES)
    .map(([iso, rule]) => [rule.dialCode, iso] as const)
    // Longest dial code first so 263 matches before 2
    .sort((a, b) => b[0].length - a[0].length);

export class PhoneValidationError extends Error {
    public readonly rawInput: string;
    constructor(message: string, rawInput: string) {
        super(message);
        this.name = 'PhoneValidationError';
        this.rawInput = rawInput;
    }
}

export function isValidE164(value: unknown): value is string {
    return typeof value === 'string' && E164_PATTERN.test(value);
}

/**
 * Strips formatting characters, rejecting unexpected letters/symbols to avoid silently
 * mangling corrupt inputs (e.g. "0771234567 ext 99" or SQL/HTML payloads).
 */
function sanitizeDialString(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new PhoneValidationError('Phone number is required', raw);
    }
    if (trimmed.length > 32) {
        throw new PhoneValidationError('Phone number exceeds maximum allowed length', raw);
    }
    if (!ALLOWED_INPUT_CHARS.test(trimmed)) {
        throw new PhoneValidationError('Phone number contains invalid characters', raw);
    }

    const plusCount = (trimmed.match(/\+/g) || []).length;
    if (plusCount > 1 || (plusCount === 1 && !trimmed.startsWith('+'))) {
        throw new PhoneValidationError('Plus sign (+) is only allowed at the start of a phone number', raw);
    }

    return trimmed.replace(/[\s().-]/g, '');
}

function validateAgainstCountryRule(isoCode: string, nsn: string, raw: string): void {
    const rule = COUNTRY_RULES[isoCode];
    if (!rule) return;

    if (!rule.nsnLengths.includes(nsn.length)) {
        throw new PhoneValidationError(
            `Invalid ${isoCode} phone number length (expected ${rule.nsnLengths.join(' or ')} national digits)`,
            raw
        );
    }
    if (rule.nationalPattern && !rule.nationalPattern.test(nsn)) {
        throw new PhoneValidationError(`Invalid ${isoCode} phone number format`, raw);
    }
}

/**
 * Normalizes a raw phone number into strict E.164 format (e.g. "+263771234567").
 * Throws PhoneValidationError if invalid.
 *
 * Examples (defaultCountryCode = "ZW"):
 * - "077 123 4567"   -> "+263771234567"
 * - "771234567"      -> "+263771234567"
 * - "263771234567"   -> "+263771234567"
 * - "00263771234567" -> "+263771234567"
 * - "+263 0771234567"-> "+263771234567" (common user typo: trunk 0 after country code)
 * - "+27 82 123 4567"-> "+27821234567"
 */
export function normalizePhoneToE164(raw: string, defaultCountryCode = 'ZW'): string {
    if (typeof raw !== 'string') {
        throw new PhoneValidationError('Phone number must be a string', String(raw));
    }

    const iso = defaultCountryCode.trim().toUpperCase();
    const defaultRule = COUNTRY_RULES[iso];
    if (!defaultRule) {
        throw new PhoneValidationError(`Unsupported default country code: ${iso}`, raw);
    }

    const cleaned = sanitizeDialString(raw);
    let internationalDigits: string | null = null;

    if (cleaned.startsWith('+')) {
        internationalDigits = cleaned.slice(1);
    } else if (cleaned.startsWith('00')) {
        internationalDigits = cleaned.slice(2);
    } else if (cleaned.startsWith(defaultRule.dialCode)) {
        const rest = cleaned.slice(defaultRule.dialCode.length);
        const normalizedRest = rest.startsWith('0') ? rest.slice(1) : rest;
        if (defaultRule.nsnLengths.includes(normalizedRest.length)) {
            internationalDigits = defaultRule.dialCode + normalizedRest;
        }
    }

    let candidate: string;
    if (internationalDigits !== null) {
        if (!/^\d+$/.test(internationalDigits)) {
            throw new PhoneValidationError('Phone number must contain digits only', raw);
        }

        // Handle common user mistake of keeping trunk '0' after a known dial code (e.g. +2630771234567)
        const matchedCountry = DIAL_CODE_TO_COUNTRY.find(([code]) => internationalDigits!.startsWith(code));
        if (matchedCountry) {
            const [dialCode, matchedIso] = matchedCountry;
            let nsn = internationalDigits.slice(dialCode.length);
            if (nsn.startsWith('0')) {
                nsn = nsn.slice(1);
            }
            validateAgainstCountryRule(matchedIso, nsn, raw);
            candidate = `+${dialCode}${nsn}`;
        } else {
            if (internationalDigits.startsWith('0')) {
                throw new PhoneValidationError('International country code cannot start with 0', raw);
            }
            candidate = `+${internationalDigits}`;
        }
    } else {
        // National format for defaultCountryCode
        const nsn = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned;
        if (!/^\d+$/.test(nsn)) {
            throw new PhoneValidationError('Phone number must contain digits only', raw);
        }
        validateAgainstCountryRule(iso, nsn, raw);
        candidate = `+${defaultRule.dialCode}${nsn}`;
    }

    if (!isValidE164(candidate)) {
        throw new PhoneValidationError('Phone number is not valid E.164 format', raw);
    }

    return candidate;
}

/**
 * Non-throwing variant of `normalizePhoneToE164` for bulk enrichment/scraping pipelines.
 */
export function tryNormalizePhoneToE164(raw: string | null | undefined, defaultCountryCode = 'ZW'): string | null {
    if (!raw) return null;
    try {
        return normalizePhoneToE164(raw, defaultCountryCode);
    } catch {
        return null;
    }
}

/**
 * Meta WhatsApp Cloud API expects the recipient `to` field as E.164 digits without the leading `+`.
 */
export function formatPhoneForMeta(e164: string): string {
    if (!isValidE164(e164)) {
        throw new PhoneValidationError('Expected a valid E.164 phone number', e164);
    }
    return e164.slice(1);
}

/**
 * Masks a phone number for safe operational logging (e.g. "+26377****567").
 */
export function maskPhoneForLog(e164: string): string {
    if (typeof e164 !== 'string' || e164.length < 7) {
        return '***';
    }
    return `${e164.slice(0, 6)}****${e164.slice(-3)}`;
}
