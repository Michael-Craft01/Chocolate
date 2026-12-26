import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyEngineTriggerSecret } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const CONNECT_TEST_TIMEOUT_MS = 10_000;

interface MaskedConnectionString {
  present: boolean;
  length: number;
  hasOuterWhitespace: boolean;
  wrappedInQuotes: boolean;
  containsBrackets: boolean;
  containsVariableNamePrefix: boolean;
  parseable: boolean;
  protocol?: string;
  username?: string;
  usernameHasProjectRef?: boolean;
  projectRef?: string | null;
  host?: string;
  port?: string;
  database?: string;
  query?: Record<string, string>;
  passwordLength?: number;
  passwordIsAlphanumeric?: boolean;
  passwordLooksLikePlaceholder?: boolean;
}

function describeConnectionString(raw: string | undefined): MaskedConnectionString {
  if (raw === undefined || raw === '') {
    return {
      present: false,
      length: 0,
      hasOuterWhitespace: false,
      wrappedInQuotes: false,
      containsBrackets: false,
      containsVariableNamePrefix: false,
      parseable: false,
    };
  }

  const trimmed = raw.trim();
  const base: MaskedConnectionString = {
    present: true,
    length: raw.length,
    hasOuterWhitespace: trimmed.length !== raw.length,
    wrappedInQuotes: /^["'].*["']$/.test(trimmed),
    containsBrackets: /[[\]]/.test(trimmed),
    containsVariableNamePrefix: /^(DATABASE_URL|DIRECT_URL)\s*=/i.test(trimmed),
    parseable: false,
  };

  try {
    const url = new URL(trimmed.replace(/^["']|["']$/g, ''));
    const username = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    const dotIndex = username.indexOf('.');
    const query: Record<string, string> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });

    return {
      ...base,
      parseable: true,
      protocol: url.protocol.replace(/:$/, ''),
      username: dotIndex > 0 ? `${username.slice(0, dotIndex)}.<ref>` : username,
      usernameHasProjectRef: dotIndex > 0,
      projectRef: dotIndex > 0 ? username.slice(dotIndex + 1) : null,
      host: url.hostname,
      port: url.port || '(default)',
      database: url.pathname.replace(/^\//, ''),
      query,
      passwordLength: password.length,
      passwordIsAlphanumeric: /^[A-Za-z0-9]+$/.test(password),
      passwordLooksLikePlaceholder: /YOUR[-_]?PASSWORD|PASSWORD|\*{3,}/i.test(password),
    };
  } catch {
    return base;
  }
}

function extractSupabaseRef(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const host = new URL(raw.trim()).hostname;
    return host.endsWith('.supabase.co') ? host.split('.')[0] : null;
  } catch {
    return null;
  }
}

function redactSecrets(message: string): string {
  let out = message;
  for (const raw of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    if (!raw) continue;
    try {
      const password = decodeURIComponent(new URL(raw.trim()).password);
      if (password.length >= 4) out = out.split(password).join('***');
    } catch {
      // Unparseable URL: nothing to redact.
    }
  }
  return out.replace(/postgres(ql)?:\/\/[^\s'"`]+/gi, 'postgresql://***').slice(0, 600);
}

async function runConnectionTest() {
  const started = Date.now();
  try {
    await Promise.race([
      prisma.$queryRawUnsafe('SELECT 1'),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Connection test timed out after ${CONNECT_TEST_TIMEOUT_MS}ms`)), CONNECT_TEST_TIMEOUT_MS)
      ),
    ]);
    return { ok: true as const, durationMs: Date.now() - started };
  } catch (err: unknown) {
    const e = err as { name?: string; errorCode?: string; code?: string; message?: string };
    return {
      ok: false as const,
      durationMs: Date.now() - started,
      errorName: e?.name ?? 'Error',
      errorCode: e?.errorCode ?? e?.code ?? null,
      message: redactSecrets(String(e?.message ?? err)),
    };
  }
}

/**
 * Operator-only diagnostics for production database connectivity.
 * Protected by ENGINE_TRIGGER_SECRET (constant-time). Never returns passwords or raw URLs.
 */
export async function GET(req: NextRequest) {
  const denied = verifyEngineTriggerSecret(req);
  if (denied) return denied;

  const databaseUrl = describeConnectionString(process.env.DATABASE_URL);
  const directUrl = describeConnectionString(process.env.DIRECT_URL);
  const supabaseRef = extractSupabaseRef(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL);

  const connection = await runConnectionTest();

  return NextResponse.json(
    {
      deployment: {
        vercelEnv: process.env.VERCEL_ENV ?? null,
        region: process.env.VERCEL_REGION ?? null,
        commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      },
      supabaseProjectRefFromUrl: supabaseRef,
      databaseUrl,
      directUrl,
      projectRefMatchesSupabaseUrl:
        databaseUrl.projectRef && supabaseRef ? databaseUrl.projectRef === supabaseRef : null,
      connection,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
