import prisma from '@/lib/prisma';
import { computeLocalDayStartUtc, type MessageKindValue } from './whatsappHelpers';
import {
  canAccountDispatchNow,
  computeRandomGapMs,
  computeRetryBackoffMs,
} from './pacingHelpers';
import { sendTemplateMessage, WhatsAppSendError } from './whatsappCloudService';
import { computeNextTouchDueAt, type PipelineAudienceTrackValue } from './pipelineHelpers';
import { enqueueDueSequenceFollowUps, getOrDefaultWorkspaceTemplate } from './pipelineAgentService';

interface ClaimedOutboundRow {
  id: string;
  workspaceId: string;
  whatsappAccountId: string | null;
  subscriberId: string | null;
  broadcastId: string | null;
  templateId: string | null;
  sequenceId: string | null;
  sequenceTouchNumber: number | null;
  recipientPhoneE164: string;
  messageKind: MessageKindValue;
  templateParams: unknown;
  attempts: number;
  maxAttempts: number;
}

export interface DispatchTickSummary {
  skippedOverlap: boolean;
  budgetExceeded: boolean;
  accountsChecked: number;
  sentCount: number;
  failedCount: number;
  suppressedCount: number;
  retriedCount: number;
  skippedReasons: Record<string, number>;
}

let isTickRunning = false;

const COEXISTENCE_STALE_MS = 10 * 24 * 60 * 60 * 1000;
const STALE_SENDING_MS = 10 * 60 * 1000;
const ACCOUNT_CONCURRENCY = 5;
const MAX_PREFLIGHT_SKIPS_PER_ACCOUNT = 5;
const TICK_WALL_CLOCK_BUDGET_MS = 45_000; // Leave 15s safety margin below Vercel 60s maxDuration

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
    console.warn(JSON.stringify({ event: 'dispatch.stale_sending_recovered', count: result.count }));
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
    headerImageUrl:
      typeof obj.headerImageUrl === 'string' && obj.headerImageUrl.startsWith('https://')
        ? obj.headerImageUrl
        : undefined,
  };
}

/**
 * Atomically claims the next due message for an account while guaranteeing across
 * concurrent serverless instances (PgBouncer-safe) that:
 *  1. The account is CONNECTED, autoSendEnabled, and minGapMinutes has elapsed.
 *  2. No other message for this account is currently in SENDING state.
 *  3. Concurrent ticks skip locked account/message rows instead of double-sending.
 */
async function claimNextDueMessage(
  accountId: string,
  minGapMinutes: number,
  now: Date
): Promise<ClaimedOutboundRow | null> {
  const minGapCutoff = new Date(now.getTime() - Math.max(1, minGapMinutes) * 60_000);

  const rows = await prisma.$queryRaw<ClaimedOutboundRow[]>`
    WITH eligible_account AS (
      SELECT id
      FROM "WhatsAppAccount"
      WHERE id = ${accountId}
        AND status = 'CONNECTED'
        AND "autoSendEnabled" = true
        AND ("lastSentAt" IS NULL OR "lastSentAt" <= ${minGapCutoff})
        AND NOT EXISTS (
          SELECT 1
          FROM "OutboundMessage" s
          WHERE s."whatsappAccountId" = ${accountId}
            AND s.status = 'SENDING'
        )
      FOR UPDATE SKIP LOCKED
    ),
    next_msg AS (
      SELECT m.id
      FROM "OutboundMessage" m
      INNER JOIN eligible_account ea ON ea.id = m."whatsappAccountId"
      WHERE m."whatsappAccountId" = ${accountId}
        AND m.status = 'QUEUED'
        AND (m."scheduledAt" IS NULL OR m."scheduledAt" <= ${now})
        AND (m."nextRetryAt" IS NULL OR m."nextRetryAt" <= ${now})
        AND m.attempts < m."maxAttempts"
      ORDER BY COALESCE(m."scheduledAt", m."createdAt") ASC, m."createdAt" ASC
      LIMIT 1
      FOR UPDATE OF m SKIP LOCKED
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
      m."sequenceId",
      m."sequenceTouchNumber",
      m."recipientPhoneE164",
      m."messageKind",
      m."templateParams",
      m.attempts,
      m."maxAttempts"
  `;

  return rows[0] ?? null;
}

