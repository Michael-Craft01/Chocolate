import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAdmin, requireAuth } from '@/lib/server/auth';
import { encryptSecret, loadTokenKeyring } from '@/lib/server/crypto';
import { getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '@/lib/server/phone';
import { validateCreateWhatsAppAccount } from '@/lib/server/validators';
import { verifyPhoneNumberCredentials, WhatsAppSendError } from '@/lib/server/whatsappCloudService';
import { buildTokenAad, redactWhatsAppAccount } from '@/lib/server/whatsappHelpers';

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

    const accounts = await prisma.whatsAppAccount.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(accounts.map((acc) => redactWhatsAppAccount(acc as unknown as Record<string, unknown>)));
  } catch (err) {
    console.error('Failed to list WhatsApp accounts:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateCreateWhatsAppAccount(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const workspace = await prisma.clientWorkspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, ownerId: true, countryCode: true },
    });
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    const body = parsed.data;
    let displayPhoneNumber: string;
    try {
      displayPhoneNumber = normalizePhoneToE164(body.displayPhoneNumber, workspace.countryCode || 'ZW');
    } catch (err) {
      if (err instanceof PhoneValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }

    let verifiedName: string | null = null;
    let qualityRating: string | null = null;
    let initialStatus: 'PENDING_SETUP' | 'CONNECTED' = 'PENDING_SETUP';

    if (body.verifyWithMeta) {
      const verified = await verifyPhoneNumberCredentials({
        phoneNumberId: body.phoneNumberId,
        accessToken: body.accessToken,
        defaultCountryCode: workspace.countryCode || 'ZW',
      });
      verifiedName = verified.verifiedName;
      qualityRating = verified.qualityRating;
      if (verified.displayPhoneNumber) {
        displayPhoneNumber = verified.displayPhoneNumber;
      }
      initialStatus = 'CONNECTED';
    }

    const keyring = loadTokenKeyring(process.env);
    const aad = buildTokenAad(workspaceId, body.phoneNumberId);
    const encrypted = encryptSecret(body.accessToken, keyring, aad);

    const created = await prisma.$transaction(async (tx) => {
      const account = await tx.whatsAppAccount.create({
        data: {
          userId: workspace.ownerId,
          workspaceId,
          purpose: body.purpose,
          connectionType: body.connectionType,
          status: initialStatus,
          displayPhoneNumber,
          verifiedName,
          wabaId: body.wabaId,
          phoneNumberId: body.phoneNumberId,
          encryptedAccessToken: encrypted.ciphertext,
          tokenKeyVersion: encrypted.keyVersion,
          qualityRating,
          dailySendCap: body.dailySendCap,
          sendWindowStartHour: body.sendWindowStartHour,
          sendWindowEndHour: body.sendWindowEndHour,
          minGapMinutes: body.minGapMinutes,
          maxGapMinutes: body.maxGapMinutes,
          autoSendEnabled: body.autoSendEnabled,
        },
      });

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: 'whatsapp.account_connected',
          targetType: 'WhatsAppAccount',
          targetId: account.id,
          metadata: {
            phoneMasked: maskPhoneForLog(displayPhoneNumber),
            purpose: body.purpose,
            connectionType: body.connectionType,
            verifiedWithMeta: body.verifyWithMeta,
          },
        },
      });

      return account;
    });

    return NextResponse.json(redactWhatsAppAccount(created as unknown as Record<string, unknown>), { status: 201 });
  } catch (err: unknown) {
    if (err instanceof WhatsAppSendError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (getPrismaErrorCode(err) === 'P2002') {
      return NextResponse.json(
        { error: 'A WhatsApp account with this phone number or phoneNumberId already exists' },
        { status: 409 }
      );
    }
    console.error('Failed to onboard WhatsApp account:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
