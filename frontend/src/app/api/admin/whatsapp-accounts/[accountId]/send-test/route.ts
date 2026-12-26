import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '@/lib/server/phone';
import { validateSendTestMessage } from '@/lib/server/validators';
import { sendTemplateMessage, WhatsAppSendError } from '@/lib/server/whatsappCloudService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Admin-only endpoint to send (or enqueue for the spaced dispatcher) a real approved
 * Meta WhatsApp template message to verify end-to-end delivery.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ accountId: string }> }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { accountId } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validateSendTestMessage(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const account = await prisma.whatsAppAccount.findUnique({
      where: { id: accountId },
      include: { workspace: { select: { id: true, countryCode: true, isActive: true } } },
    });
    if (!account) {
      return NextResponse.json({ error: 'WhatsApp account not found' }, { status: 404 });
    }

    let recipientPhoneE164: string;
    try {
      recipientPhoneE164 = normalizePhoneToE164(parsed.data.recipientPhone, account.workspace.countryCode || 'ZW');
    } catch (err) {
      if (err instanceof PhoneValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }

    const template = await prisma.messageTemplate.findFirst({
      where: {
        id: parsed.data.templateId,
        whatsappAccountId: account.id,
        workspaceId: account.workspaceId,
      },
      select: { id: true, name: true, status: true, bodyText: true },
    });
    if (!template) {
      return NextResponse.json({ error: 'Template not found for this WhatsApp account' }, { status: 404 });
    }
    if (template.status !== 'APPROVED') {
      return NextResponse.json(
        { error: `Template "${template.name}" is ${template.status} (must be APPROVED)` },
        { status: 400 }
      );
    }

    const idempotencyKey = `admin_test:${account.id}:${crypto.randomUUID()}`;
    const now = new Date();

    if (parsed.data.mode === 'queue') {
      const queued = await prisma.$transaction(async (tx) => {
        const msg = await tx.outboundMessage.create({
          data: {
            workspaceId: account.workspaceId,
            whatsappAccountId: account.id,
            templateId: template.id,
            recipientPhoneE164,
            channel: 'WHATSAPP_CLOUD_API',
            messageKind: 'B2B_GROUP_INVITE',
            bodyText: template.bodyText || `[Template: ${template.name}]`,
            templateParams: { bodyVariables: parsed.data.bodyVariables },
            status: 'QUEUED',
            idempotencyKey,
            scheduledAt: now,
          },
          select: { id: true, status: true, recipientPhoneE164: true, scheduledAt: true },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: account.workspaceId,
            actorUserId: auth.ctx.id,
            action: 'whatsapp.test_queued',
            targetType: 'OutboundMessage',
            targetId: msg.id,
            metadata: { phoneMasked: maskPhoneForLog(recipientPhoneE164), template: template.name },
          },
        });
        return msg;
      });

      return NextResponse.json({ ok: true, mode: 'queue', outboundMessage: queued }, { status: 201 });
    }

    const sendResult = await sendTemplateMessage({
      whatsappAccountId: account.id,
      templateId: template.id,
      recipientPhone: recipientPhoneE164,
      messageKind: 'B2B_GROUP_INVITE',
      bodyVariables: parsed.data.bodyVariables,
      enforceDailyCap: true,
    });

    const recorded = await prisma.$transaction(async (tx) => {
      const msg = await tx.outboundMessage.create({
        data: {
          workspaceId: account.workspaceId,
          whatsappAccountId: account.id,
          templateId: template.id,
          recipientPhoneE164: sendResult.recipientPhoneE164,
          channel: 'WHATSAPP_CLOUD_API',
          messageKind: 'B2B_GROUP_INVITE',
          bodyText: template.bodyText || `[Template: ${template.name}]`,
          templateParams: { bodyVariables: parsed.data.bodyVariables },
          status: 'SENT',
          metaMessageId: sendResult.metaMessageId,
          idempotencyKey,
          scheduledAt: now,
          sentAt: now,
          attempts: 1,
        },
        select: { id: true, status: true, metaMessageId: true, recipientPhoneE164: true, sentAt: true },
      });

      await tx.whatsAppAccount.update({
        where: { id: account.id },
        data: { lastSentAt: now },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: account.workspaceId,
          actorUserId: auth.ctx.id,
          action: 'whatsapp.test_sent',
          targetType: 'OutboundMessage',
          targetId: msg.id,
          metadata: {
            phoneMasked: maskPhoneForLog(sendResult.recipientPhoneE164),
            template: template.name,
            metaMessageId: sendResult.metaMessageId,
          },
        },
      });

      return msg;
    });

    return NextResponse.json({ ok: true, mode: 'send_now', outboundMessage: recorded });
  } catch (err) {
    if (err instanceof WhatsAppSendError) {
      return NextResponse.json(
        { error: err.message, suppressed: err.suppressed, retryable: err.retryable },
        { status: err.suppressed ? 403 : 400 }
      );
    }
    console.error('Admin test send failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
