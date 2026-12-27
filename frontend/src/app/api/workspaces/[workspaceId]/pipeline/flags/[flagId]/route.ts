import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { recomputeConversationFlagStats } from '@/lib/server/pipelineAgentService';
import { validateFlagPatchInput } from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; flagId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, flagId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const parsedBody = await readJsonObject(req, 16 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateFlagPatchInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const existing = await prisma.conversationFlag.findFirst({
      where: { id: flagId, workspaceId: authorized.id },
      select: { id: true, conversationId: true, status: true, code: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Flag not found' }, { status: 404 });
    }

    const isClosing = validated.data.status === 'RESOLVED' || validated.data.status === 'DISMISSED';

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.conversationFlag.update({
        where: { id: existing.id },
        data: {
          status: validated.data.status,
          resolutionNote: validated.data.resolutionNote,
          ...(isClosing
            ? {
                resolvedByUserId: auth.ctx.id,
                resolvedAt: new Date(),
              }
            : {
                resolvedByUserId: null,
                resolvedAt: null,
              }),
        },
      });

      const stats = await recomputeConversationFlagStats(tx, existing.conversationId);

      if (validated.data.resumeAutomation && !stats.hasActivePauseFlag) {
        await tx.salesConversation.update({
          where: { id: existing.conversationId },
          data: {
            automationPaused: false,
            automationPausedReason: null,
            ...(stats.openFlagCount === 0 ? { status: 'OPEN' } : {}),
          },
        });
      } else if (stats.openFlagCount === 0 && isClosing) {
        await tx.salesConversation.updateMany({
          where: { id: existing.conversationId, status: 'NEEDS_ATTENTION' },
          data: { status: 'OPEN' },
        });
      }

      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'pipeline.flag_updated',
          targetType: 'ConversationFlag',
          targetId: existing.id,
          metadata: {
            conversationId: existing.conversationId,
            code: existing.code,
            previousStatus: existing.status,
            nextStatus: updated.status,
          },
        },
      });

      return { flag: updated, stats };
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error('PATCH flag failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update flag' }, { status: 500 });
  }
}
