import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl, readJsonObject } from '@/lib/server/http';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';
import { validateUpdateQrCode } from '@/lib/server/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; qrCodeId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId, qrCodeId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateUpdateQrCode(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const existing = await prisma.qrCode.findFirst({ where: { id: qrCodeId, workspaceId } });
    if (!existing) return NextResponse.json({ error: 'QR/NFC card not found' }, { status: 404 });

    const updated = await prisma.$transaction(async (tx) => {
      const qr = await tx.qrCode.update({
        where: { id: qrCodeId },
        data: parsed.data,
      });

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: 'qr_code.updated',
          targetType: 'QrCode',
          targetId: qr.id,
          metadata: { updatedFields: Object.keys(parsed.data) },
        },
      });

      return qr;
    });

    const baseUrl = getFrontendBaseUrl(req);
    return NextResponse.json({ ...updated, publicUrl: buildPublicOptInUrl(baseUrl, updated.code) });
  } catch (err) {
    console.error('Failed to update QR code:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
