import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { recommendGapRange } from '@/lib/server/pacingHelpers';
import { validateCreateWorkspace } from '@/lib/server/validators';
import { computeLocalDayStartUtc, redactWhatsAppAccount } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const workspaces = await prisma.clientWorkspace.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { id: true, email: true, role: true } },
        whatsappAccounts: { orderBy: { createdAt: 'desc' } },
        _count: {
          select: { campaigns: true, qrCodes: true, subscribers: true, vouchers: true },
        },
      },
    });

    const now = new Date();
    const enriched = await Promise.all(
      workspaces.map(async (ws) => {
        const dayStartUtc = computeLocalDayStartUtc(ws.timezone || 'Africa/Harare', now);
        const accounts = await Promise.all(
          ws.whatsappAccounts.map(async (acc) => {
            const [sentToday, queuedCount] = await Promise.all([
              prisma.outboundMessage.count({
                where: {
                  whatsappAccountId: acc.id,
                  OR: [
                    { status: 'SENDING' },
                    { status: { in: ['SENT', 'DELIVERED', 'READ'] }, sentAt: { gte: dayStartUtc } },
                  ],
                },
              }),
              prisma.outboundMessage.count({
                where: { whatsappAccountId: acc.id, status: 'QUEUED' },
              }),
            ]);
            return {
              ...redactWhatsAppAccount(acc as unknown as Record<string, unknown>),
              sentToday,
              queuedCount,
              recommendedGap: recommendGapRange(
                acc.dailySendCap,
                acc.sendWindowStartHour,
                acc.sendWindowEndHour
              ),
            };
          })
        );

        return { ...ws, whatsappAccounts: accounts };
      })
    );

    return NextResponse.json(enriched);
  } catch (err) {
    console.error('Admin list workspaces failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }

  const parsed = validateCreateWorkspace(bodyRes.data);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const body = parsed.data;
    const owner = await prisma.user.findUnique({ where: { id: body.ownerId }, select: { id: true } });
    if (!owner) {
      return NextResponse.json({ error: 'Owner user not found' }, { status: 404 });
    }

    const created = await prisma.$transaction(async (tx) => {
      const ws = await tx.clientWorkspace.create({
        data: {
          ownerId: body.ownerId,
          name: body.name,
          slug: body.slug,
          industry: body.industry,
          timezone: body.timezone,
          countryCode: body.countryCode,
          googleReviewUrl: body.googleReviewUrl,
          defaultPerkTitle: body.defaultPerkTitle,
          defaultPerkTerms: body.defaultPerkTerms,
          monthlyB2bTarget: body.monthlyB2bTarget,
          dailyLeadLimit: body.dailyLeadLimit,
          leadsPerCycle: body.leadsPerCycle,
          autoDiscoveryEnabled: body.autoDiscoveryEnabled,
        },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: ws.id,
          actorUserId: auth.ctx.id,
          action: 'workspace.created',
          targetType: 'ClientWorkspace',
          targetId: ws.id,
          metadata: {
            slug: ws.slug,
            monthlyB2bTarget: ws.monthlyB2bTarget,
            dailyLeadLimit: ws.dailyLeadLimit,
          },
        },
      });

      return ws;
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err: unknown) {
    if (getPrismaErrorCode(err) === 'P2002') {
      return NextResponse.json({ error: 'A workspace with this slug already exists' }, { status: 409 });
    }
    console.error('Admin create workspace failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
