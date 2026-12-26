import express from 'express';
import prisma from '../../lib/prisma.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { timingSafeEqualString, verifyMetaWebhookSignature } from '../../lib/crypto.js';
import { maskPhoneForLog, tryNormalizePhoneToE164 } from '../../lib/phone.js';
import {
    isOptOutKeyword,
    parseMetaWebhookPayload,
    shouldAdvanceOutboundStatus,
    type OutboundStatusValue,
    type WebhookInboundEvent,
    type WebhookQualityEvent,
    type WebhookStatusEvent,
} from '../../lib/whatsappHelpers.js';

export const whatsappWebhookRouter = express.Router();

// Meta webhook hub verification challenge (GET)
whatsappWebhookRouter.get('/api/webhooks/whatsapp', (req, res) => {
    if (!config.META_WEBHOOK_VERIFY_TOKEN) {
        logger.warn('WhatsApp webhook verification rejected: META_WEBHOOK_VERIFY_TOKEN is not configured');
        return res.status(503).send('Webhook verification not configured');
    }

    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (
        mode === 'subscribe' &&
        typeof challenge === 'string' &&
        timingSafeEqualString(token, config.META_WEBHOOK_VERIFY_TOKEN)
    ) {
        logger.info('Meta WhatsApp webhook verified successfully');
        return res.status(200).type('text/plain').send(challenge);
    }

    logger.warn('Meta WhatsApp webhook verification failed token check');
    return res.status(403).send('Forbidden');
});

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

    if (!existing) {
        return;
    }

    if (!shouldAdvanceOutboundStatus(existing.status as OutboundStatusValue, event.status)) {
        return;
    }

    const data: Record<string, unknown> = { status: event.status };
    if (event.status === 'SENT') data.sentAt = event.timestamp;
    if (event.status === 'DELIVERED') data.deliveredAt = event.timestamp;
    if (event.status === 'READ') data.readAt = event.timestamp;
    if (event.status === 'FAILED') data.lastError = event.errorSummary || 'Delivery failed';

    // Conditional updateMany prevents double-counting Broadcast counters on concurrent duplicate webhooks.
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
        include: {
            workspace: { select: { id: true, countryCode: true } },
        },
    });

    if (!account) {
        logger.warn({ phoneNumberId: event.phoneNumberId }, 'Inbound webhook for unknown phoneNumberId');
        return;
    }

    await prisma.whatsAppAccount.update({
        where: { id: account.id },
        data: { lastWebhookAt: new Date() },
    });

    const fromPhoneE164 = tryNormalizePhoneToE164(event.fromRaw, account.workspace.countryCode || 'ZW');
    if (!fromPhoneE164) {
        logger.warn({ accountId: account.id }, 'Inbound webhook contained invalid sender phone format');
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

    try {
        await prisma.inboundMessage.create({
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
        });
    } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'P2002') {
            // Duplicate webhook delivery — already processed.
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

        logger.info(
            { workspaceId: account.workspaceId, phone: maskPhoneForLog(fromPhoneE164) },
            'Automatic STOP opt-out processed and queued messages canceled'
        );
    }
}

async function handleQualityEvent(event: WebhookQualityEvent): Promise<void> {
    if (!event.wabaId || !event.displayPhoneNumber) {
        logger.warn({ wabaId: event.wabaId, event: event.event }, 'Ignoring quality update without displayPhoneNumber');
        return;
    }
    const normalized = tryNormalizePhoneToE164(event.displayPhoneNumber, 'ZW');
    if (!normalized) {
        logger.warn({ wabaId: event.wabaId }, 'Ignoring quality update with invalid displayPhoneNumber');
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

// Signed Meta webhook receiver (POST) — MUST run BEFORE express.json()!
whatsappWebhookRouter.post(
    '/api/webhooks/whatsapp',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req, res) => {
        if (!config.META_APP_SECRET) {
            logger.warn('WhatsApp webhook POST rejected: META_APP_SECRET is not configured');
            return res.status(503).json({ error: 'Webhook signature verification not configured' });
        }

        const rawBody = req.body;
        if (!Buffer.isBuffer(rawBody)) {
            return res.status(400).json({ error: 'Invalid raw webhook body' });
        }

        const signature = req.headers['x-hub-signature-256'];
        if (!verifyMetaWebhookSignature(rawBody, signature, config.META_APP_SECRET)) {
            logger.warn('Meta WhatsApp webhook rejected due to invalid HMAC signature');
            return res.status(401).json({ error: 'Invalid signature' });
        }

        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(rawBody.toString('utf8'));
        } catch {
            return res.status(400).json({ error: 'Malformed JSON payload' });
        }

        const parsed = parseMetaWebhookPayload(parsedJson);

        for (const statusEvent of parsed.statuses) {
            try {
                await handleStatusEvent(statusEvent);
            } catch (err) {
                logger.error({ err, metaMessageId: statusEvent.metaMessageId }, 'Failed processing WA status event');
            }
        }

        for (const inboundEvent of parsed.inboundMessages) {
            try {
                await handleInboundEvent(inboundEvent);
            } catch (err) {
                logger.error({ err, metaMessageId: inboundEvent.metaMessageId }, 'Failed processing WA inbound event');
            }
        }

        for (const qualityEvent of parsed.qualityUpdates) {
            try {
                await handleQualityEvent(qualityEvent);
            } catch (err) {
                logger.error({ err, wabaId: qualityEvent.wabaId }, 'Failed processing WA quality event');
            }
        }

        return res.status(200).json({ received: true });
    }
);
