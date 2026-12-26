import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { ensureWorkspaceQrCode } from '@/lib/server/ensureWorkspaceQr';
import { getFrontendBaseUrl, readJsonObject } from '@/lib/server/http';
import {
  normalizeStoredMicrosite,
  validateAndSanitizeMicrosite,
} from '@/lib/server/microsite';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ParsedVipPerk {
  perkTitle?: string;
  perkDescription?: string | null;
  termsText?: string | null;
}

function parseVipPerk(
  raw: unknown
): { ok: true; value: ParsedVipPerk | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'vipPerk must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const result: ParsedVipPerk = {};

  if (obj.perkTitle !== undefined) {
    if (typeof obj.perkTitle !== 'string') {
      return { ok: false, error: 'vipPerk.perkTitle must be a string.' };
    }
    const trimmed = obj.perkTitle.trim();
    if (trimmed.length < 1 || trimmed.length > 160) {
      return { ok: false, error: 'VIP Perk Title must be 1 to 160 characters.' };
    }
    result.perkTitle = trimmed;
  }

  if (obj.perkDescription !== undefined) {
    if (obj.perkDescription === null || obj.perkDescription === '') {
      result.perkDescription = null;
    } else if (typeof obj.perkDescription === 'string') {
      const trimmed = obj.perkDescription.trim();
      if (trimmed.length > 1000) {
        return { ok: false, error: 'Perk Description must be 1000 characters or fewer.' };
      }
      result.perkDescription = trimmed || null;
    } else {
      return { ok: false, error: 'vipPerk.perkDescription must be a string or null.' };
    }
  }

  if (obj.termsText !== undefined) {
    if (obj.termsText === null || obj.termsText === '') {
      result.termsText = null;
    } else if (typeof obj.termsText === 'string') {
      const trimmed = obj.termsText.trim();
      if (trimmed.length > 1000) {
        return { ok: false, error: 'Terms & Conditions must be 1000 characters or fewer.' };
      }
      result.termsText = trimmed || null;
    } else {
      return { ok: false, error: 'vipPerk.termsText must be a string or null.' };
    }
  }

  return { ok: true, value: result };
}

function serializeQrCard(
  qr: {
    id: string;
    code: string;
    label: string;
    perkTitle: string;
    perkDescription: string | null;
    termsText: string | null;
    scanCount: number;
    _count: { subscribers: number; vouchers: number };
  },
  baseUrl: string
) {
  return {
    id: qr.id,
    code: qr.code,
    label: qr.label,
    perkTitle: qr.perkTitle,
    perkDescription: qr.perkDescription,
    termsText: qr.termsText,
    scanCount: qr.scanCount,
    publicUrl: buildPublicOptInUrl(baseUrl, qr.code),
    subscribersCount: qr._count.subscribers,
    vouchersCount: qr._count.vouchers,
  };
}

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
        defaultPerkTitle: true,
        defaultPerkTerms: true,
        micrositeConfig: true,
      },
    });
    if (!ws) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const qr = await ensureWorkspaceQrCode(prisma, ws);
    const baseUrl = getFrontendBaseUrl(req);

    return NextResponse.json(
      {
        workspaceId: ws.id,
        name: ws.name,
        slug: ws.slug,
        googleReviewUrl: ws.googleReviewUrl,
        microsite: normalizeStoredMicrosite(ws.micrositeConfig),
        qrCard: serializeQrCard(qr, baseUrl),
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

  const vipPerkRes = parseVipPerk(bodyRes.data.vipPerk);
  if (!vipPerkRes.ok) {
    return NextResponse.json({ error: vipPerkRes.error }, { status: 400 });
  }
  const vipPerk = vipPerkRes.value;

  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const { ws, qr } = await prisma.$transaction(async (tx) => {
      const updatedWs = await tx.clientWorkspace.update({
        where: { id: authorized.id },
        data: {
          micrositeConfig: parsed.data.microsite as unknown as Prisma.InputJsonValue,
          ...(parsed.data.googleReviewUrl !== undefined
            ? { googleReviewUrl: parsed.data.googleReviewUrl }
            : {}),
          ...(vipPerk?.perkTitle !== undefined
            ? { defaultPerkTitle: vipPerk.perkTitle }
            : {}),
          ...(vipPerk?.termsText !== undefined
            ? { defaultPerkTerms: vipPerk.termsText }
            : {}),
        },
        select: {
          id: true,
          name: true,
          slug: true,
          googleReviewUrl: true,
          defaultPerkTitle: true,
          defaultPerkTerms: true,
          micrositeConfig: true,
        },
      });

      let uniformQr = await ensureWorkspaceQrCode(tx, updatedWs);
      if (vipPerk && Object.keys(vipPerk).length > 0) {
        uniformQr = await tx.qrCode.update({
          where: { id: uniformQr.id },
          data: {
            ...(vipPerk.perkTitle !== undefined ? { perkTitle: vipPerk.perkTitle } : {}),
            ...(vipPerk.perkDescription !== undefined
              ? { perkDescription: vipPerk.perkDescription }
              : {}),
            ...(vipPerk.termsText !== undefined ? { termsText: vipPerk.termsText } : {}),
          },
          include: { _count: { select: { subscribers: true, vouchers: true } } },
        });
      }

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
            hasGoogleReviewUrl: Boolean(updatedWs.googleReviewUrl),
            updatedVipPerk: Boolean(vipPerk && Object.keys(vipPerk).length > 0),
          },
        },
      });

      return { ws: updatedWs, qr: uniformQr };
    });

    const baseUrl = getFrontendBaseUrl(req);
    return NextResponse.json({
      workspaceId: ws.id,
      name: ws.name,
      slug: ws.slug,
      googleReviewUrl: ws.googleReviewUrl,
      microsite: normalizeStoredMicrosite(ws.micrositeConfig),
      qrCard: serializeQrCard(qr, baseUrl),
    });
  } catch (err) {
    console.error('Failed to update workspace microsite:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
