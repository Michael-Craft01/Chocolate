import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { parsePositiveIntParam } from '@/lib/server/csvSecurity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const limit = parsePositiveIntParam(req.nextUrl.searchParams.get('limit'), {
      fallback: 20,
      min: 1,
      max: 100,
    });
    const cycles = await prisma.cycleRun.findMany({
      where: {
        ...(auth.ctx.role === 'ADMIN' ? {} : { userId: auth.ctx.id }),
        campaign: {
          name: { not: 'Main Engine' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        campaign: { select: { id: true, name: true, status: true } },
      },
    });

    return NextResponse.json(cycles, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    console.error('API Error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
