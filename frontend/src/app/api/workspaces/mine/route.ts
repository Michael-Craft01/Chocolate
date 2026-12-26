import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl } from '@/lib/server/http';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';
import { normalizeStoredMicrosite } from '@/lib/server/microsite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Returns client workspaces accessible to the authenticated user.
 * - ADMIN: all workspaces (active and paused)
 * - CLIENT: strictly their owned active workspaces
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const workspaces = await prisma.clientWorkspace.findMany({
      where:
        auth.ctx.role === 'ADMIN'
          ? {}
          : { ownerId: auth.ctx.id, isActive: true },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        industry: true,
        timezone: true,
        countryCode: true,
        isActive: true,
        monthlyB2bTarget: true,
        dailyLeadLimit: true,
        leadsPerCycle: true,
        autoDiscoveryEnabled: true,
        micrositeConfig: true,
        owner: { select: { id: true, email: true } },
        qrCodes: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, code: true, label: true, perkTitle: true },
        },
        whatsappAccounts: {
          where: { status: 'CONNECTED' },
          select: { id: true },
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

    const optedInCounts = await Promise.all(
      workspaces.map((ws) =>
        prisma.subscriber.count({
          where: { workspaceId: ws.id, consentStatus: 'OPTED_IN' },
        })
      )
    );

    const baseUrl = getFrontendBaseUrl(req);
    return NextResponse.json(
      workspaces.map((ws, idx) => {
        const firstQr = ws.qrCodes[0] ?? null;
        const logoUrl = normalizeStoredMicrosite(ws.micrositeConfig).logoUrl;
        return {
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          industry: ws.industry,
          timezone: ws.timezone,
          countryCode: ws.countryCode,
          isActive: ws.isActive,
          logoUrl,
          monthlyB2bTarget: ws.monthlyB2bTarget,
          dailyLeadLimit: ws.dailyLeadLimit,
          leadsPerCycle: ws.leadsPerCycle,
          autoDiscoveryEnabled: ws.autoDiscoveryEnabled,
          owner: ws.owner,
          primaryQr: firstQr
            ? { ...firstQr, publicUrl: buildPublicOptInUrl(baseUrl, firstQr.code) }
            : null,
          connectedWhatsAppCount: ws.whatsappAccounts.length,
          optedInSubscriberCount: optedInCounts[idx] ?? 0,
          _count: ws._count,
          viewerRole: auth.ctx.role,
        };
      }),
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Failed to load accessible workspaces:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