async function pushNextQueuedMessage(accountId: string, nextAllowedAt: Date): Promise<void> {
  const nextQueued = await prisma.outboundMessage.findFirst({
    where: { whatsappAccountId: accountId, status: 'QUEUED' },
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

async function markSequenceTerminal(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  sequenceId: string | null,
  terminalStatus: 'OPTED_OUT' | 'FAILED',
  reason: string,
  now: Date
): Promise<void> {
  if (!sequenceId) return;
  await tx.outboundSequence.updateMany({
    where: { id: sequenceId, status: 'ACTIVE' },
    data: {
      status: terminalStatus,
      nextTouchDueAt: null,
      stoppedAt: now,
      stopReason: reason.slice(0, 280),
    },
  });
}

export async function runSpacedDispatchTick(now: Date = new Date()): Promise<DispatchTickSummary> {
  const tickStartedMs = Date.now();
  const tickDeadlineMs = tickStartedMs + TICK_WALL_CLOCK_BUDGET_MS;

  const summary: DispatchTickSummary = {
    skippedOverlap: false,
    budgetExceeded: false,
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

  const bumpSkip = (reason: string) => {
    summary.skippedReasons[reason] = (summary.skippedReasons[reason] ?? 0) + 1;
  };

  isTickRunning = true;
  try {
    await recoverStaleSendingMessages(now);
    try {
      await enqueueDueSequenceFollowUps(now);
    } catch (seqErr) {
      console.error('Failed enqueueing sequence follow-ups:', seqErr instanceof Error ? seqErr.message : seqErr);
    }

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

    const processAccount = async (account: (typeof accounts)[number]): Promise<void> => {
      if (Date.now() >= tickDeadlineMs) {
        summary.budgetExceeded = true;
        bumpSkip('TICK_BUDGET_EXCEEDED');
        return;
      }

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
        bumpSkip(eligibility.reason || 'UNKNOWN');
        return;
      }

      // Allow skipping up to MAX_PREFLIGHT_SKIPS_PER_ACCOUNT invalid/suppressed/canceled rows
      // so bad leads at the head of the queue do not stall an entire 15-minute slot.
      for (let attempt = 0; attempt < MAX_PREFLIGHT_SKIPS_PER_ACCOUNT; attempt++) {
        if (Date.now() >= tickDeadlineMs) {
          summary.budgetExceeded = true;
          bumpSkip('TICK_BUDGET_EXCEEDED');
          return;
        }

        const claimed = await claimNextDueMessage(account.id, account.minGapMinutes, now);
        if (!claimed) {
          if (attempt === 0) bumpSkip('NO_DUE_MESSAGE');
          return;
        }

        if (!claimed.templateId) {
          await prisma.$transaction(async (tx) => {
            await tx.outboundMessage.update({
              where: { id: claimed.id },
              data: {
                status: 'FAILED',
                lastError: 'Missing approved templateId for automated Cloud API send',
              },
            });
            if (claimed.broadcastId) {
              await tx.broadcast.update({
                where: { id: claimed.broadcastId },
                data: { failedCount: { increment: 1 } },
              });
            }
            await markSequenceTerminal(
              tx,
              claimed.sequenceId,
              'FAILED',
              'Missing approved Meta template for sequence touch',
              now
            );
          });
          summary.failedCount++;
          continue;
        }

        try {
          // Triple-check stop-on-reply right before sending any Touch 1/2/3 sequence message.
          if (claimed.sequenceId) {
            const seq = await prisma.outboundSequence.findUnique({
              where: { id: claimed.sequenceId },
              select: { id: true, status: true, createdAt: true, audienceTrack: true },
            });
            const hasReply = seq
              ? await prisma.inboundMessage.findFirst({
                  where: {
                    workspaceId: claimed.workspaceId,
                    fromPhoneE164: claimed.recipientPhoneE164,
                    receivedAt: { gte: seq.createdAt },
                  },
                  select: { id: true },
                })
              : null;

            if (!seq || seq.status !== 'ACTIVE' || hasReply) {
              await prisma.$transaction(async (tx) => {
                await tx.outboundMessage.update({
                  where: { id: claimed.id },
                  data: {
                    status: 'CANCELED',
                    lastError: hasReply
                      ? 'Lead replied before send; handed off to Meta Business Suite'
                      : 'Outbound sequence is no longer ACTIVE',
                  },
                });
                if (seq && hasReply && seq.status === 'ACTIVE') {
                  await tx.outboundSequence.update({
                    where: { id: seq.id },
                    data: {
                      status: 'REPLIED_HANDED_OFF',
                      nextTouchDueAt: null,
                      stoppedAt: now,
                      stopReason: 'Lead replied before follow-up dispatch',
                    },
                  });
                }
              });
              bumpSkip('SEQUENCE_STOPPED');
              continue;
            }
          }

          const tplParams = extractTemplateParams(claimed.templateParams);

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

            if (claimed.sequenceId) {
              const seq = await tx.outboundSequence.findUnique({
                where: { id: claimed.sequenceId },
                select: { id: true, status: true, maxTouches: true, touchesSent: true, audienceTrack: true },
              });
              if (seq && seq.status === 'ACTIVE') {
                const nextSent = seq.touchesSent + 1;
                if (nextSent >= seq.maxTouches) {
                  await tx.outboundSequence.update({
                    where: { id: seq.id },
                    data: {
                      touchesSent: nextSent,
                      lastTouchSentAt: now,
                      nextTouchDueAt: null,
                      status: 'COMPLETED',
                      stoppedAt: now,
                      stopReason: `Completed ${nextSent}/${seq.maxTouches} outbound touches`,
                    },
                  });
                } else {
                  const trackTpl = await getOrDefaultWorkspaceTemplate(
                    claimed.workspaceId,
                    seq.audienceTrack as PipelineAudienceTrackValue
                  );
                  const nextTouchNum = nextSent + 1;
                  const dueAt = computeNextTouchDueAt(
                    now,
                    nextTouchNum,
                    trackTpl.touch2DelayDays,
                    trackTpl.touch3DelayDays
                  );
                  await tx.outboundSequence.update({
                    where: { id: seq.id },
                    data: {
                      touchesSent: nextSent,
                      nextTouchNumber: nextTouchNum,
                      lastTouchSentAt: now,
                      nextTouchDueAt: dueAt,
                    },
                  });
                }
              }
            }
          });

          await pushNextQueuedMessage(account.id, nextAllowedAt);
          summary.sentCount++;
          return; // Exactly 1 real Meta send per eligible account per tick
        } catch (err) {
          const isSendErr = err instanceof WhatsAppSendError;
          const message = err instanceof Error ? err.message : 'Unknown send failure';

          if (isSendErr && err.suppressed) {
            await prisma.$transaction(async (tx) => {
              await tx.outboundMessage.update({
                where: { id: claimed.id },
                data: { status: 'SUPPRESSED', lastError: message.slice(0, 500) },
              });
              await markSequenceTerminal(tx, claimed.sequenceId, 'OPTED_OUT', message, now);
            });
            summary.suppressedCount++;
            continue; // Advance past suppressed recipient without wasting the tick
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
            return; // Back off on Meta rate-limit / transient network error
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
              await markSequenceTerminal(tx, claimed.sequenceId, 'FAILED', message, now);
            });
            summary.failedCount++;
            // If it failed locally before hitting Meta (e.g., invalid phone/template), try next queued row
            if (isSendErr && err.httpStatus === undefined) {
              continue;
            }
            return;
          }
        }
      }
    };

    // Process connected accounts in bounded parallel lanes to stay well under Vercel 60s maxDuration.
    let nextIndex = 0;
    const workerCount = Math.min(ACCOUNT_CONCURRENCY, accounts.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIndex < accounts.length) {
          const currentIdx = nextIndex++;
          const acc = accounts[currentIdx];
          if (!acc) break;
          try {
            await processAccount(acc);
          } catch (accErr) {
            console.error(
              JSON.stringify({
                event: 'dispatch.account_error',
                accountId: acc.id,
                error: accErr instanceof Error ? accErr.message.slice(0, 200) : String(accErr),
              })
            );
          }
        }
      })
    );

    if (summary.sentCount > 0 || summary.failedCount > 0 || summary.retriedCount > 0 || summary.budgetExceeded) {
      console.info(JSON.stringify({ event: 'dispatch.tick_complete', ...summary }));
    }
    return summary;
  } finally {
    isTickRunning = false;
  }
}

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
