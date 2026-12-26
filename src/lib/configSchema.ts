import { z } from 'zod';
import { loadTokenKeyring } from './crypto.js';

const optionalPositiveInt = (defaultValue: number, min: number, max: number) =>
    z.preprocess((val) => {
        if (val === undefined || val === null || val === '') return defaultValue;
        const parsed = typeof val === 'string' ? Number.parseInt(val, 10) : val;
        return parsed;
    }, z.number().int().min(min).max(max));

const optionalUrl = (defaultValue: string) =>
    z.preprocess((val) => (val === '' || val === undefined ? defaultValue : val), z.string().url());

const baseConfigSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: optionalPositiveInt(3005, 1, 65535),

    GEMINI_API_KEY: z.string().optional().default(''),
    DISCORD_WEBHOOK: optionalUrl('https://example.com/webhook-placeholder'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DIRECT_URL: z.string().optional(),
    LOG_LEVEL: z.enum(['info', 'debug', 'error', 'warn']).default('info'),
    CRON_SCHEDULE: z.string().min(1).default('0 */6 * * *'),
    DISPATCH_CRON_SCHEDULE: z.string().min(1).default('*/2 * * * *'),
    ROTATION_PERIOD_DAYS: optionalPositiveInt(7, 1, 90),

    // Supabase Config (optional in headless CI/RUN_ONCE mode)
    SUPABASE_URL: z.string().optional().default('http://localhost:54321'),
    SUPABASE_ANON_KEY: z.string().optional().default('placeholder-anon-key'),
    SUPABASE_JWT_SECRET: z.string().optional().default(''),

    // Locked to Gemma models per product requirement.
    GEMINI_MODEL: z.string().min(1).default('gemma-4-26b-a4b-it'),
    FALLBACK_MODEL: z.string().min(1).default('gemma-3-27b-it'),

    // No insecure default secret. Empty string disables /api/engine/trigger (503).
    ENGINE_TRIGGER_SECRET: z.string().optional().default(''),
    MAX_CAMPAIGNS_PER_SWEEP: optionalPositiveInt(50, 1, 500),

    // Token encryption for per-client WhatsApp Cloud API access tokens
    TOKEN_ENCRYPTION_KEY: z.string().optional().default(''),
    TOKEN_ENCRYPTION_KEYS: z.string().optional().default(''),
    TOKEN_KEY_VERSION: optionalPositiveInt(1, 1, 1000),

    // Meta WhatsApp Cloud API / Coexistence Tech Provider config
    META_APP_ID: z.string().optional().default(''),
    META_APP_SECRET: z.string().optional().default(''),
    META_WEBHOOK_VERIFY_TOKEN: z.string().optional().default(''),
    META_GRAPH_API_VERSION: z.string().regex(/^v\d+\.\d+$/, 'META_GRAPH_API_VERSION must look like "v22.0"').default('v22.0'),

    // Resend Config
    RESEND_API_KEY: z.string().optional(),
    RESEND_FROM_EMAIL: z.string().email().default('onboarding@resend.dev'),

    // UI & API Config
    FRONTEND_URL: optionalUrl('http://localhost:3000'),
    BACKEND_URL: optionalUrl('http://localhost:3005'),
});

export type RuntimeConfig = z.infer<typeof baseConfigSchema>;

/**
 * Validates runtime environment configuration.
 * Fails closed in production: invalid or weak security-critical config throws immediately.
 */
export function parseRuntimeConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
    const nodeEnv = env.NODE_ENV || 'development';
    const isProduction = nodeEnv === 'production';

    const parsed = baseConfigSchema.safeParse({
        ...env,
        NODE_ENV: nodeEnv,
    });

    if (!parsed.success) {
        const issues = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`)
            .join('; ');
        throw new Error(`Invalid runtime configuration: ${issues}`);
    }

    const cfg = parsed.data;

    if (isProduction) {
        const errors: string[] = [];

        if (!cfg.ENGINE_TRIGGER_SECRET || cfg.ENGINE_TRIGGER_SECRET.length < 32) {
            errors.push('ENGINE_TRIGGER_SECRET must be set and at least 32 characters in production');
        }
        if (cfg.ENGINE_TRIGGER_SECRET === 'dev-engine-trigger') {
            errors.push('ENGINE_TRIGGER_SECRET must not use the legacy default value');
        }
        if (!cfg.DATABASE_URL.startsWith('postgresql://') && !cfg.DATABASE_URL.startsWith('postgres://')) {
            errors.push('DATABASE_URL must be a PostgreSQL connection string in production');
        }
        if (!cfg.TOKEN_ENCRYPTION_KEY && !cfg.TOKEN_ENCRYPTION_KEYS) {
            errors.push('TOKEN_ENCRYPTION_KEY or TOKEN_ENCRYPTION_KEYS is required in production');
        } else {
            try {
                loadTokenKeyring({
                    ...env,
                    TOKEN_ENCRYPTION_KEY: cfg.TOKEN_ENCRYPTION_KEY,
                    TOKEN_ENCRYPTION_KEYS: cfg.TOKEN_ENCRYPTION_KEYS,
                    TOKEN_KEY_VERSION: String(cfg.TOKEN_KEY_VERSION),
                });
            } catch (err) {
                errors.push(err instanceof Error ? err.message : 'Invalid token encryption keyring');
            }
        }
        if (cfg.SUPABASE_URL === 'http://localhost:54321') {
            errors.push('SUPABASE_URL must be configured to a non-localhost URL in production');
        }
        if (cfg.META_APP_SECRET && !cfg.META_WEBHOOK_VERIFY_TOKEN) {
            errors.push('META_WEBHOOK_VERIFY_TOKEN is required when META_APP_SECRET is set');
        }

        if (errors.length > 0) {
            throw new Error(`Production configuration security check failed: ${errors.join('; ')}`);
        }
    } else if (cfg.ENGINE_TRIGGER_SECRET === 'dev-engine-trigger') {
        throw new Error('ENGINE_TRIGGER_SECRET must not use the insecure legacy default "dev-engine-trigger"');
    }

    return cfg;
}
