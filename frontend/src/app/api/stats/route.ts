import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const isAdmin = auth.ctx.role === 'ADMIN';
    const userId = auth.ctx.id;
    const workspaceFilter = isAdmin ? {} : { ownerId: userId };
    const workspaceRelFilter = isAdmin ? {} : { workspace: { ownerId: userId } };
    const campaignFilter = isAdmin ? {} : { userId };

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      activeClients,
      optedInSubscribers,
      totalVouchers,
      redeemedVouchers,
      connectedWhatsAppNumbers,
      whatsappSentToday,
      activeCampaigns,
      totalLeads,
      leadsToday,
      latestCycle,
    ] = await Promise.all([
      prisma.clientWorkspace.count({ where: { ...workspaceFilter, isActive: true } }),
      prisma.subscriber.count({
        where: { ...workspaceRelFilter, consentStatus: 'OPTED_IN' },
      }),
      prisma.voucher.count({ where: workspaceRelFilter }),
      prisma.voucher.count({ where: { ...workspaceRelFilter, status: 'REDEEMED' } }),
      prisma.whatsAppAccount.count({
        where: { ...workspaceRelFilter, status: 'CONNECTED' },
      }),
      prisma.outboundMessage.count({
        where: {
          ...workspaceRelFilter,
          status: { in: ['SENT', 'DELIVERED', 'READ'] },
          sentAt: { gte: last24h },
        },
      }),
      prisma.campaign.count({ where: { ...campaignFilter, status: 'ACTIVE' } }),
      prisma.lead.count({ where: { campaign: campaignFilter } }),
      prisma.lead.count({
        where: { createdAt: { gte: startOfToday }, campaign: campaignFilter },
      }),
      prisma.cycleRun.findFirst({
        where: isAdmin ? {} : { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          leadsFound: true,
          maxLeads: true,
          createdAt: true,
          campaign: { select: { id: true, name: true, status: true } },
        },
      }),
    ]);

    return NextResponse.json(
      {
        viewerRole: auth.ctx.role,
        activeClients,
        optedInSubscribers,
        totalVouchers,
        redeemedVouchers,
        connectedWhatsAppNumbers,
        whatsappSentToday,
        activeCampaigns,
        totalLeads,
        leadsToday,
        latestCycle,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('API Error in /api/stats:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
