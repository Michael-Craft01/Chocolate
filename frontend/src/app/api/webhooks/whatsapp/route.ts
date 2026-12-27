import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { timingSafeEqualString, verifyMetaWebhookSignature } from '@/lib/server/crypto';
import { getPrismaErrorCode } from '@/lib/server/http';
import { maskPhoneForLog, tryNormalizePhoneToE164 } from '@/lib/server/phone';
import { processInboundPipelineMessage } from '@/lib/server/pipelineAgentService';
import {
  isOptOutKeyword,
  parseMetaWebhookPayload,
  shouldAdvanceOutboundStatus,
  type OutboundStatusValue,
  type WebhookInboundEvent,
  type WebhookQualityEvent,
  type WebhookStatusEvent,
} from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_WEBHOOK_BYTES = 2 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || '';
  if (!verifyToken) {
    console.warn('WhatsApp webhook verification rejected: META_WEBHOOK_VERIFY_TOKEN is not configured');
    return new NextResponse('Webhook verification not configured', { status: 503 });
  }

  const mode = req.nextUrl.searchParams.get('hub.mode');
  const token = req.nextUrl.searchParams.get('hub.verify_token');
  const challenge = req.nextUrl.searchParams.get('hub.challenge');

  if (
    mode === 'subscribe' &&
    typeof challenge === 'string' &&
    challenge.length > 0 &&
    timingSafeEqualString(token, verifyToken)
  ) {
    console.info('Meta WhatsApp webhook verified successfully');
    return new NextResponse(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  console.warn('Meta WhatsApp webhook verification failed token check');
  return new NextResponse('Forbidden', { status: 403 });
}

async function handleStatusEvent(event: WebhookStatusEvent): Promise<void> {
  const existing = await prisma.outboundMessage.findUnique({
    where: { metaMessageId: event.metaMessageId },
    select: { id: true, status: true, broadcastId: true, whatsappAccountId: true },
  });

  if (existing?.whatsappAccountId) {
    await prisma.whatsAppAccount.updateMany({
      where: { id: existing.whatsappAccountId },
      data: { lastWebhookAt: new Date() },
    });
  }

  if (!existing) return;

  if (!shouldAdvanceOutboundStatus(existing.status as OutboundStatusValue, event.status)) {
    return;
  }

  const data: Record<string, unknown> = { status: event.status };
  if (event.status === 'SENT') data.sentAt = event.timestamp;
  if (event.status === 'DELIVERED') data.deliveredAt = event.timestamp;
  if (event.status === 'READ') data.readAt = event.timestamp;
  if (event.status === 'FAILED') data.lastError = event.errorSummary || 'Delivery failed';

  await prisma.$transaction(async (tx) => {
    const updated = await tx.outboundMessage.updateMany({
      where: { id: existing.id, status: existing.status },
      data,
    });

    if (updated.count === 1 && existing.broadcastId) {
      if (event.status === 'SENT') {
        await tx.broadcast.update({ where: { id: existing.broadcastId }, data: { sentCount: { increment: 1 } } });
      } else if (event.status === 'DELIVERED') {
        await tx.broadcast.update({ where: { id: existing.broadcastId }, data: { deliveredCount: { increment: 1 } } });
      } else if (event.status === 'READ') {
        await tx.broadcast.update({ where: { id: existing.broadcastId }, data: { readCount: { increment: 1 } } });
      } else if (event.status === 'FAILED') {
        await tx.broadcast.update({ where: { id: existing.broadcastId }, data: { failedCount: { increment: 1 } } });
      }
    }
  });
}

async function handleInboundEvent(event: WebhookInboundEvent): Promise<void> {
  const account = await prisma.whatsAppAccount.findUnique({
    where: { phoneNumberId: event.phoneNumberId },
    include: { workspace: { select: { id: true, countryCode: true } } },
  });

  if (!account) {
    console.warn(JSON.stringify({ event: 'webhook.unknown_phone_number_id', phoneNumberId: event.phoneNumberId }));
    return;
  }

  await prisma.whatsAppAccount.update({
    where: { id: account.id },
    data: { lastWebhookAt: new Date() },
  });

  const fromPhoneE164 = tryNormalizePhoneToE164(event.fromRaw, account.workspace.countryCode || 'ZW');
  if (!fromPhoneE164) {
    console.warn(JSON.stringify({ event: 'webhook.invalid_sender_phone', accountId: account.id }));
    return;
  }

  const optOut = isOptOutKeyword(event.bodyText);

  const [subscriber, matchingLead] = await Promise.all([
    prisma.subscriber.findUnique({
      where: { workspaceId_phoneE164: { workspaceId: account.workspaceId, phoneE164: fromPhoneE164 } },
      select: { id: true },
    }),
    prisma.lead.findFirst({
      where: {
        campaign: { workspaceId: account.workspaceId },
        business: { phone: fromPhoneE164 },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    }),
  ]);

  let createdInboundId: string | null = null;
  try {
    const createdInbound = await prisma.inboundMessage.create({
      data: {
        workspaceId: account.workspaceId,
        whatsappAccountId: account.id,
        subscriberId: subscriber?.id ?? null,
        leadId: matchingLead?.id ?? null,
        fromPhoneE164,
        metaMessageId: event.metaMessageId,
        messageType: event.messageType,
        bodyText: event.bodyText,
        isOptOutKeyword: optOut,
        rawPayload: event.rawPayload as object,
        receivedAt: event.receivedAt,
      },
      select: { id: true },
    });
    createdInboundId = createdInbound.id;
  } catch (err: unknown) {
    if (getPrismaErrorCode(err) === 'P2002') {
      return;
    }
    throw err;
  }

  if (optOut) {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.suppressionEntry.upsert({
        where: { workspaceId_phoneE164: { workspaceId: account.workspaceId, phoneE164: fromPhoneE164 } },
        update: { reason: 'USER_STOP', source: 'webhook:stop' },
        create: {
          workspaceId: account.workspaceId,
          phoneE164: fromPhoneE164,
          reason: 'USER_STOP',
          source: 'webhook:stop',
        },
      });

      if (subscriber) {
        await tx.subscriber.update({
          where: { id: subscriber.id },
          data: {
            consentStatus: 'OPTED_OUT',
            optedOutAt: now,
            optOutReason: (event.bodyText || 'STOP').slice(0, 120),
          },
        });
      }

      const canceled = await tx.outboundMessage.updateMany({
        where: {
          workspaceId: account.workspaceId,
          recipientPhoneE164: fromPhoneE164,
          status: { in: ['PENDING_APPROVAL', 'APPROVED', 'QUEUED'] },
        },
        data: {
          status: 'CANCELED',
          lastError: 'Recipient opted out via WhatsApp STOP',
        },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: account.workspaceId,
          action: 'compliance.opt_out',
          targetType: 'Subscriber',
          targetId: subscriber?.id ?? fromPhoneE164,
          metadata: {
            phoneMasked: maskPhoneForLog(fromPhoneE164),
            canceledQueuedCount: canceled.count,
            source: 'webhook:stop',
          },
        },
      });
    });

    console.info(
      JSON.stringify({
        event: 'compliance.opt_out_processed',
        workspaceId: account.workspaceId,
        phone: maskPhoneForLog(fromPhoneE164),
      })
    );
  }

  if (createdInboundId) {
    try {
      await processInboundPipelineMessage({
        workspaceId: account.workspaceId,
        whatsappAccountId: account.id,
        inboundMessageId: createdInboundId,
        fromPhoneE164,
        contactName: event.contactName,
        subscriberId: subscriber?.id ?? null,
        leadId: matchingLead?.id ?? null,
        bodyText: event.bodyText,
        isOptOut: optOut,
        receivedAt: event.receivedAt,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'pipeline.inbound_processing_failed',
          workspaceId: account.workspaceId,
          inboundMessageId: createdInboundId,
          error: err instanceof Error ? err.message.slice(0, 250) : String(err),
        })
      );
    }
  }
}

