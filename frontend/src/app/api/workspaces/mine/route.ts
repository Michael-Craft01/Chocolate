import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Returns client workspaces accessible to the authenticated user (owned workspaces
 * for CLIENT, all active workspaces for ADMIN) along with opted-in VIP Club counts.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const workspaces = await prisma.clientWorkspace.findMany({
      where:
        auth.ctx.role === 'ADMIN'
          ? { isActive: true }
          : { ownerId: auth.ctx.id, isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        _count: {
          select: {
            subscribers: {
              where: { consentStatus: 'OPTED_IN' },
            },
          },
        },
      },
    });

    return NextResponse.json(
      workspaces.map((ws) => ({
        id: ws.id,
        name: ws.name,
        slug: ws.slug,
        optedInSubscriberCount: ws._count.subscribers,
      })),
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Failed to load accessible workspaces:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
