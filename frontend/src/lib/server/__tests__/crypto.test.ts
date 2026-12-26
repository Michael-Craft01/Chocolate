import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    parseEncryptionKey,
    loadTokenKeyring,
    encryptSecret,
    decryptSecret,
    timingSafeEqualString,
    extractBearerToken,
    verifyMetaWebhookSignature,
    generateSecureHexToken,
} from '../crypto';

const KEY_V1_HEX = crypto.randomBytes(32).toString('hex');
const KEY_V2_B64 = crypto.randomBytes(32).toString('base64');

test('parseEncryptionKey accepts 64-char hex and 32-byte canonical base64', () => {
    const k1 = parseEncryptionKey(KEY_V1_HEX);
    assert.equal(k1.length, 32);

    const k2 = parseEncryptionKey(KEY_V2_B64);
    assert.equal(k2.length, 32);

    assert.deepEqual(parseEncryptionKey(`  ${KEY_V1_HEX}  `), k1);
});

test('parseEncryptionKey rejects empty, wrong length, and malformed keys', () => {
    assert.throws(() => parseEncryptionKey(''));
    assert.throws(() => parseEncryptionKey('abcd'));
    assert.throws(() => parseEncryptionKey(crypto.randomBytes(16).toString('hex')));
    assert.throws(() => parseEncryptionKey(crypto.randomBytes(16).toString('base64')));
    assert.throws(() => parseEncryptionKey('not-a-valid-key-at-all!'));
});

test('encryptSecret and decryptSecret round-trip with random IVs', () => {
    const key = parseEncryptionKey(KEY_V1_HEX);
    const secret = 'EAAGm0PX4ZCpsBA...very-secret-meta-system-user-token';

    const enc1 = encryptSecret(secret, key);
    const enc2 = encryptSecret(secret, key);

    assert.notEqual(enc1.ciphertext, enc2.ciphertext, 'IV must be freshly randomized per call');
    assert.equal(enc1.ciphertext.split(':').length, 3);
    assert.equal(decryptSecret(enc1.ciphertext, key), secret);
    assert.equal(decryptSecret(enc2.ciphertext, key), secret);
});

test('encryptSecret and decryptSecret enforce AAD binding against tenant transplant', () => {
    const key = parseEncryptionKey(KEY_V1_HEX);
    const secret = 'meta-token-tenant-a';
    const enc = encryptSecret(secret, key, 'ws_a:phone_123');

    assert.equal(decryptSecret(enc.ciphertext, key, 1, 'ws_a:phone_123'), secret);
    assert.throws(
        () => decryptSecret(enc.ciphertext, key, 1, 'ws_b:phone_123'),
        /Failed to authenticate/
    );
    assert.throws(
        () => decryptSecret(enc.ciphertext, key, 1),
        /Failed to authenticate/
    );
});

test('decryptSecret rejects tampered ciphertext, tag, IV, and wrong key without leaking secret', () => {
    const keyA = parseEncryptionKey(KEY_V1_HEX);
    const keyB = parseEncryptionKey(KEY_V2_B64);
    const secret = 'ULTRA_SECRET_VALUE_DO_NOT_LEAK';
    const { ciphertext } = encryptSecret(secret, keyA);
    const [ivB64, tagB64, dataB64] = ciphertext.split(':');

    const flipFirstByte = (b64: string) => {
        const buf = Buffer.from(b64, 'base64');
        buf[0] ^= 0xff;
        return buf.toString('base64');
    };

    const tamperedCases = [
        `${flipFirstByte(ivB64!)}:${tagB64}:${dataB64}`,
        `${ivB64}:${flipFirstByte(tagB64!)}:${dataB64}`,
        `${ivB64}:${tagB64}:${flipFirstByte(dataB64!)}`,
    ];

    for (const tampered of tamperedCases) {
        assert.throws(() => decryptSecret(tampered, keyA), (err: Error) => {
            assert.equal(err.message.includes(secret), false);
            return true;
        });
    }

    assert.throws(() => decryptSecret(ciphertext, keyB), (err: Error) => {
        assert.equal(err.message.includes(secret), false);
        return true;
    });

    assert.throws(() => decryptSecret('bad:format', keyA));
    assert.throws(() => decryptSecret('::', keyA));
    assert.throws(() => decryptSecret('', keyA));
    assert.throws(() => encryptSecret('', keyA));
});

