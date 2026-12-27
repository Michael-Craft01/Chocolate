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
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const stuckCycleCutoff = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const tokenExpiryWarningCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      queuedCount,
      sendingCount,
      pendingApprovalCount,
      sentLast24h,
      failedLast24h,
      restrictedAccounts,
      expiringTokens,
      staleCoexistence,
      runningCyclesCount,
      stuckCyclesCount,
      failedCyclesLast24h,
      activeSequencesCount,
      failedSequencesCount,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.outboundMessage.count({ where: { status: 'QUEUED' } }),
      prisma.outboundMessage.count({ where: { status: 'SENDING' } }),
      prisma.outboundMessage.count({ where: { status: 'PENDING_APPROVAL' } }),
      prisma.outboundMessage.count({ where: { status: { in: ['SENT', 'DELIVERED', 'READ'] }, sentAt: { gte: last24h } } }),
      prisma.outboundMessage.count({ where: { status: 'FAILED', updatedAt: { gte: last24h } } }),
      prisma.whatsAppAccount.findMany({
        where: { status: 'RESTRICTED' },
        select: { id: true, workspaceId: true, displayPhoneNumber: true, workspace: { select: { name: true } } },
      }),
      prisma.whatsAppAccount.findMany({
        where: {
          status: 'CONNECTED',
          tokenExpiresAt: { lte: tokenExpiryWarningCutoff },
        },
        select: {
          id: true,
          workspaceId: true,
          displayPhoneNumber: true,
          tokenExpiresAt: true,
          workspace: { select: { name: true } },
        },
      }),
      findStaleCoexistenceAccounts(),
      prisma.cycleRun.count({ where: { status: 'RUNNING' } }),
      prisma.cycleRun.count({ where: { status: 'RUNNING', startedAt: { lt: stuckCycleCutoff } } }),
      prisma.cycleRun.count({ where: { status: 'FAILED', completedAt: { gte: last24h } } }),
      prisma.outboundSequence.count({ where: { status: 'ACTIVE' } }),
      prisma.outboundSequence.count({ where: { status: 'FAILED' } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    ]);

    return NextResponse.json({
      queue: { queuedCount, sendingCount, pendingApprovalCount, sentLast24h, failedLast24h },
      cycles: {
        runningCount: runningCyclesCount,
        stuckRunningCount: stuckCyclesCount,
        failedLast24h: failedCyclesLast24h,
      },
      sequences: {
        activeCount: activeSequencesCount,
        failedCount: failedSequencesCount,
      },
      restrictedAccounts,
      expiringTokens,
      staleCoexistence,
      recentAuditLogs,
    });
  } catch (err) {
    console.error('Admin health endpoint failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
