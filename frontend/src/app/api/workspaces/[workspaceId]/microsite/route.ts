import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import {
  normalizeStoredMicrosite,
  validateAndSanitizeMicrosite,
} from '@/lib/server/microsite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

    const ws = await prisma.clientWorkspace.findUnique({
      where: { id: authorized.id },
      select: {
        id: true,
        name: true,
        slug: true,
        googleReviewUrl: true,
        micrositeConfig: true,
      },
    });
    if (!ws) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    return NextResponse.json(
      {
        workspaceId: ws.id,
        name: ws.name,
        slug: ws.slug,
        googleReviewUrl: ws.googleReviewUrl,
        microsite: normalizeStoredMicrosite(ws.micrositeConfig),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Failed to load workspace microsite:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  const bodyRes = await readJsonObject(req, 128 * 1024);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }

  const parsed = validateAndSanitizeMicrosite(bodyRes.data);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const ws = await tx.clientWorkspace.update({
        where: { id: authorized.id },
        data: {
          micrositeConfig: parsed.data.microsite as unknown as Prisma.InputJsonValue,
          ...(parsed.data.googleReviewUrl !== undefined
            ? { googleReviewUrl: parsed.data.googleReviewUrl }
            : {}),
        },
        select: {
          id: true,
          name: true,
          slug: true,
          googleReviewUrl: true,
          micrositeConfig: true,
        },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'workspace.microsite_updated',
          targetType: 'ClientWorkspace',
          targetId: authorized.id,
          metadata: {
            menuSectionCount: parsed.data.microsite.menuSections.length,
            eventCount: parsed.data.microsite.events.length,
            hasGoogleReviewUrl: Boolean(ws.googleReviewUrl),
          },
        },
      });

      return ws;
    });

    return NextResponse.json({
      workspaceId: updated.id,
      name: updated.name,
      slug: updated.slug,
      googleReviewUrl: updated.googleReviewUrl,
      microsite: normalizeStoredMicrosite(updated.micrositeConfig),
    });
  } catch (err) {
    console.error('Failed to update workspace microsite:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