test('loadTokenKeyring supports rotation across multiple versions', () => {
    const keyring = loadTokenKeyring({
        NODE_ENV: 'test',
        TOKEN_KEY_VERSION: '2',
        TOKEN_ENCRYPTION_KEYS: `v1:${KEY_V1_HEX}`,
        TOKEN_ENCRYPTION_KEY: KEY_V2_B64,
    });

    assert.equal(keyring.activeVersion, 2);

    const oldEnv = encryptSecret('legacy-token', parseEncryptionKey(KEY_V1_HEX));
    const newEnv = encryptSecret('fresh-token', keyring);

    assert.equal(newEnv.keyVersion, 2);
    assert.equal(decryptSecret(oldEnv.ciphertext, keyring, 1), 'legacy-token');
    assert.equal(decryptSecret(newEnv.ciphertext, keyring, 2), 'fresh-token');
    assert.throws(() => decryptSecret(newEnv.ciphertext, keyring, 99), /not available/);
});

test('loadTokenKeyring rejects duplicate versions and missing active key', () => {
    assert.throws(() => loadTokenKeyring({
        NODE_ENV: 'test',
        TOKEN_KEY_VERSION: '1',
        TOKEN_ENCRYPTION_KEYS: `v1:${KEY_V1_HEX}`,
        TOKEN_ENCRYPTION_KEY: KEY_V2_B64,
    }));
    assert.throws(() => loadTokenKeyring({
        NODE_ENV: 'test',
        TOKEN_KEY_VERSION: '3',
        TOKEN_ENCRYPTION_KEYS: `v1:${KEY_V1_HEX},v2:${KEY_V2_B64}`,
    }));
    assert.throws(() => loadTokenKeyring({ NODE_ENV: 'test', TOKEN_KEY_VERSION: '0', TOKEN_ENCRYPTION_KEY: KEY_V1_HEX }));
});

test('timingSafeEqualString handles matches, mismatches, differing lengths, and bad types', () => {
    assert.equal(timingSafeEqualString('secret-abc', 'secret-abc'), true);
    assert.equal(timingSafeEqualString('secret-abc', 'secret-abd'), false);
    assert.equal(timingSafeEqualString('short', 'much-longer-secret'), false);
    assert.equal(timingSafeEqualString('', ''), false);
    assert.equal(timingSafeEqualString(undefined, 'secret'), false);
    assert.equal(timingSafeEqualString(['a', 'b'], 'a'), false);
});

test('extractBearerToken only accepts clean Authorization Bearer headers', () => {
    assert.equal(extractBearerToken('Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig'), 'eyJhbGciOiJIUzI1NiJ9.payload.sig');
    assert.equal(extractBearerToken('bearer abc.def.ghi'), 'abc.def.ghi');
    assert.equal(extractBearerToken('  Bearer   token123  '), 'token123');
    assert.equal(extractBearerToken('Basic dXNlcjpwYXNz'), null);
    assert.equal(extractBearerToken('Bearer '), null);
    assert.equal(extractBearerToken('Bearer tok1 tok2'), null);
    assert.equal(extractBearerToken(undefined), null);
    assert.equal(extractBearerToken(['Bearer a', 'Bearer b']), null);
});

test('verifyMetaWebhookSignature validates raw HMAC-SHA256 accurately', () => {
    const appSecret = 'test_meta_app_secret';
    const rawBody = Buffer.from('{"object":"whatsapp_business_account","entry":[]}', 'utf8');
    const validSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');

    assert.equal(verifyMetaWebhookSignature(rawBody, validSig, appSecret), true);
    assert.equal(verifyMetaWebhookSignature(Buffer.from('{"tampered":true}'), validSig, appSecret), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, validSig, 'wrong_secret'), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, validSig.replace('sha256=', ''), appSecret), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, 'sha256=deadbeef', appSecret), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, undefined, appSecret), false);
});

test('generateSecureHexToken produces cryptographically random hex strings', () => {
    const a = generateSecureHexToken(32);
    const b = generateSecureHexToken(32);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.match(b, /^[0-9a-f]{64}$/);
    assert.notEqual(a, b);
});
