import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl } from '@/lib/server/http';
import { normalizeStoredMicrosite } from '@/lib/server/microsite';
import { recommendGapRange } from '@/lib/server/pacingHelpers';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';
import { computeLocalDayStartUtc, redactWhatsAppAccount } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Loads a single client workspace for the dedicated Client Hub (/clients/[workspaceId]).
 * Enforces strict RBAC: ADMIN can access any workspace; CLIENT only their own.
 * Never returns encrypted or decrypted WhatsApp access tokens.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const ws = await prisma.clientWorkspace.findUnique({
      where: { id: authorized.id },
      include: {
        owner: { select: { id: true, email: true, role: true } },
        whatsappAccounts: { orderBy: { createdAt: 'desc' } },
        qrCodes: {
          orderBy: { createdAt: 'desc' },
          include: { _count: { select: { subscribers: true, vouchers: true } } },
        },
        _count: {
          select: {
            campaigns: true,
            qrCodes: true,
            subscribers: true,
            vouchers: true,
          },
        },
      },
    });

    if (!ws) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const now = new Date();
    const dayStartUtc = computeLocalDayStartUtc(ws.timezone || 'Africa/Harare', now);
    const [optedInSubscriberCount, redeemedVoucherCount, accounts] = await Promise.all([
      prisma.subscriber.count({
        where: { workspaceId: ws.id, consentStatus: 'OPTED_IN' },
      }),
      prisma.voucher.count({
        where: { workspaceId: ws.id, status: 'REDEEMED' },
      }),
      Promise.all(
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
      ),
    ]);

    const baseUrl = getFrontendBaseUrl(req);
    const qrCodes = ws.qrCodes.map((qr) => ({
      ...qr,
      publicUrl: buildPublicOptInUrl(baseUrl, qr.code),
    }));
    const primaryQr = qrCodes.find((qr) => qr.isActive) ?? qrCodes[0] ?? null;

    const microsite = normalizeStoredMicrosite(ws.micrositeConfig);
    const menuItemCount = microsite.menuSections.reduce((sum, s) => sum + s.items.length, 0);
    const menuPhotoCount = microsite.menuSections.reduce(
      (sum, s) => sum + s.items.filter((i) => Boolean(i.imageUrl)).length,
      0
    );

    return NextResponse.json(
      {
        id: ws.id,
        name: ws.name,
        slug: ws.slug,
        industry: ws.industry,
        timezone: ws.timezone,
        countryCode: ws.countryCode,
        googleReviewUrl: ws.googleReviewUrl,
        defaultPerkTitle: ws.defaultPerkTitle,
        defaultPerkTerms: ws.defaultPerkTerms,
        isActive: ws.isActive,
        monthlyB2bTarget: ws.monthlyB2bTarget,
        dailyLeadLimit: ws.dailyLeadLimit,
        leadsPerCycle: ws.leadsPerCycle,
        autoDiscoveryEnabled: ws.autoDiscoveryEnabled,
        owner: ws.owner,
        whatsappAccounts: accounts,
        qrCodes,
        primaryQr,
        micrositeSummary: {
          themePreset: microsite.themePreset,
          logoUrl: microsite.logoUrl,
          tagline: microsite.tagline,
          heroImageCount: microsite.heroImages.length,
          menuSectionCount: microsite.menuSections.length,
          menuItemCount,
          menuPhotoCount,
          eventCount: microsite.events.length,
          hasHours: Boolean(microsite.openingHours),
          hasAddress: Boolean(microsite.address),
          hasPhone: Boolean(microsite.socials.phone),
        },
        optedInSubscriberCount,
        redeemedVoucherCount,
        _count: ws._count,
        viewerRole: auth.ctx.role,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Failed to load workspace detail:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
