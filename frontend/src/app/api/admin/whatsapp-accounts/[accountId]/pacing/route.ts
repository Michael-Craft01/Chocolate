import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { recommendGapRange } from '@/lib/server/pacingHelpers';
import { validateUpdatePacing } from '@/lib/server/validators';
import { redactWhatsAppAccount } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ accountId: string }> }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { accountId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateUpdatePacing(bodyRes.data, false);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const existing = await prisma.whatsAppAccount.findUnique({ where: { id: accountId } });
    if (!existing) return NextResponse.json({ error: 'WhatsApp account not found' }, { status: 404 });

    const body = parsed.data;
    const nextStart = (body.sendWindowStartHour as number | undefined) ?? existing.sendWindowStartHour;
    const nextEnd = (body.sendWindowEndHour as number | undefined) ?? existing.sendWindowEndHour;
    if (nextEnd <= nextStart) {
      return NextResponse.json({ error: 'sendWindowEndHour must be greater than sendWindowStartHour' }, { status: 400 });
    }
    const nextMin = (body.minGapMinutes as number | undefined) ?? existing.minGapMinutes;
    const nextMax = (body.maxGapMinutes as number | undefined) ?? existing.maxGapMinutes;
    if (nextMax < nextMin) {
      return NextResponse.json({ error: 'maxGapMinutes must be greater than or equal to minGapMinutes' }, { status: 400 });
    }
    const nextCap = (body.dailySendCap as number | undefined) ?? existing.dailySendCap;

    const updated = await prisma.$transaction(async (tx) => {
      const account = await tx.whatsAppAccount.update({
        where: { id: accountId },
        data: body,
      });

      await tx.auditLog.create({
        data: {
          workspaceId: existing.workspaceId,
          actorUserId: auth.ctx.id,
          action: 'whatsapp.pacing_updated',
          targetType: 'WhatsAppAccount',
          targetId: accountId,
          metadata: { updatedFields: Object.keys(body), values: body as Prisma.InputJsonObject },
        },
      });

      return account;
    });

    return NextResponse.json({
      ...redactWhatsAppAccount(updated as unknown as Record<string, unknown>),
      recommendedGap: recommendGapRange(nextCap, nextStart, nextEnd),
    });
  } catch (err) {
    console.error('Admin update pacing failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
