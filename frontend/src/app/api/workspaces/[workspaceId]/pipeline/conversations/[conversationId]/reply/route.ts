import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { sendConversationReply } from '@/lib/server/pipelineAgentService';
import { validateReplyInput } from '@/lib/server/pipelineHelpers';
import { WhatsAppSendError } from '@/lib/server/whatsappCloudService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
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

    const parsedBody = await readJsonObject(req, 32 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateReplyInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    if (validated.data.action === 'DISMISS_DRAFT') {
      const updated = await prisma.conversationDraftReply.updateMany({
        where: {
          id: validated.data.draftId,
          conversationId,
          workspaceId: authorized.id,
          status: 'PENDING_APPROVAL',
        },
        data: {
          status: 'DISMISSED',
          approvedByUserId: auth.ctx.id,
          approvedAt: new Date(),
        },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Pending draft not found' }, { status: 404 });
      }
      await prisma.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'pipeline.draft_dismissed',
          targetType: 'ConversationDraftReply',
          targetId: validated.data.draftId,
          metadata: { conversationId },
        },
      });
      return NextResponse.json({ dismissed: true });
    }

    const result = await sendConversationReply({
      workspaceId: authorized.id,
      conversationId,
      actorUserId: auth.ctx.id,
      bodyText: validated.data.bodyText,
      draftId: validated.data.draftId,
      nextStage: validated.data.nextStage,
      templateId: validated.data.templateId,
      templateBodyVariables: validated.data.templateBodyVariables,
    });

    return NextResponse.json({
      sent: true,
      outboundId: result.outbound.id,
      conversation: result.conversation,
    });
  } catch (err) {
    if (err instanceof WhatsAppSendError) {
      return NextResponse.json(
        {
          error: err.message,
          suppressed: err.suppressed,
          windowExpired: err.metaErrorCode === 131047,
          metaErrorCode: err.metaErrorCode ?? null,
        },
        { status: err.suppressed ? 409 : err.httpStatus ?? 422 }
      );
    }
    const msg = err instanceof Error ? err.message : 'Failed to send reply';
    const isNotFound = msg.toLowerCase().includes('not found');
    const isMissingAccount = msg.toLowerCase().includes('no connected whatsapp');
    return NextResponse.json(
      { error: msg },
      { status: isNotFound ? 404 : isMissingAccount ? 422 : 500 }
    );
  }
}
