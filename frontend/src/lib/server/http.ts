import type { NextRequest } from 'next/server';

export function getClientIp(req: NextRequest): string {
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  return 'unknown';
}

export function getPrismaErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return '';
}

export function getFrontendBaseUrl(req?: NextRequest): string {
  const envUrl = process.env.FRONTEND_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/+$/, '')}`;
  }
  if (req) {
    const rawProto = req.headers.get('x-forwarded-proto');
    const proto = rawProto === 'http' ? 'http' : 'https';
    const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').trim();
    if (/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) {
      return `${proto}://${host}`;
    }
  }
  return 'https://app.creatvatestudio.co.zw';
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function parsePageParam(value: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(max, parsed);
}

/**
 * Reads and parses a JSON object body safely with a hard byte limit.
 */
export async function readJsonObject(
  req: NextRequest,
  maxBytes = 64 * 1024
): Promise<{ data: Record<string, unknown>; error: null } | { data: null; error: string }> {
  let text: string;
  try {
    const raw = await req.arrayBuffer();
    if (raw.byteLength > maxBytes) {
      return { data: null, error: 'Request payload is too large' };
    }
    text = new TextDecoder('utf-8', { fatal: false }).decode(raw);
  } catch {
    return { data: null, error: 'Unable to read request body' };
  }

  if (!text.trim()) {
    return { data: {}, error: null };
  }

  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { data: null, error: 'Expected a JSON object body' };
    }
    return { data: parsed as Record<string, unknown>, error: null };
  } catch {
    return { data: null, error: 'Malformed JSON body' };
  }
}
