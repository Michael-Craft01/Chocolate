import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12; // Recommended 96-bit nonce for AES-GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag
const KEY_LENGTH_BYTES = 32; // 256-bit key
const ENVELOPE_SEPARATOR = ':';
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export interface EncryptedPayload {
    ciphertext: string; // "<iv_b64>:<authTag_b64>:<ciphertext_b64>"
    keyVersion: number;
}

export interface TokenKeyring {
    activeVersion: number;
    keys: ReadonlyMap<number, Buffer>;
}

/**
 * Decodes a 256-bit symmetric encryption key from either 64-char hex or base64.
 * Rejects keys that do not decode to exactly 32 bytes.
 */
export function parseEncryptionKey(rawKey: string): Buffer {
    const trimmed = rawKey.trim();
    if (!trimmed) {
        throw new Error('Encryption key must not be empty');
    }

    let key: Buffer;
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        key = Buffer.from(trimmed, 'hex');
    } else if (BASE64_PATTERN.test(trimmed) && trimmed.length % 4 === 0) {
        key = Buffer.from(trimmed, 'base64');
        // Ensure canonical base64 decoding (no ignored junk bytes)
        if (key.toString('base64') !== trimmed) {
            throw new Error('Encryption key is not valid canonical base64');
        }
    } else {
        throw new Error('Encryption key must be a 64-character hex string or 32-byte base64 string');
    }

    if (key.length !== KEY_LENGTH_BYTES) {
        throw new Error(`Encryption key must decode to exactly ${KEY_LENGTH_BYTES} bytes`);
    }

    return key;
}

/**
 * Builds a versioned keyring from environment variables.
 * Supports TOKEN_ENCRYPTION_KEY (with TOKEN_KEY_VERSION, default 1) and/or
 * TOKEN_ENCRYPTION_KEYS (comma-separated "v1:<key>,v2:<key>" or "1:<key>,2:<key>").
 */
export function loadTokenKeyring(env: NodeJS.ProcessEnv = process.env): TokenKeyring {
    const keys = new Map<number, Buffer>();

    const activeVersionRaw = env.TOKEN_KEY_VERSION?.trim() || '1';
    if (!/^\d+$/.test(activeVersionRaw)) {
        throw new Error('TOKEN_KEY_VERSION must be a positive integer');
    }
    const activeVersion = Number.parseInt(activeVersionRaw, 10);
    if (!Number.isSafeInteger(activeVersion) || activeVersion < 1) {
        throw new Error('TOKEN_KEY_VERSION must be a positive integer');
    }

    const multiRaw = env.TOKEN_ENCRYPTION_KEYS?.trim();
    if (multiRaw) {
        for (const entry of multiRaw.split(',')) {
            const trimmedEntry = entry.trim();
            if (!trimmedEntry) continue;
            const sepIndex = trimmedEntry.indexOf(':');
            if (sepIndex === -1) {
                throw new Error('TOKEN_ENCRYPTION_KEYS entries must follow "<version>:<key>" format');
            }
            const versionLabel = trimmedEntry.slice(0, sepIndex).trim().replace(/^v/i, '');
            const keyMaterial = trimmedEntry.slice(sepIndex + 1).trim();
            if (!/^\d+$/.test(versionLabel)) {
                throw new Error(`Invalid key version in TOKEN_ENCRYPTION_KEYS: "${versionLabel}"`);
            }
            const version = Number.parseInt(versionLabel, 10);
            if (!Number.isSafeInteger(version) || version < 1) {
                throw new Error(`Invalid key version in TOKEN_ENCRYPTION_KEYS: "${versionLabel}"`);
            }
            if (keys.has(version)) {
                throw new Error(`Duplicate key version ${version} in TOKEN_ENCRYPTION_KEYS`);
            }
            keys.set(version, parseEncryptionKey(keyMaterial));
        }
    }

    const singleKey = env.TOKEN_ENCRYPTION_KEY?.trim();
    if (singleKey) {
        if (keys.has(activeVersion)) {
            throw new Error(`Key version ${activeVersion} is specified in both TOKEN_ENCRYPTION_KEY and TOKEN_ENCRYPTION_KEYS`);
        }
        keys.set(activeVersion, parseEncryptionKey(singleKey));
    }

    if (!keys.has(activeVersion)) {
        throw new Error(`Missing encryption key for active version ${activeVersion}`);
    }

    return { activeVersion, keys };
}

/**
 * Encrypts a secret string (e.g. Meta Cloud API access token) with AES-256-GCM.
 * Optional `aad` binds ciphertext to a specific record context (e.g. workspaceId:phoneNumberId)
 * to prevent ciphertext transplant attacks across tenant rows.
 *
 * Output format: "<iv_b64>:<authTag_b64>:<ciphertext_b64>"
 */
