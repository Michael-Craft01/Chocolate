import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { encryptSecret, loadTokenKeyring } from '@/lib/server/crypto';
import { readJsonObject } from '@/lib/server/http';
import { validateUpdatePacing } from '@/lib/server/validators';
import { verifyPhoneNumberCredentials, WhatsAppSendError } from '@/lib/server/whatsappCloudService';
import { buildTokenAad, redactWhatsAppAccount } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string; accountId: string }> }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { workspaceId, accountId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateUpdatePacing(bodyRes.data, true);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const existing = await prisma.whatsAppAccount.findFirst({
      where: { id: accountId, workspaceId },
      include: { workspace: { select: { countryCode: true } } },
    });
    if (!existing) return NextResponse.json({ error: 'WhatsApp account not found' }, { status: 404 });

    const body = parsed.data;
    const nextStart = (body.sendWindowStartHour as number | undefined) ?? existing.sendWindowStartHour;
    const nextEnd = (body.sendWindowEndHour as number | undefined) ?? existing.sendWindowEndHour;
    if (nextEnd <= nextStart) {
      return NextResponse.json({ error: 'sendWindowEndHour must be greater than sendWindowStartHour' }, { status: 400 });
    }
    const nextMin = (body.minGapMinutes as number | undefined) ?? existing.minGapMinutes;
    const nextMax = (body.maxGapMinutes as number | undefined) ?? existing.maxGapMinutes;
    if (nextMax < nextMin) {
      return NextResponse.json({ error: 'maxGapMinutes must be greater than or equal to minGapMinutes' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    for (const key of [
      'purpose',
      'connectionType',
      'status',
      'dailySendCap',
      'sendWindowStartHour',
      'sendWindowEndHour',
      'minGapMinutes',
      'maxGapMinutes',
      'autoSendEnabled',
    ]) {
      if (body[key] !== undefined) updateData[key] = body[key];
    }

    let tokenRotated = false;
    const accessToken = body.accessToken as string | undefined;
    const verifyWithMeta = body.verifyWithMeta !== false;

    if (accessToken) {
      if (verifyWithMeta) {
        const verified = await verifyPhoneNumberCredentials({
          phoneNumberId: existing.phoneNumberId,
          accessToken,
          defaultCountryCode: existing.workspace.countryCode || 'ZW',
        });
        if (verified.verifiedName) updateData.verifiedName = verified.verifiedName;
        if (verified.qualityRating) updateData.qualityRating = verified.qualityRating;
        if (body.status === undefined) updateData.status = 'CONNECTED';
      }

      const keyring = loadTokenKeyring(process.env);
      const aad = buildTokenAad(workspaceId, existing.phoneNumberId);
      const encrypted = encryptSecret(accessToken, keyring, aad);
      updateData.encryptedAccessToken = encrypted.ciphertext;
      updateData.tokenKeyVersion = encrypted.keyVersion;
      tokenRotated = true;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const account = await tx.whatsAppAccount.update({
        where: { id: accountId },
        data: updateData,
      });

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: tokenRotated ? 'whatsapp.token_rotated' : 'whatsapp.account_updated',
          targetType: 'WhatsAppAccount',
          targetId: accountId,
          metadata: { updatedFields: Object.keys(updateData).filter((k) => k !== 'encryptedAccessToken') },
        },
      });

      return account;
    });

    return NextResponse.json(redactWhatsAppAccount(updated as unknown as Record<string, unknown>));
  } catch (err) {
    if (err instanceof WhatsAppSendError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error('Failed to update WhatsApp account:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
