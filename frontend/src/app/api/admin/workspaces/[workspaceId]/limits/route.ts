import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { validateUpdateWorkspaceLimits } from '@/lib/server/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateUpdateWorkspaceLimits(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const existing = await prisma.clientWorkspace.findUnique({ where: { id: workspaceId } });
    if (!existing) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const updated = await prisma.$transaction(async (tx) => {
      const ws = await tx.clientWorkspace.update({
        where: { id: workspaceId },
        data: parsed.data,
      });

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: 'workspace.limits_updated',
          targetType: 'ClientWorkspace',
          targetId: workspaceId,
          metadata: { updatedFields: Object.keys(parsed.data), values: parsed.data as Prisma.InputJsonObject },
        },
      });

      return ws;
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error('Admin update workspace limits failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
