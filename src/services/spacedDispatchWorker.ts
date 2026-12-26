import prisma from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { computeLocalDayStartUtc, type MessageKindValue } from '../lib/whatsappHelpers.js';
import {
    canAccountDispatchNow,
    computeRandomGapMs,
    computeRetryBackoffMs,
} from '../lib/pacingHelpers.js';
import { sendTemplateMessage, WhatsAppSendError } from './whatsappCloudService.js';

interface ClaimedOutboundRow {
    id: string;
    workspaceId: string;
    whatsappAccountId: string | null;
    subscriberId: string | null;
    broadcastId: string | null;
    templateId: string | null;
    recipientPhoneE164: string;
    messageKind: MessageKindValue;
    templateParams: unknown;
    attempts: number;
    maxAttempts: number;
}

export interface DispatchTickSummary {
    skippedOverlap: boolean;
    accountsChecked: number;
    sentCount: number;
    failedCount: number;
    suppressedCount: number;
    retriedCount: number;
    skippedReasons: Record<string, number>;
}

let isTickRunning = false;

const COEXISTENCE_STALE_MS = 10 * 24 * 60 * 60 * 1000; // 10 days (Meta requires periodic mobile app activity)
const STALE_SENDING_MS = 10 * 60 * 1000; // 10 minutes before flagging an interrupted SENDING row

/**
 * Flags messages stuck in SENDING after an unexpected process crash.
 * Marks them FAILED (never auto-requeues) to prevent sending duplicate WhatsApp messages
 * if Meta had already accepted the request before the crash.
 */
async function recoverStaleSendingMessages(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - STALE_SENDING_MS);
    const result = await prisma.outboundMessage.updateMany({
        where: {
            status: 'SENDING',
            updatedAt: { lt: cutoff },
        },
        data: {
            status: 'FAILED',
            lastError: 'Interrupted while sending; manual review required to prevent duplicate delivery.',
        },
    });
    if (result.count > 0) {
        logger.warn({ count: result.count }, '[DISPATCH] Marked stale SENDING message(s) FAILED for manual review');
    }
    return result.count;
}

function extractTemplateParams(raw: unknown): {
    bodyVariables?: string[];
    headerVariables?: string[];
    headerImageUrl?: string;
} {
    if (!raw || typeof raw !== 'object') return {};
    const obj = raw as Record<string, unknown>;
    return {
        bodyVariables: Array.isArray(obj.bodyVariables)
            ? obj.bodyVariables.map((v) => String(v))
            : undefined,
        headerVariables: Array.isArray(obj.headerVariables)
            ? obj.headerVariables.map((v) => String(v))
            : undefined,
        headerImageUrl: typeof obj.headerImageUrl === 'string' && obj.headerImageUrl.startsWith('https://')
            ? obj.headerImageUrl
            : undefined,
    };
}

/**
 * Atomically claims at most 1 due QUEUED message for a single WhatsApp account
 * using PostgreSQL row-level locking (`FOR UPDATE SKIP LOCKED`).
 */
async function claimNextDueMessage(accountId: string, now: Date): Promise<ClaimedOutboundRow | null> {
    const rows = await prisma.$queryRaw<ClaimedOutboundRow[]>`
        WITH next_msg AS (
            SELECT id
            FROM "OutboundMessage"
            WHERE "whatsappAccountId" = ${accountId}
              AND status = 'QUEUED'
              AND ("scheduledAt" IS NULL OR "scheduledAt" <= ${now})
              AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now})
              AND attempts < "maxAttempts"
            ORDER BY COALESCE("scheduledAt", "createdAt") ASC, "createdAt" ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboundMessage" m
        SET status = 'SENDING',
            attempts = m.attempts + 1,
            "updatedAt" = ${now}
        FROM next_msg
        WHERE m.id = next_msg.id
        RETURNING
            m.id,
            m."workspaceId",
            m."whatsappAccountId",
            m."subscriberId",
            m."broadcastId",
            m."templateId",
            m."recipientPhoneE164",
            m."messageKind",
            m."templateParams",
            m.attempts,
            m."maxAttempts"
    `;

    return rows[0] ?? null;
}

