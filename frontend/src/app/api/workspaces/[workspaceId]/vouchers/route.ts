import { NextRequest, NextResponse } from 'next/server';
import type { Prisma, VoucherStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { parsePageParam } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set<VoucherStatus>(['ISSUED', 'REDEEMED', 'EXPIRED', 'VOID']);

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
    const rawStatus = sp.get('status') as VoucherStatus | null;
    const status = rawStatus && VALID_STATUSES.has(rawStatus) ? rawStatus : undefined;

    const where: Prisma.VoucherWhereInput = {
      workspaceId,
      ...(status ? { status } : {}),
    };

    const [vouchers, total, issuedCount, redeemedCount] = await Promise.all([
      prisma.voucher.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          subscriber: { select: { id: true, firstName: true, phoneE164: true } },
          qrCode: { select: { id: true, label: true, code: true } },
        },
      }),
      prisma.voucher.count({ where }),
      prisma.voucher.count({ where: { workspaceId, status: 'ISSUED' } }),
      prisma.voucher.count({ where: { workspaceId, status: 'REDEEMED' } }),
    ]);

    return NextResponse.json({
      vouchers,
      stats: { issuedCount, redeemedCount },
      pagination: { page, limit, totalPages: Math.ceil(total / limit), total },
    });
  } catch (err) {
    console.error('Failed to list vouchers:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
