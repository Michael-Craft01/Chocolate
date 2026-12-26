import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { normalizeVoucherCodeInput } from '@/lib/server/qrHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; code: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, code: rawCode } = await params;
  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const code = normalizeVoucherCodeInput(rawCode);
    if (!code) return NextResponse.json({ error: 'Invalid voucher code format' }, { status: 400 });

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.voucher.updateMany({
        where: {
          workspaceId,
          code,
          status: 'ISSUED',
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: {
          status: 'REDEEMED',
          redeemedAt: now,
          redeemedByUserId: auth.ctx.id,
        },
      });

      if (updated.count === 1) {
        const voucher = await tx.voucher.findUnique({
          where: { code },
          include: { subscriber: { select: { firstName: true } } },
        });
        await tx.auditLog.create({
          data: {
            workspaceId,
            actorUserId: auth.ctx.id,
            action: 'voucher.redeemed',
            targetType: 'Voucher',
            targetId: voucher?.id ?? code,
            metadata: { code },
          },
        });
        return { redeemed: true as const, voucher };
      }

      const existing = await tx.voucher.findFirst({
        where: { workspaceId, code },
        select: { status: true, expiresAt: true, redeemedAt: true },
      });
      return { redeemed: false as const, existing };
    });

    if (result.redeemed) {
      return NextResponse.json({ success: true, voucher: result.voucher });
    }
    if (!result.existing) {
      return NextResponse.json({ error: 'Voucher not found' }, { status: 404 });
    }
    if (result.existing.status === 'REDEEMED') {
      return NextResponse.json(
        { error: 'Voucher has already been redeemed', redeemedAt: result.existing.redeemedAt },
        { status: 409 }
      );
    }
    if (result.existing.expiresAt && result.existing.expiresAt.getTime() <= now.getTime()) {
      return NextResponse.json({ error: 'Voucher has expired' }, { status: 410 });
    }
    return NextResponse.json(
      { error: `Voucher cannot be redeemed (status: ${result.existing.status})` },
      { status: 409 }
    );
  } catch (err) {
    console.error('Failed to redeem voucher:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