/**
 * Pushes the next queued message's `scheduledAt` forward by a random jittered gap
 * so restarts or backlogs never trigger a burst on a client's WhatsApp number.
 */
async function pushNextQueuedMessage(accountId: string, nextAllowedAt: Date): Promise<void> {
    const nextQueued = await prisma.outboundMessage.findFirst({
        where: {
            whatsappAccountId: accountId,
            status: 'QUEUED',
        },
        orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, scheduledAt: true },
    });

    if (!nextQueued) return;
    if (!nextQueued.scheduledAt || nextQueued.scheduledAt.getTime() < nextAllowedAt.getTime()) {
        await prisma.outboundMessage.update({
            where: { id: nextQueued.id },
            data: { scheduledAt: nextAllowedAt },
        });
    }
}

/**
 * Executes one spaced-dispatch tick across all eligible client WhatsApp accounts.
 * Each entity number maintains its own independent clock, business-hours window,
 * jittered gap, and daily cap (e.g. 30 msgs/day spaced 12-24 min apart).
 */
export async function runSpacedDispatchTick(now: Date = new Date()): Promise<DispatchTickSummary> {
    const summary: DispatchTickSummary = {
        skippedOverlap: false,
        accountsChecked: 0,
        sentCount: 0,
        failedCount: 0,
        suppressedCount: 0,
        retriedCount: 0,
        skippedReasons: {},
    };

    if (isTickRunning) {
        summary.skippedOverlap = true;
        return summary;
    }

    isTickRunning = true;
    try {
        await recoverStaleSendingMessages(now);

        const accounts = await prisma.whatsAppAccount.findMany({
            where: {
                status: 'CONNECTED',
                autoSendEnabled: true,
                workspace: { isActive: true },
            },
            include: {
                workspace: { select: { id: true, isActive: true, timezone: true } },
            },
        });

        summary.accountsChecked = accounts.length;

        for (const account of accounts) {
            const timeZone = account.workspace.timezone || 'Africa/Harare';
            const dayStartUtc = computeLocalDayStartUtc(timeZone, now);

            const sentToday = await prisma.outboundMessage.count({
                where: {
                    whatsappAccountId: account.id,
                    OR: [
                        { status: 'SENDING' },
                        {
                            status: { in: ['SENT', 'DELIVERED', 'READ'] },
                            sentAt: { gte: dayStartUtc },
                        },
                    ],
                },
            });

            const eligibility = canAccountDispatchNow({
                workspaceIsActive: account.workspace.isActive,
                accountStatus: account.status,
                autoSendEnabled: account.autoSendEnabled,
                sentToday,
                dailySendCap: account.dailySendCap,
                timeZone,
                sendWindowStartHour: account.sendWindowStartHour,
                sendWindowEndHour: account.sendWindowEndHour,
                lastSentAt: account.lastSentAt,
                minGapMinutes: account.minGapMinutes,
                now,
            });

            if (!eligibility.eligible) {
                const reason = eligibility.reason || 'UNKNOWN';
                summary.skippedReasons[reason] = (summary.skippedReasons[reason] ?? 0) + 1;
                continue;
            }

            const claimed = await claimNextDueMessage(account.id, now);
            if (!claimed) {
                summary.skippedReasons.NO_DUE_MESSAGE = (summary.skippedReasons.NO_DUE_MESSAGE ?? 0) + 1;
                continue;
            }

            if (!claimed.templateId) {
                await prisma.outboundMessage.update({
                    where: { id: claimed.id },
                    data: {
                        status: 'FAILED',
                        lastError: 'Missing approved templateId for automated Cloud API send',
                    },
                });
                if (claimed.broadcastId) {
                    await prisma.broadcast.update({
                        where: { id: claimed.broadcastId },
                        data: { failedCount: { increment: 1 } },
                    });
                }
                summary.failedCount++;
                continue;
            }

            try {
                const tplParams = extractTemplateParams(claimed.templateParams);

                // Safe to pass enforceDailyCap: false here because this worker already verified
                // sentToday < dailySendCap right above and claimed exactly 1 row via FOR UPDATE SKIP LOCKED.
                const sendResult = await sendTemplateMessage({
                    whatsappAccountId: account.id,
                    templateId: claimed.templateId,
                    recipientPhone: claimed.recipientPhoneE164,
                    messageKind: claimed.messageKind,
                    subscriberId: claimed.subscriberId,
                    bodyVariables: tplParams.bodyVariables,
                    headerVariables: tplParams.headerVariables,
                    headerImageUrl: tplParams.headerImageUrl,
                    enforceDailyCap: false,
                });

                const nextGapMs = computeRandomGapMs(account.minGapMinutes, account.maxGapMinutes);
                const nextAllowedAt = new Date(now.getTime() + nextGapMs);

                await prisma.$transaction(async (tx) => {
                    await tx.outboundMessage.update({
                        where: { id: claimed.id },
                        data: {
                            status: 'SENT',
                            metaMessageId: sendResult.metaMessageId,
                            sentAt: now,
                            nextRetryAt: null,
                            lastError: null,
                        },
                    });

                    await tx.whatsAppAccount.update({
                        where: { id: account.id },
                        data: { lastSentAt: now },
                    });

                    if (claimed.broadcastId) {
                        await tx.broadcast.update({
                            where: { id: claimed.broadcastId },
                            data: { sentCount: { increment: 1 } },
                        });
                    }
                });

                await pushNextQueuedMessage(account.id, nextAllowedAt);
                summary.sentCount++;
            } catch (err) {
                const isSendErr = err instanceof WhatsAppSendError;
                const message = err instanceof Error ? err.message : 'Unknown send failure';

                if (isSendErr && err.suppressed) {
                    await prisma.outboundMessage.update({
                        where: { id: claimed.id },
                        data: { status: 'SUPPRESSED', lastError: message.slice(0, 500) },
                    });
                    summary.suppressedCount++;
                } else if (isSendErr && err.retryable && claimed.attempts < claimed.maxAttempts) {
                    const retryAt = new Date(now.getTime() + computeRetryBackoffMs(claimed.attempts));
                    await prisma.outboundMessage.update({
                        where: { id: claimed.id },
                        data: {
                            status: 'QUEUED',
                            nextRetryAt: retryAt,
                            lastError: message.slice(0, 500),
                        },
                    });
                    summary.retriedCount++;
                } else {
                    await prisma.$transaction(async (tx) => {
                        await tx.outboundMessage.update({
                            where: { id: claimed.id },
                            data: { status: 'FAILED', lastError: message.slice(0, 500) },
                        });
                        if (claimed.broadcastId) {
                            await tx.broadcast.update({
                                where: { id: claimed.broadcastId },
                                data: { failedCount: { increment: 1 } },
                            });
                        }
                    });
                    summary.failedCount++;
                }
            }
        }

        if (summary.sentCount > 0 || summary.failedCount > 0 || summary.retriedCount > 0) {
            logger.info(summary, '[DISPATCH] Spaced dispatch tick completed');
        }
        return summary;
    } finally {
        isTickRunning = false;
    }
}

/**
 * Flags Coexistence accounts whose mobile WhatsApp Business App hasn't shown
 * activity recently (Meta requires periodic mobile check-in to keep sync alive).
 */
export async function findStaleCoexistenceAccounts(now: Date = new Date()) {
    const cutoff = new Date(now.getTime() - COEXISTENCE_STALE_MS);
    return prisma.whatsAppAccount.findMany({
        where: {
            connectionType: 'COEXISTENCE',
            status: 'CONNECTED',
            OR: [
                { lastAppActiveAt: { lt: cutoff } },
                { lastAppActiveAt: null, lastWebhookAt: { lt: cutoff } },
                { lastAppActiveAt: null, lastWebhookAt: null, createdAt: { lt: cutoff } },
            ],
        },
        select: {
            id: true,
            workspaceId: true,
            displayPhoneNumber: true,
            lastAppActiveAt: true,
            lastWebhookAt: true,
            workspace: { select: { name: true } },
        },
    });
}
