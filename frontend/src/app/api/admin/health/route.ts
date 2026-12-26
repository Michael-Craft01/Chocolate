import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { findStaleCoexistenceAccounts } from '@/lib/server/spacedDispatchWorker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      queuedCount,
      sendingCount,
      sentLast24h,
      failedLast24h,
      restrictedAccounts,
      staleCoexistence,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.outboundMessage.count({ where: { status: 'QUEUED' } }),
      prisma.outboundMessage.count({ where: { status: 'SENDING' } }),
      prisma.outboundMessage.count({ where: { status: { in: ['SENT', 'DELIVERED', 'READ'] }, sentAt: { gte: last24h } } }),
      prisma.outboundMessage.count({ where: { status: 'FAILED', updatedAt: { gte: last24h } } }),
      prisma.whatsAppAccount.findMany({
        where: { status: 'RESTRICTED' },
        select: { id: true, workspaceId: true, displayPhoneNumber: true, workspace: { select: { name: true } } },
      }),
      findStaleCoexistenceAccounts(),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    ]);

    return NextResponse.json({
      queue: { queuedCount, sendingCount, sentLast24h, failedLast24h },
      restrictedAccounts,
      staleCoexistence,
      recentAuditLogs,
    });
  } catch (err) {
    console.error('Admin health endpoint failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
