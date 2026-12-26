import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '@/lib/server/phone';
import { validateSuppression } from '@/lib/server/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateSuppression(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });

    let phoneE164: string;
    try {
      phoneE164 = normalizePhoneToE164(parsed.data.phone, workspace.countryCode || 'ZW');
    } catch (err) {
      if (err instanceof PhoneValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }

    const result = await prisma.$transaction(async (tx) => {
      const entry = await tx.suppressionEntry.upsert({
        where: { workspaceId_phoneE164: { workspaceId, phoneE164 } },
        update: { reason: parsed.data.reason, source: 'admin:manual', userId: auth.ctx.id },
        create: {
          workspaceId,
          userId: auth.ctx.id,
          phoneE164,
          reason: parsed.data.reason,
          source: 'admin:manual',
        },
      });

      const canceled = await tx.outboundMessage.updateMany({
        where: {
          workspaceId,
          recipientPhoneE164: phoneE164,
          status: { in: ['PENDING_APPROVAL', 'APPROVED', 'QUEUED'] },
        },
        data: { status: 'CANCELED', lastError: `Suppressed manually (${parsed.data.reason})` },
      });

      if (
        parsed.data.reason === 'USER_STOP' ||
        parsed.data.reason === 'SPAM_REPORT' ||
        parsed.data.reason === 'LEGAL_REQUEST'
      ) {
        await tx.subscriber.updateMany({
          where: { workspaceId, phoneE164, consentStatus: 'OPTED_IN' },
          data: {
            consentStatus: 'OPTED_OUT',
            optedOutAt: new Date(),
            optOutReason: `manual:${parsed.data.reason}`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          workspaceId,
          actorUserId: auth.ctx.id,
          action: 'compliance.manual_suppression',
          targetType: 'SuppressionEntry',
          targetId: entry.id,
          metadata: {
            phoneMasked: maskPhoneForLog(phoneE164),
            reason: parsed.data.reason,
            canceledQueuedCount: canceled.count,
          },
        },
      });

      return { entry, canceledQueuedCount: canceled.count };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error('Failed to add suppression entry:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