export function encryptSecret(
    plaintext: string,
    keyOrKeyring: Buffer | TokenKeyring,
    aad?: string
): EncryptedPayload {
    if (typeof plaintext !== 'string' || plaintext.length === 0) {
        throw new Error('Cannot encrypt empty secret');
    }

    let key: Buffer;
    let keyVersion = 1;
    if (Buffer.isBuffer(keyOrKeyring)) {
        if (keyOrKeyring.length !== KEY_LENGTH_BYTES) {
            throw new Error(`Encryption key must be exactly ${KEY_LENGTH_BYTES} bytes`);
        }
        key = keyOrKeyring;
    } else {
        const activeKey = keyOrKeyring.keys.get(keyOrKeyring.activeVersion);
        if (!activeKey) {
            throw new Error(`Active encryption key version ${keyOrKeyring.activeVersion} not found in keyring`);
        }
        key = activeKey;
        keyVersion = keyOrKeyring.activeVersion;
    }

    const iv = crypto.randomBytes(IV_LENGTH_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
    });

    if (aad !== undefined) {
        cipher.setAAD(Buffer.from(aad, 'utf8'));
    }

    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
        ciphertext: [
            iv.toString('base64'),
            authTag.toString('base64'),
            encrypted.toString('base64'),
        ].join(ENVELOPE_SEPARATOR),
        keyVersion,
    };
}

/**
 * Decrypts a secret produced by `encryptSecret`.
 * Throws a generic error without leaking plaintext or key material on any failure.
 */
export function decryptSecret(
    envelope: string,
    keyOrKeyring: Buffer | TokenKeyring,
    keyVersion = 1,
    aad?: string
): string {
    if (typeof envelope !== 'string' || envelope.length === 0) {
        throw new Error('Encrypted payload is missing');
    }

    const parts = envelope.split(ENVELOPE_SEPARATOR);
    if (parts.length !== 3) {
        throw new Error('Malformed encrypted payload envelope');
    }

    const [ivB64, authTagB64, dataB64] = parts;
    if (!ivB64 || !authTagB64 || !dataB64) {
        throw new Error('Malformed encrypted payload envelope');
    }
    if (!BASE64_PATTERN.test(ivB64) || !BASE64_PATTERN.test(authTagB64) || !BASE64_PATTERN.test(dataB64)) {
        throw new Error('Malformed encrypted payload encoding');
    }

    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const encryptedData = Buffer.from(dataB64, 'base64');

    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES || encryptedData.length === 0) {
        throw new Error('Invalid encrypted payload component lengths');
    }

    let key: Buffer;
    if (Buffer.isBuffer(keyOrKeyring)) {
        if (keyOrKeyring.length !== KEY_LENGTH_BYTES) {
            throw new Error(`Encryption key must be exactly ${KEY_LENGTH_BYTES} bytes`);
        }
        key = keyOrKeyring;
    } else {
        const versionedKey = keyOrKeyring.keys.get(keyVersion);
        if (!versionedKey) {
            throw new Error(`Decryption key version ${keyVersion} is not available in keyring`);
        }
        key = versionedKey;
    }

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAuthTag(authTag);

    if (aad !== undefined) {
        decipher.setAAD(Buffer.from(aad, 'utf8'));
    }

    try {
        const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
        return decrypted.toString('utf8');
    } catch {
        throw new Error('Failed to authenticate or decrypt secret payload');
    }
}

/**
 * Constant-time string comparison using SHA-256 digests so input lengths do not leak.
 * Returns false if either input is empty or non-string.
 */
export function timingSafeEqualString(a: unknown, b: unknown): boolean {
    if (typeof a !== 'string' || typeof b !== 'string') {
        return false;
    }
    if (a.length === 0 || b.length === 0) {
        return false;
    }
    const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
    const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
    return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Extracts a single Bearer token from an Authorization header without accepting query params.
 */
export function extractBearerToken(authorizationHeader: unknown): string | null {
    if (typeof authorizationHeader !== 'string') {
        return null;
    }
    const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
    if (!match || !match[1]) {
        return null;
    }
    return match[1];
}

/**
 * Verifies a Meta webhook HMAC-SHA256 signature (`X-Hub-Signature-256: sha256=<hex>`)
 * against the exact raw request body bytes.
 */
export function verifyMetaWebhookSignature(
    rawBody: Buffer,
    signatureHeader: unknown,
    appSecret: string
): boolean {
    if (!Buffer.isBuffer(rawBody) || typeof signatureHeader !== 'string' || !appSecret) {
        return false;
    }
    const match = /^sha256=([0-9a-fA-F]{64})$/.exec(signatureHeader.trim());
    if (!match || !match[1]) {
        return false;
    }
    const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
    const received = Buffer.from(match[1], 'hex');
    if (expected.length !== received.length) {
        return false;
    }
    return crypto.timingSafeEqual(expected, received);
}

/**
 * Generates a cryptographically strong random hex token (default 32 bytes / 64 hex chars).
 */
export function generateSecureHexToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
}
