import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parseRuntimeConfig } from '../src/lib/configSchema.ts';

const VALID_HEX_KEY = crypto.randomBytes(32).toString('hex');
const VALID_B64_KEY = crypto.randomBytes(32).toString('base64');
const VALID_TRIGGER_SECRET = crypto.randomBytes(24).toString('hex'); // 48 chars

test('parseRuntimeConfig succeeds with minimal development config', () => {
    const cfg = parseRuntimeConfig({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/hyprlead',
    });

    assert.equal(cfg.NODE_ENV, 'development');
    assert.equal(cfg.PORT, 3005);
    assert.equal(cfg.ENGINE_TRIGGER_SECRET, '');
    assert.equal(cfg.META_GRAPH_API_VERSION, 'v22.0');
    assert.equal(cfg.DISPATCH_CRON_SCHEDULE, '*/2 * * * *');
});

test('parseRuntimeConfig rejects legacy insecure dev-engine-trigger everywhere', () => {
    assert.throws(() => parseRuntimeConfig({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/hyprlead',
        ENGINE_TRIGGER_SECRET: 'dev-engine-trigger',
    }), /legacy default/);
});

test('parseRuntimeConfig enforces strict security checks in production', () => {
    const baseProd = {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/hyprlead',
        SUPABASE_URL: 'https://project.supabase.co',
        ENGINE_TRIGGER_SECRET: VALID_TRIGGER_SECRET,
        TOKEN_ENCRYPTION_KEY: VALID_HEX_KEY,
    };

    const okHex = parseRuntimeConfig(baseProd);
    assert.equal(okHex.NODE_ENV, 'production');

    const okB64 = parseRuntimeConfig({ ...baseProd, TOKEN_ENCRYPTION_KEY: VALID_B64_KEY });
    assert.equal(okB64.TOKEN_ENCRYPTION_KEY, VALID_B64_KEY);

    assert.throws(() => parseRuntimeConfig({ ...baseProd, ENGINE_TRIGGER_SECRET: '' }), /ENGINE_TRIGGER_SECRET/);
    assert.throws(() => parseRuntimeConfig({ ...baseProd, ENGINE_TRIGGER_SECRET: 'too-short' }), /ENGINE_TRIGGER_SECRET/);
    assert.throws(() => parseRuntimeConfig({ ...baseProd, DATABASE_URL: 'file:./dev.db' }), /PostgreSQL/);
    assert.throws(() => parseRuntimeConfig({ ...baseProd, TOKEN_ENCRYPTION_KEY: '' }), /TOKEN_ENCRYPTION_KEY/);
    assert.throws(() => parseRuntimeConfig({ ...baseProd, TOKEN_ENCRYPTION_KEY: 'invalid-key' }), /Encryption key/);
    assert.throws(() => parseRuntimeConfig({ ...baseProd, SUPABASE_URL: 'http://localhost:54321' }), /SUPABASE_URL/);
    assert.throws(() => parseRuntimeConfig({
        ...baseProd,
        META_APP_SECRET: 'some-secret',
        META_WEBHOOK_VERIFY_TOKEN: '',
    }), /META_WEBHOOK_VERIFY_TOKEN/);
});

test('parseRuntimeConfig validates META_GRAPH_API_VERSION and numeric bounds', () => {
    assert.throws(() => parseRuntimeConfig({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
        META_GRAPH_API_VERSION: '22.0',
    }), /META_GRAPH_API_VERSION/);

    assert.throws(() => parseRuntimeConfig({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
        MAX_CAMPAIGNS_PER_SWEEP: '9999',
    }), /MAX_CAMPAIGNS_PER_SWEEP/);
});
