import { NextRequest, NextResponse } from 'next/server';
import type { ConversationStatus, PipelineAudienceTrack, PipelineStage, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { parsePageParam } from '@/lib/server/http';
import {
  computeCareWindowState,
  CONVERSATION_STATUSES,
  normalizeAudienceTrackValue,
  normalizeStageValue,
} from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUS_SET = new Set<string>(CONVERSATION_STATUSES);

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

    const sp = req.nextUrl.searchParams;
    const page = parsePageParam(sp.get('page'), 1, 200);
    const limit = parsePageParam(sp.get('limit'), 30, 100);
    const stageParam = sp.get('stage');
    const statusParam = sp.get('status');
    const trackParam = sp.get('audienceTrack');
    const flaggedOnly = sp.get('flaggedOnly') === 'true';
    const search = (sp.get('search') ?? '').trim().slice(0, 100);

    const where: Prisma.SalesConversationWhereInput = {
      workspaceId: authorized.id,
    };

    if (trackParam && trackParam !== 'ALL') {
      const normalizedTrack = normalizeAudienceTrackValue(trackParam);
      if (!normalizedTrack) {
        return NextResponse.json({ error: 'Invalid audienceTrack filter' }, { status: 400 });
      }
      where.audienceTrack = normalizedTrack as PipelineAudienceTrack;
    }

    if (stageParam && stageParam !== 'ALL') {
      const normalized = normalizeStageValue(stageParam);
      if (!normalized) {
        return NextResponse.json({ error: 'Invalid stage filter' }, { status: 400 });
      }
      where.stage = normalized as PipelineStage;
    }

    if (statusParam && statusParam !== 'ALL') {
      const upper = statusParam.trim().toUpperCase();
      if (!VALID_STATUS_SET.has(upper)) {
        return NextResponse.json({ error: 'Invalid status filter' }, { status: 400 });
      }
      where.status = upper as ConversationStatus;
    }

    if (flaggedOnly) {
      where.openFlagCount = { gt: 0 };
    }

    if (search) {
      where.OR = [
        { contactName: { contains: search, mode: 'insensitive' } },
        { contactPhoneE164: { contains: search } },
        { lastMessagePreview: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [
      conversations,
      total,
      openThreads,
      openFlags,
      pendingDrafts,
      bookingOrWonCount,
    ] = await Promise.all([
      prisma.salesConversation.findMany({
        where,
        orderBy: [{ openFlagCount: 'desc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          flags: {
            where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
            orderBy: { createdAt: 'desc' },
            take: 3,
            select: {
              id: true,
              code: true,
              label: true,
              severity: true,
              status: true,
            },
          },
          draftReplies: {
            where: { status: 'PENDING_APPROVAL' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              suggestedStage: true,
              bodyText: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.salesConversation.count({ where }),
      prisma.salesConversation.count({
        where: {
          workspaceId: authorized.id,
          status: { in: ['OPEN', 'NEEDS_ATTENTION', 'WAITING_CLIENT'] },
        },
      }),
      prisma.conversationFlag.count({
        where: {
          workspaceId: authorized.id,
          status: { in: ['OPEN', 'ACKNOWLEDGED'] },
        },
      }),
      prisma.conversationDraftReply.count({
        where: { workspaceId: authorized.id, status: 'PENDING_APPROVAL' },
      }),
      prisma.salesConversation.count({
        where: {
          workspaceId: authorized.id,
          stage: { in: ['BOOKING_INTENT', 'WON'] },
        },
      }),
    ]);

    const now = new Date();
    const enriched = conversations.map((c) => ({
      id: c.id,
      workspaceId: c.workspaceId,
      audienceTrack: c.audienceTrack,
      campaignId: c.campaignId,
      contactPhoneE164: c.contactPhoneE164,
      contactName: c.contactName,
      contactType: c.contactType,
      stage: c.stage,
      status: c.status,
      automationPaused: c.automationPaused,
      automationPausedReason: c.automationPausedReason,
      autoReplyCount: c.autoReplyCount,
      unreadCount: c.unreadCount,
      openFlagCount: c.openFlagCount,
      highestFlagSeverity: c.highestFlagSeverity,
      lastMessagePreview: c.lastMessagePreview,
      lastInboundAt: c.lastInboundAt,
      lastOutboundAt: c.lastOutboundAt,
      updatedAt: c.updatedAt,
      careWindow: computeCareWindowState(c.lastInboundAt, now),
      activeFlags: c.flags,
      pendingDraft: c.draftReplies[0] ?? null,
    }));

    return NextResponse.json({
      conversations: enriched,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      kpis: {
        openThreads,
        openFlags,
        pendingDrafts,
        bookingOrWonCount,
      },
    });
  } catch (err) {
    console.error('GET pipeline conversations failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load conversations' }, { status: 500 });
  }
}
