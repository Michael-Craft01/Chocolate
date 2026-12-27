import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { validateSequenceActionInput } from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; sequenceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, sequenceId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const parsedBody = await readJsonObject(req, 8 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateSequenceActionInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const existing = await prisma.outboundSequence.findFirst({
      where: { id: sequenceId, workspaceId: authorized.id },
      select: { id: true, status: true, touchesSent: true, maxTouches: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Sequence not found' }, { status: 404 });
    }

    const action = validated.data.action;
    if (
      action === 'RESUME' &&
      existing.status !== 'PAUSED'
    ) {
      return NextResponse.json(
        { error: `Only PAUSED sequences can be resumed (current status: ${existing.status})` },
        { status: 409 }
      );
    }

    if (
      action === 'PAUSE' &&
      existing.status !== 'ACTIVE'
    ) {
      return NextResponse.json(
        { error: `Only ACTIVE sequences can be paused (current status: ${existing.status})` },
        { status: 409 }
      );
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      if (action === 'STOP') {
        await tx.outboundMessage.updateMany({
          where: {
            sequenceId: existing.id,
            workspaceId: authorized.id,
            status: { in: ['PENDING_APPROVAL', 'APPROVED', 'QUEUED'] },
          },
          data: { status: 'CANCELED', lastError: 'Manually stopped in Pipeline' },
        });
      }

      const row = await tx.outboundSequence.update({
        where: { id: existing.id },
        data:
          action === 'PAUSE'
            ? { status: 'PAUSED', stopReason: 'Paused manually' }
            : action === 'RESUME'
              ? { status: 'ACTIVE', stopReason: null }
              : {
                  status: 'STOPPED_MANUAL',
                  nextTouchDueAt: null,
                  stoppedAt: now,
                  stopReason: 'Stopped manually by operator',
                },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: `pipeline.sequence_${action.toLowerCase()}`,
          targetType: 'OutboundSequence',
          targetId: existing.id,
          metadata: { previousStatus: existing.status, nextStatus: row.status },
        },
      });

      return row;
    });

    return NextResponse.json({ sequence: updated });
  } catch (err) {
    console.error('PATCH sequence failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update sequence' }, { status: 500 });
  }
}
