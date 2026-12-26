import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import type { UserRole } from '@prisma/client';
import prisma from '@/lib/prisma';
import { extractBearerToken, timingSafeEqualString } from './crypto';

export interface AuthenticatedContext {
  id: string;
  email: string | null;
  role: UserRole;
}

/**
 * Resolves the authenticated Supabase user from cookies or Authorization: Bearer header.
 * Never accepts JWTs via URL query parameters (prevents token leakage in logs/referrers).
 */
export async function getAuthenticatedContext(req: NextRequest): Promise<AuthenticatedContext | null> {
  let supabaseUserId: string | null = null;
  let supabaseEmail: string | null = null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Ignored in read-only Server Component contexts.
        }
      },
    },
  });

  // Prefer explicit Authorization header when provided (API clients), otherwise cookie session.
  const bearerToken = extractBearerToken(req.headers.get('authorization'));
  if (bearerToken) {
    const { data, error } = await supabase.auth.getUser(bearerToken);
    if (!error && data.user) {
      supabaseUserId = data.user.id;
      supabaseEmail = data.user.email ?? null;
    }
  } else {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      supabaseUserId = data.user.id;
      supabaseEmail = data.user.email ?? null;
    }
  }

  if (!supabaseUserId) {
    return null;
  }

  // Authoritative role always comes from PostgreSQL, never client claims or user_metadata.
  const dbUser = await prisma.user.findUnique({
    where: { id: supabaseUserId },
    select: { id: true, email: true, role: true },
  });

  if (!dbUser) {
    // Allow first-time authenticated users to exist as CLIENT until promoted to ADMIN in DB.
    const created = await prisma.user.upsert({
      where: { id: supabaseUserId },
      update: { email: supabaseEmail ?? undefined },
      create: {
        id: supabaseUserId,
        email: supabaseEmail,
        role: 'CLIENT',
      },
      select: { id: true, email: true, role: true },
    });
    return created;
  }

  return dbUser;
}

export async function requireAuth(
  req: NextRequest
): Promise<{ ctx: AuthenticatedContext; error?: never } | { ctx?: never; error: NextResponse }> {
  const ctx = await getAuthenticatedContext(req);
  if (!ctx) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { ctx };
}

export async function requireAdmin(
  req: NextRequest
): Promise<{ ctx: AuthenticatedContext; error?: never } | { ctx?: never; error: NextResponse }> {
  const auth = await requireAuth(req);
  if (auth.error) return auth;
  if (auth.ctx.role !== 'ADMIN') {
    return { error: NextResponse.json({ error: 'Forbidden: admin access required' }, { status: 403 }) };
  }
  return auth;
}

export async function loadAuthorizedWorkspace(workspaceId: string, ctx: AuthenticatedContext) {
  return prisma.clientWorkspace.findFirst({
    where: ctx.role === 'ADMIN' ? { id: workspaceId } : { id: workspaceId, ownerId: ctx.id },
    select: {
      id: true,
      ownerId: true,
      name: true,
      slug: true,
      countryCode: true,
      timezone: true,
      googleReviewUrl: true,
      defaultPerkTitle: true,
      defaultPerkTerms: true,
      isActive: true,
    },
  });
}

/**
 * Verifies internal cron/automation requests (e.g. GitHub Actions dispatch ping)
 * using constant-time comparison against ENGINE_TRIGGER_SECRET. Fails closed if unset.
 */
export function verifyEngineTriggerSecret(req: NextRequest): NextResponse | null {
  const expected = process.env.ENGINE_TRIGGER_SECRET?.trim() || '';
  if (!expected) {
    return NextResponse.json(
      { error: 'ENGINE_TRIGGER_SECRET is not configured' },
      { status: 503 }
    );
  }

  const headerKey = req.headers.get('x-engine-key');
  const bearerKey = extractBearerToken(req.headers.get('authorization'));
  const candidate = headerKey || bearerKey || '';

  if (!timingSafeEqualString(candidate, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return null;
}