async function handleQualityEvent(event: WebhookQualityEvent): Promise<void> {
  if (!event.wabaId || !event.displayPhoneNumber) {
    return;
  }
  const normalized = tryNormalizePhoneToE164(event.displayPhoneNumber, 'ZW');
  if (!normalized) {
    return;
  }

  await prisma.whatsAppAccount.updateMany({
    where: { wabaId: event.wabaId, displayPhoneNumber: normalized },
    data: {
      qualityRating: event.currentLimit || event.event,
      lastWebhookAt: new Date(),
    },
  });
}

export async function POST(req: NextRequest) {
  const appSecret = process.env.META_APP_SECRET?.trim() || '';
  if (!appSecret) {
    console.warn('WhatsApp webhook POST rejected: META_APP_SECRET is not configured');
    return NextResponse.json({ error: 'Webhook signature verification not configured' }, { status: 503 });
  }

  let rawBody: Buffer;
  try {
    const ab = await req.arrayBuffer();
    if (ab.byteLength > MAX_WEBHOOK_BYTES) {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
    }
    rawBody = Buffer.from(ab);
  } catch {
    return NextResponse.json({ error: 'Unable to read webhook body' }, { status: 400 });
  }

  const signature = req.headers.get('x-hub-signature-256');
  if (!verifyMetaWebhookSignature(rawBody, signature, appSecret)) {
    console.warn('Meta WhatsApp webhook rejected due to invalid HMAC signature');
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return NextResponse.json({ error: 'Malformed JSON payload' }, { status: 400 });
  }

  const parsed = parseMetaWebhookPayload(parsedJson);

  for (const statusEvent of parsed.statuses) {
    try {
      await handleStatusEvent(statusEvent);
    } catch (err) {
      console.error('Failed processing WA status event:', err instanceof Error ? err.message : err);
    }
  }

  for (const inboundEvent of parsed.inboundMessages) {
    try {
      await handleInboundEvent(inboundEvent);
    } catch (err) {
      console.error('Failed processing WA inbound event:', err instanceof Error ? err.message : err);
    }
  }

  for (const qualityEvent of parsed.qualityUpdates) {
    try {
      await handleQualityEvent(qualityEvent);
    } catch (err) {
      console.error('Failed processing WA quality event:', err instanceof Error ? err.message : err);
    }
  }

  return NextResponse.json({ received: true });
}
