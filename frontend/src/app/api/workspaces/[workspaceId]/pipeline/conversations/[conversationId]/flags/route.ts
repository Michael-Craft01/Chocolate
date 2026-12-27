import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { recomputeConversationFlagStats } from '@/lib/server/pipelineAgentService';
import { validateManualFlagInput } from '@/lib/server/pipelineHelpers';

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

    const parsedBody = await readJsonObject(req, 16 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateManualFlagInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const conversation = await prisma.salesConversation.findFirst({
      where: { id: conversationId, workspaceId: authorized.id },
      select: { id: true, automationPaused: true },
    });
    if (!conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const flag = await prisma.$transaction(async (tx) => {
      const created = await tx.conversationFlag.create({
        data: {
          workspaceId: authorized.id,
          conversationId: conversation.id,
          code: validated.data.code,
          label: validated.data.label,
          severity: validated.data.severity,
          status: 'OPEN',
          source: 'MANUAL',
          confidence: 1,
          reason: validated.data.reason,
          evidenceQuote: validated.data.evidenceQuote,
          pausedAutomation: validated.data.pauseAutomation,
        },
      });

      await tx.salesConversation.update({
        where: { id: conversation.id },
        data: {
          status: 'NEEDS_ATTENTION',
          ...(validated.data.pauseAutomation
            ? {
                automationPaused: true,
                automationPausedReason: `Manual flag: ${validated.data.label}`.slice(0, 280),
              }
            : {}),
        },
      });

      await recomputeConversationFlagStats(tx, conversation.id);

      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'pipeline.flag_created_manual',
          targetType: 'ConversationFlag',
          targetId: created.id,
          metadata: {
            conversationId: conversation.id,
            code: created.code,
            severity: created.severity,
          },
        },
      });

      return created;
    });

    return NextResponse.json({ flag }, { status: 201 });
  } catch (err) {
    console.error('POST manual flag failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to raise flag' }, { status: 500 });
  }
}
