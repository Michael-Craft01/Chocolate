import { NextRequest, NextResponse } from 'next/server';
import type { ConsentStatus, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { parsePageParam } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const sp = req.nextUrl.searchParams;
    const page = parsePageParam(sp.get('page'), 1, 10_000);
    const limit = parsePageParam(sp.get('limit'), 50, 100);
    const rawConsent = sp.get('consentStatus');
    const consentStatus: ConsentStatus | undefined =
      rawConsent === 'OPTED_IN' || rawConsent === 'OPTED_OUT' ? rawConsent : undefined;

    const bdayRaw = sp.get('birthdayMonth');
    const bdayParsed = bdayRaw ? Number.parseInt(bdayRaw, 10) : NaN;
    const birthdayMonth = Number.isInteger(bdayParsed) && bdayParsed >= 1 && bdayParsed <= 12 ? bdayParsed : undefined;

    const rawTag = sp.get('tag')?.trim();
    const tag = rawTag ? rawTag.slice(0, 40) : undefined;

    const where: Prisma.SubscriberWhereInput = {
      workspaceId,
      ...(consentStatus ? { consentStatus } : {}),
      ...(birthdayMonth ? { birthdayMonth } : {}),
      ...(tag ? { tags: { has: tag } } : {}),
    };

    const [subscribers, total] = await Promise.all([
      prisma.subscriber.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          qrCode: { select: { id: true, label: true, code: true } },
          _count: { select: { vouchers: true } },
        },
      }),
      prisma.subscriber.count({ where }),
    ]);

    return NextResponse.json({
      subscribers,
      pagination: { page, limit, totalPages: Math.ceil(total / limit), total },
    });
  } catch (err) {
    console.error('Failed to list subscribers:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
