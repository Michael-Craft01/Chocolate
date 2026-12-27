import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { ensureWorkspaceQrCode } from '@/lib/server/ensureWorkspaceQr';
import { getFrontendBaseUrl, getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { EMPTY_MICROSITE_CONFIG } from '@/lib/server/microsite';
import { recommendGapRange } from '@/lib/server/pacingHelpers';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';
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
        qrCodes: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, code: true, label: true, perkTitle: true },
        },
        _count: {
          select: { campaigns: true, qrCodes: true, subscribers: true, vouchers: true },
        },
      },
    });

    const baseUrl = getFrontendBaseUrl(req);
    const now = new Date();

    const allAccountIds = workspaces.flatMap((ws) => ws.whatsappAccounts.map((acc) => acc.id));

    // Batch aggregate counts across all WhatsApp accounts instead of 2*M per-account queries.
    const queuedMap = new Map<string, number>();
    const sendingMap = new Map<string, number>();
    const sentTodayMap = new Map<string, number>();

    if (allAccountIds.length > 0) {
      // Group accounts by workspace local day start so sentToday is timezone-accurate with minimal queries.
      const accountsByDayStart = new Map<number, { dayStartUtc: Date; accountIds: string[] }>();
      for (const ws of workspaces) {
        if (ws.whatsappAccounts.length === 0) continue;
        const dayStartUtc = computeLocalDayStartUtc(ws.timezone || 'Africa/Harare', now);
        const key = dayStartUtc.getTime();
        const bucket = accountsByDayStart.get(key) ?? { dayStartUtc, accountIds: [] };
        for (const acc of ws.whatsappAccounts) {
          bucket.accountIds.push(acc.id);
        }
        accountsByDayStart.set(key, bucket);
      }

      const [queuedGroups, sendingGroups, ...sentTodayGroups] = await Promise.all([
        prisma.outboundMessage.groupBy({
          by: ['whatsappAccountId'],
          where: { whatsappAccountId: { in: allAccountIds }, status: 'QUEUED' },
          _count: { _all: true },
        }),
        prisma.outboundMessage.groupBy({
          by: ['whatsappAccountId'],
          where: { whatsappAccountId: { in: allAccountIds }, status: 'SENDING' },
          _count: { _all: true },
        }),
        ...Array.from(accountsByDayStart.values()).map((bucket) =>
          prisma.outboundMessage.groupBy({
            by: ['whatsappAccountId'],
            where: {
              whatsappAccountId: { in: bucket.accountIds },
              status: { in: ['SENT', 'DELIVERED', 'READ'] },
              sentAt: { gte: bucket.dayStartUtc },
            },
            _count: { _all: true },
          })
        ),
      ]);

      for (const g of queuedGroups) {
        if (g.whatsappAccountId) queuedMap.set(g.whatsappAccountId, g._count._all);
      }
      for (const g of sendingGroups) {
        if (g.whatsappAccountId) sendingMap.set(g.whatsappAccountId, g._count._all);
      }
      for (const groupList of sentTodayGroups) {
        for (const g of groupList) {
          if (g.whatsappAccountId) {
            sentTodayMap.set(g.whatsappAccountId, (sentTodayMap.get(g.whatsappAccountId) ?? 0) + g._count._all);
          }
        }
      }
    }

    const enriched = workspaces.map(({ qrCodes, ...ws }) => {
      const accounts = ws.whatsappAccounts.map((acc) => {
        const sentToday = (sentTodayMap.get(acc.id) ?? 0) + (sendingMap.get(acc.id) ?? 0);
        const queuedCount = queuedMap.get(acc.id) ?? 0;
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
      });

      // Pure read: never mutate QR rows inside GET.
      const firstQr = qrCodes[0] ?? null;
      return {
        ...ws,
        whatsappAccounts: accounts,
        primaryQr: firstQr
          ? {
              id: firstQr.id,
              code: firstQr.code,
              label: firstQr.label,
              perkTitle: firstQr.perkTitle,
              publicUrl: buildPublicOptInUrl(baseUrl, firstQr.code),
            }
          : null,
      };
    });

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
    const owner = body.ownerId
      ? await prisma.user.findUnique({ where: { id: body.ownerId }, select: { id: true } })
      : body.ownerEmail
        ? await prisma.user.findFirst({
            where: { email: { equals: body.ownerEmail, mode: 'insensitive' } },
            select: { id: true },
          })
        : null;

    if (!owner) {
      return NextResponse.json(
        {
          error: body.ownerEmail
            ? `No registered user found with email ${body.ownerEmail}. Provision the account in Supabase Auth and sign in once first.`
            : 'Owner user not found',
        },
        { status: 404 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const ws = await tx.clientWorkspace.create({
        data: {
          ownerId: owner.id,
          name: body.name,
          slug: body.slug,
          industry: body.industry,
          timezone: body.timezone,
          countryCode: body.countryCode,
          googleReviewUrl: body.googleReviewUrl,
          defaultPerkTitle: body.defaultPerkTitle,
          defaultPerkTerms: body.defaultPerkTerms,
          ...(body.address || body.tagline
            ? {
                micrositeConfig: {
                  ...EMPTY_MICROSITE_CONFIG,
                  address: body.address,
                  tagline: body.tagline,
                } as unknown as Prisma.InputJsonValue,
              }
            : {}),
          monthlyB2bTarget: body.monthlyB2bTarget,
          dailyLeadLimit: body.dailyLeadLimit,
          leadsPerCycle: body.leadsPerCycle,
          autoDiscoveryEnabled: body.autoDiscoveryEnabled,
        },
      });

      await ensureWorkspaceQrCode(tx, ws);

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
