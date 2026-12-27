import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Returns authorized workspaces with live sales pipeline & flag counts.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const workspaces = await prisma.clientWorkspace.findMany({
      where: auth.ctx.role === 'ADMIN' ? {} : { ownerId: auth.ctx.id },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        industry: true,
        isActive: true,
        timezone: true,
        countryCode: true,
      },
    });

    const summaries = await Promise.all(
      workspaces.map(async (ws) => {
        const [
          openConversationCount,
          openFlagCount,
          criticalFlagCount,
          pendingDraftCount,
          activeSequenceCount,
          repliedHandedOffCount,
          unreadAggregate,
        ] = await Promise.all([
          prisma.salesConversation.count({
            where: { workspaceId: ws.id, status: { in: ['OPEN', 'NEEDS_ATTENTION', 'WAITING_CLIENT'] } },
          }),
          prisma.conversationFlag.count({
            where: { workspaceId: ws.id, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
          }),
          prisma.conversationFlag.count({
            where: {
              workspaceId: ws.id,
              status: { in: ['OPEN', 'ACKNOWLEDGED'] },
              severity: { in: ['HIGH', 'CRITICAL'] },
            },
          }),
          prisma.conversationDraftReply.count({
            where: { workspaceId: ws.id, status: 'PENDING_APPROVAL' },
          }),
          prisma.outboundSequence.count({
            where: { workspaceId: ws.id, status: 'ACTIVE' },
          }),
          prisma.outboundSequence.count({
            where: { workspaceId: ws.id, status: 'REPLIED_HANDED_OFF' },
          }),
          prisma.salesConversation.aggregate({
            where: { workspaceId: ws.id },
            _sum: { unreadCount: true },
          }),
        ]);

        return {
          ...ws,
          openConversationCount,
          openFlagCount,
          criticalFlagCount,
          pendingDraftCount,
          activeSequenceCount,
          repliedHandedOffCount,
          unreadCount: unreadAggregate._sum.unreadCount ?? 0,
        };
      })
    );

    return NextResponse.json({
      viewerRole: auth.ctx.role,
      workspaces: summaries,
    });
  } catch (err) {
    console.error('GET /api/pipeline/summary failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load pipeline summary' }, { status: 500 });
  }
}
