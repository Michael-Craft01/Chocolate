import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl, getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { buildPublicOptInUrl, generateQrSlug, isValidQrSlug } from '@/lib/server/qrHelpers';
import { validateCreateQrCode } from '@/lib/server/validators';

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
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const qrCodes = await prisma.qrCode.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { subscribers: true, vouchers: true } } },
    });

    const baseUrl = getFrontendBaseUrl(req);
    return NextResponse.json(
      qrCodes.map((qr) => ({ ...qr, publicUrl: buildPublicOptInUrl(baseUrl, qr.code) }))
    );
  } catch (err) {
    console.error('Failed to list QR codes:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateCreateQrCode(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const body = parsed.data;
    let code: string;
    if (body.code) {
      const candidate = body.code.toLowerCase();
      if (!isValidQrSlug(candidate)) {
        return NextResponse.json(
          { error: 'Invalid code format. Use 3-48 lowercase letters, digits, hyphens, or underscores.' },
          { status: 400 }
        );
      }
      code = candidate;
    } else {
      code = generateQrSlug(`${workspace.slug}-${body.label}`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const qr = await tx.qrCode.create({
        data: {
          workspaceId,
          label: body.label,
          code,
          perkTitle: body.perkTitle,
          perkDescription: body.perkDescription,
          termsText: body.termsText,
          consentTextVersion: body.consentTextVersion,
          expiresAt: body.expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: 'qr_code.created',
          targetType: 'QrCode',
          targetId: qr.id,
          metadata: { code: qr.code, label: qr.label },
        },
      });

      return qr;
    });

    const baseUrl = getFrontendBaseUrl(req);
    return NextResponse.json(
      { ...created, publicUrl: buildPublicOptInUrl(baseUrl, created.code) },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (getPrismaErrorCode(err) === 'P2002') {
      return NextResponse.json({ error: 'A QR/NFC card with this code already exists' }, { status: 409 });
    }
    console.error('Failed to create QR code:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
