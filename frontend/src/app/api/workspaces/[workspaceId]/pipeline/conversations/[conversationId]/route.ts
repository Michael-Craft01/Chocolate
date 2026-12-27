import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { countAutomatedOutboundMessagesForContact } from '@/lib/server/pipelineAgentService';
import {
  computeCareWindowState,
  validateConversationPatchInput,
} from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; conversationId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, conversationId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const conversation = await prisma.salesConversation.findFirst({
      where: { id: conversationId, workspaceId: authorized.id },
      include: {
        whatsappAccount: {
          select: {
            id: true,
            displayPhoneNumber: true,
            verifiedName: true,
            status: true,
          },
        },
        subscriber: {
          select: {
            id: true,
            firstName: true,
            fullName: true,
            consentStatus: true,
            tags: true,
            reviewRating: true,
          },
        },
        lead: {
          select: {
            id: true,
            status: true,
            industry: true,
            painPoint: true,
            business: {
              select: {
                id: true,
                name: true,
                category: true,
                address: true,
                website: true,
                phone: true,
              },
            },
          },
        },
        flags: {
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        },
        draftReplies: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const [inboundMessages, outboundMessages, automatedMessageCount] = await Promise.all([
      prisma.inboundMessage.findMany({
        where: {
          workspaceId: authorized.id,
          OR: [
            { conversationId: conversation.id },
            { fromPhoneE164: conversation.contactPhoneE164 },
          ],
        },
        orderBy: { receivedAt: 'asc' },
        take: 150,
        select: {
          id: true,
          messageType: true,
          bodyText: true,
          isOptOutKeyword: true,
          receivedAt: true,
        },
      }),
      prisma.outboundMessage.findMany({
        where: {
          workspaceId: authorized.id,
          OR: [
            { conversationId: conversation.id },
            { recipientPhoneE164: conversation.contactPhoneE164 },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 150,
        select: {
          id: true,
          messageKind: true,
          bodyText: true,
          status: true,
          lastError: true,
          sentAt: true,
          deliveredAt: true,
          readAt: true,
          createdAt: true,
        },
      }),
      countAutomatedOutboundMessagesForContact(authorized.id, conversation.contactPhoneE164),
    ]);

    const timeline = [
      ...inboundMessages.map((m) => ({
        id: `in:${m.id}`,
        direction: 'INBOUND' as const,
        bodyText: m.bodyText || `[${m.messageType} message]`,
        messageType: m.messageType,
        isOptOutKeyword: m.isOptOutKeyword,
        status: 'RECEIVED',
        timestamp: m.receivedAt.toISOString(),
        error: null,
      })),
      ...outboundMessages.map((m) => ({
        id: `out:${m.id}`,
        direction: 'OUTBOUND' as const,
        bodyText: m.bodyText,
        messageType: m.messageKind,
        isOptOutKeyword: false,
        status: m.status,
        timestamp: (m.sentAt ?? m.createdAt).toISOString(),
        error: m.lastError,
      })),
    ].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return NextResponse.json({
      conversation: {
        id: conversation.id,
        workspaceId: conversation.workspaceId,
        audienceTrack: conversation.audienceTrack,
        campaignId: conversation.campaignId,
        contactPhoneE164: conversation.contactPhoneE164,
        contactName: conversation.contactName,
        contactType: conversation.contactType,
        stage: conversation.stage,
        status: conversation.status,
        automationPaused: conversation.automationPaused,
        automationPausedReason: conversation.automationPausedReason,
        autoReplyCount: conversation.autoReplyCount,
        automatedMessageCount: Math.max(conversation.autoReplyCount, automatedMessageCount),
        unreadCount: conversation.unreadCount,
        openFlagCount: conversation.openFlagCount,
        highestFlagSeverity: conversation.highestFlagSeverity,
        lastInboundAt: conversation.lastInboundAt,
        lastOutboundAt: conversation.lastOutboundAt,
        notes: conversation.notes,
        whatsappAccount: conversation.whatsappAccount,
        subscriber: conversation.subscriber,
        lead: conversation.lead,
        careWindow: computeCareWindowState(conversation.lastInboundAt),
      },
      flags: conversation.flags,
      draftReplies: conversation.draftReplies,
      timeline,
    });
  } catch (err) {
    console.error('GET conversation detail failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load conversation' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; conversationId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, conversationId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const parsedBody = await readJsonObject(req, 16 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateConversationPatchInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const existing = await prisma.salesConversation.findFirst({
      where: { id: conversationId, workspaceId: authorized.id },
      select: { id: true, stage: true, status: true, automationPaused: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (validated.data.audienceTrack !== undefined) {
      data.audienceTrack = validated.data.audienceTrack;
      data.contactType = validated.data.audienceTrack === 'B2B_BUSINESS' ? 'B2B_LEAD' : 'VIP_DINER';
    }
    if (validated.data.stage !== undefined) data.stage = validated.data.stage;
    if (validated.data.status !== undefined) data.status = validated.data.status;
    if (validated.data.automationPaused !== undefined) {
      data.automationPaused = validated.data.automationPaused;
      if (!validated.data.automationPaused && validated.data.automationPausedReason === undefined) {
        data.automationPausedReason = null;
      }
    }
    if (validated.data.automationPausedReason !== undefined) {
      data.automationPausedReason = validated.data.automationPausedReason;
    }
    if (validated.data.contactName !== undefined) data.contactName = validated.data.contactName;
    if (validated.data.notes !== undefined) data.notes = validated.data.notes;
    if (validated.data.markRead) data.unreadCount = 0;

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.salesConversation.update({
        where: { id: existing.id },
        data,
      });
      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'pipeline.conversation_updated',
          targetType: 'SalesConversation',
          targetId: existing.id,
          metadata: {
            fields: Object.keys(data),
            previousStage: existing.stage,
            nextStage: row.stage,
          },
        },
      });
      return row;
    });

    return NextResponse.json({ conversation: updated });
  } catch (err) {
    console.error('PATCH conversation failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update conversation' }, { status: 500 });
  }
}
