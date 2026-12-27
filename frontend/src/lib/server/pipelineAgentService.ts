import crypto from 'node:crypto';
import OpenAI from 'openai';
import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from '@/lib/prisma';
import { maskPhoneForLog, tryNormalizePhoneToE164 } from './phone';
import {
  buildDefaultPipelineTemplate,
  buildOutboundMetaBodyVariables,
  buildPipelineAgentPrompts,
  computeHighestSeverity,
  DEFAULT_END_EMOJI_BY_TRACK,
  DEFAULT_TOUCH2_BODY_BY_TRACK,
  DEFAULT_TOUCH3_BODY_BY_TRACK,
  enforceBoldShortStyle,
  evaluateDeterministicFlagRules,
  extractPipelineAiJson,
  MAX_ALLOWED_AUTO_MESSAGES,
  mergeAndDeduplicateFlags,
  normalizeStoredFlagRules,
  normalizeStoredStageDefinitions,
  renderCustomTemplate,
  renderOutboundTouchMessage,
  resolveAudienceTrack,
  sanitizeSingleEmoji,
  shouldAutoSendReply,
  validateAlertWebhookUrl,
  type DetectedFlagCandidate,
  type FlagSeverityValue,
  type PipelineAudienceTrackValue,
  type PipelineStageValue,
  type PipelineTemplateConfig,
} from './pipelineHelpers';
import { sendTemplateMessage, sendTextReply, WhatsAppSendError } from './whatsappCloudService';

type DbLike = PrismaClient | Prisma.TransactionClient;

const AI_MODEL = 'gemma-4-26b-a4b-it';
const AI_TIMEOUT_MS = 15_000;
const ALERT_WEBHOOK_TIMEOUT_MS = 4_000;

function createAiClient(): OpenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new OpenAI({
    apiKey,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    timeout: AI_TIMEOUT_MS,
  });
}

function hydrateTemplateRow(row: {
  id: string;
  workspaceId: string;
  audienceTrack: 'B2B_BUSINESS' | 'VIP_NFC_DINER';
  name: string;
  isActive: boolean;
  ignoreUnknownSenders: boolean;
  endEmoji: string;
  replyMode: 'PASSIVE_FLAG_ONLY' | 'DRAFT_ONLY' | 'AUTO_SEND_UNFLAGGED' | 'MANUAL_ONLY';
  systemInstructions: string;
  templateBody: string;
  touch2TemplateBody: string | null;
  touch3TemplateBody: string | null;
  touch2DelayDays: number;
  touch3DelayDays: number;
  stageDefinitions: unknown;
  flagRules: unknown;
  maxAutoRepliesPerThread: number;
  autoReplyCooldownSeconds: number;
  alertWebhookUrl: string | null;
  alertWhatsAppPhoneE164: string | null;
}): PipelineTemplateConfig {
  const track = row.audienceTrack as PipelineAudienceTrackValue;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    audienceTrack: track,
    name: row.name,
    isActive: row.isActive,
    ignoreUnknownSenders: row.ignoreUnknownSenders,
    endEmoji: sanitizeSingleEmoji(row.endEmoji, DEFAULT_END_EMOJI_BY_TRACK[track]),
    replyMode: row.replyMode,
    systemInstructions: row.systemInstructions,
    templateBody: row.templateBody,
    touch2TemplateBody:
      row.touch2TemplateBody && row.touch2TemplateBody.trim()
        ? row.touch2TemplateBody
        : DEFAULT_TOUCH2_BODY_BY_TRACK[track],
    touch3TemplateBody:
      row.touch3TemplateBody && row.touch3TemplateBody.trim()
        ? row.touch3TemplateBody
        : DEFAULT_TOUCH3_BODY_BY_TRACK[track],
    touch2DelayDays: Math.min(30, Math.max(1, row.touch2DelayDays || 2)),
    touch3DelayDays: Math.min(30, Math.max(1, row.touch3DelayDays || 3)),
    stageDefinitions: normalizeStoredStageDefinitions(row.stageDefinitions, track),
    flagRules: normalizeStoredFlagRules(row.flagRules, track),
    maxAutoRepliesPerThread: Math.min(MAX_ALLOWED_AUTO_MESSAGES, Math.max(1, row.maxAutoRepliesPerThread)),
    autoReplyCooldownSeconds: row.autoReplyCooldownSeconds,
    alertWebhookUrl: row.alertWebhookUrl,
    alertWhatsAppPhoneE164: row.alertWhatsAppPhoneE164,
  };
}

export async function getOrDefaultWorkspaceTemplate(
  workspaceId: string,
  audienceTrack: PipelineAudienceTrackValue = 'B2B_BUSINESS'
): Promise<PipelineTemplateConfig> {
  const active = await prisma.salesPipelineTemplate.findUnique({
    where: {
      workspaceId_audienceTrack: { workspaceId, audienceTrack },
    },
  });
  if (!active || !active.isActive) {
    return buildDefaultPipelineTemplate(workspaceId, audienceTrack);
  }
  return hydrateTemplateRow(active);
}

export async function getWorkspaceTemplates(workspaceId: string): Promise<{
  B2B_BUSINESS: PipelineTemplateConfig;
  VIP_NFC_DINER: PipelineTemplateConfig;
}> {
  const [b2b, vip] = await Promise.all([
    getOrDefaultWorkspaceTemplate(workspaceId, 'B2B_BUSINESS'),
    getOrDefaultWorkspaceTemplate(workspaceId, 'VIP_NFC_DINER'),
  ]);
  return { B2B_BUSINESS: b2b, VIP_NFC_DINER: vip };
}

async function shouldIgnoreUnknownSendersForWorkspace(workspaceId: string): Promise<boolean> {
  const templates = await prisma.salesPipelineTemplate.findMany({
    where: { workspaceId, isActive: true },
    select: { ignoreUnknownSenders: true },
  });
  if (templates.length === 0) return true;
  return templates.some((t) => t.ignoreUnknownSenders);
}

export async function countAutomatedOutboundMessagesForContact(
  workspaceId: string,
  phoneE164: string
): Promise<number> {
  return prisma.outboundMessage.count({
    where: {
      workspaceId,
      recipientPhoneE164: phoneE164,
      approvedByUserId: null,
      status: { in: ['SENT', 'DELIVERED', 'READ'] },
    },
  });
}

export async function recomputeConversationFlagStats(
  tx: DbLike,
  conversationId: string
): Promise<{ openFlagCount: number; highestFlagSeverity: FlagSeverityValue | null; hasActivePauseFlag: boolean }> {
  const activeFlags = await tx.conversationFlag.findMany({
    where: {
      conversationId,
      status: { in: ['OPEN', 'ACKNOWLEDGED'] },
    },
    select: { severity: true, pausedAutomation: true },
  });

  const openFlagCount = activeFlags.length;
  const highestFlagSeverity = computeHighestSeverity(
    activeFlags.map((f) => f.severity as FlagSeverityValue)
  );
  const hasActivePauseFlag = activeFlags.some((f) => f.pausedAutomation);

  await tx.salesConversation.update({
    where: { id: conversationId },
    data: {
      openFlagCount,
      highestFlagSeverity,
    },
  });

  return { openFlagCount, highestFlagSeverity, hasActivePauseFlag };
}

export interface EngineRunResult {
  flags: DetectedFlagCandidate[];
  highestSeverity: FlagSeverityValue | null;
  shouldPauseAutomation: boolean;
  shouldNotifyAdmin: boolean;
  suggestedStage: PipelineStageValue;
  replyText: string;
  generationSource: 'TEMPLATE_AI' | 'TEMPLATE_FALLBACK';
  summary: string | null;
  aiUsed: boolean;
  aiError: string | null;
}

export async function runTemplateAndFlagEngine(params: {
  template: PipelineTemplateConfig;
  currentStage: PipelineStageValue;
  contactName: string;
  firstName?: string;
  contactType: string;
  venueName: string;
  businessName: string;
  campaignName?: string;
  offer: string;
  ctaLink: string;
  industry?: string;
  painPoint?: string;
  favoriteDishes?: string;
  voucherCode?: string;
  recentHistory: Array<{ direction: 'INBOUND' | 'OUTBOUND'; text: string }>;
  messageText: string;
}): Promise<EngineRunResult> {
  const safeMessage = (params.messageText || '').trim();
  const ruleFlags = evaluateDeterministicFlagRules(safeMessage, params.template.flagRules);

  const stageDef = params.template.stageDefinitions.find((s) => s.stage === params.currentStage);
  const stageLabel = stageDef?.label || params.currentStage;
  const firstName =
    (params.firstName || params.contactName || '').trim().split(/\s+/)[0] || 'there';

  const fallbackVariables: Record<string, string> = {
    contactName: params.contactName || firstName,
    firstName,
    venueName: params.venueName,
    businessName: params.businessName || params.contactName || 'your team',
    campaignName: params.campaignName || 'our latest invite',
    offer: params.offer || 'our latest packages',
    ctaLink: params.ctaLink || '',
    industry: params.industry || '',
    painPoint: params.painPoint || '',
    favoriteDishes: params.favoriteDishes || '',
    voucherCode: params.voucherCode || '',
    stage: stageLabel,
  };

  let aiFlags: Array<{
    code: string;
    severity?: FlagSeverityValue;
    confidence?: number;
    reason?: string;
    evidenceQuote?: string | null;
  }> = [];
  let aiSuggestedStage: PipelineStageValue | null = null;
  let aiReplyText = '';
  let summary: string | null = null;
  let aiUsed = false;
  let aiError: string | null = null;

  const aiClient = createAiClient();
  if (aiClient && safeMessage.length > 0) {
    try {
      const { systemPrompt, userPrompt } = buildPipelineAgentPrompts({
        template: params.template,
        currentStage: params.currentStage,
        contactName: fallbackVariables.contactName,
        firstName: fallbackVariables.firstName,
        contactType: params.contactType,
        venueName: params.venueName,
        businessName: fallbackVariables.businessName,
        campaignName: fallbackVariables.campaignName,
        offer: fallbackVariables.offer,
        ctaLink: fallbackVariables.ctaLink,
        industry: fallbackVariables.industry,
        painPoint: fallbackVariables.painPoint,
        favoriteDishes: fallbackVariables.favoriteDishes,
        voucherCode: fallbackVariables.voucherCode,
        recentHistory: params.recentHistory,
        latestClientMessage: safeMessage,
      });

      const completion = await aiClient.chat.completions.create({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.25,
        max_tokens: 2000,
      });

      const rawContent = completion.choices[0]?.message?.content ?? '';
      if (!rawContent.trim()) {
        throw new Error('Empty response from AI model');
      }

      const parsed = extractPipelineAiJson(rawContent);
      aiFlags = parsed.flags;
      aiSuggestedStage = parsed.suggestedStage;
      aiReplyText = parsed.replyText;
      summary = parsed.summary;
      aiUsed = true;
    } catch (err) {
      aiError = err instanceof Error ? err.message.slice(0, 200) : 'AI evaluation failed';
      console.warn(JSON.stringify({ event: 'pipeline.ai_fallback', reason: aiError }));
    }
  }

  const merged = mergeAndDeduplicateFlags(ruleFlags, aiFlags, params.template.flagRules);

  const suggestedStage: PipelineStageValue =
    merged.suggestedStageFromFlags ??
    aiSuggestedStage ??
    (params.currentStage === 'NEW_INBOUND' ? 'ENGAGED' : params.currentStage);

  const fallbackTemplate =
    (stageDef?.guidance && stageDef.guidance.trim()) || params.template.templateBody;

  const rawReply =
    aiReplyText.length > 0
      ? aiReplyText
      : renderCustomTemplate(fallbackTemplate, fallbackVariables);

  // Hard style gate: zero AI dashes, zero mid-text emojis, exactly 1 trailing emoji.
  const finalReply = enforceBoldShortStyle(
    rawReply,
    params.template.endEmoji || DEFAULT_END_EMOJI_BY_TRACK[params.template.audienceTrack]
  );

  return {
    flags: merged.flags,
    highestSeverity: merged.highestSeverity,
    shouldPauseAutomation: merged.shouldPauseAutomation,
    shouldNotifyAdmin: merged.shouldNotifyAdmin,
    suggestedStage,
    replyText: finalReply,
    generationSource: aiReplyText.length > 0 ? 'TEMPLATE_AI' : 'TEMPLATE_FALLBACK',
    summary,
    aiUsed,
    aiError,
  };
}

async function sendFlagAlertWebhook(params: {
  webhookUrl: string;
  workspaceId: string;
  workspaceName: string;
  audienceTrack: PipelineAudienceTrackValue;
  conversationId: string;
  contactPhoneE164: string;
  contactName: string | null;
  flags: DetectedFlagCandidate[];
}): Promise<void> {
  const urlCheck = validateAlertWebhookUrl(params.webhookUrl);
  if (!urlCheck.ok || !urlCheck.value) {
    console.warn(JSON.stringify({ event: 'pipeline.alert_webhook_blocked', workspaceId: params.workspaceId }));
    return;
  }

  const notifyFlags = params.flags.filter((f) => f.notifyAdmin);
  if (notifyFlags.length === 0) return;

  const appUrl =
    process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') || 'https://app.creatvatestudio.co.zw';

  const payload = {
    event: 'hyprlead.pipeline.flag_raised',
    workspaceId: params.workspaceId,
    workspaceName: params.workspaceName,
    audienceTrack: params.audienceTrack,
    conversationId: params.conversationId,
    contactName: params.contactName,
    contactPhoneMasked: maskPhoneForLog(params.contactPhoneE164),
    pipelineUrl: `${appUrl}/pipeline?workspaceId=${encodeURIComponent(params.workspaceId)}&conversationId=${encodeURIComponent(params.conversationId)}`,
    flags: notifyFlags.map((f) => ({
      code: f.code,
      label: f.label,
      severity: f.severity,
      source: f.source,
      reason: f.reason,
      evidenceQuote: f.evidenceQuote,
      pausedAutomation: f.pauseAutomation,
    })),
    timestamp: new Date().toISOString(),
  };

  try {
    const res = await fetch(urlCheck.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(ALERT_WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(
        JSON.stringify({
          event: 'pipeline.alert_webhook_failed',
          workspaceId: params.workspaceId,
          status: res.status,
        })
      );
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'pipeline.alert_webhook_error',
        workspaceId: params.workspaceId,
        error: err instanceof Error ? err.message.slice(0, 150) : 'Unknown error',
      })
    );
  }
}

async function resolveNormalizedLeadId(
  workspaceId: string,
  fromPhoneE164: string,
  countryCode: string
): Promise<string | null> {
  const candidates = await prisma.lead.findMany({
    where: { campaign: { workspaceId } },
    orderBy: { createdAt: 'desc' },
    take: 250,
    select: { id: true, business: { select: { phone: true } } },
  });

  for (const c of candidates) {
    const normalized = tryNormalizePhoneToE164(c.business?.phone ?? '', countryCode || 'ZW');
    if (normalized && normalized === fromPhoneE164) {
      return c.id;
    }
  }
  return null;
}

export async function processInboundPipelineMessage(params: {
  workspaceId: string;
  whatsappAccountId: string;
  inboundMessageId: string;
  fromPhoneE164: string;
  contactName?: string;
  subscriberId: string | null;
  leadId: string | null;
  bodyText: string | null;
  isOptOut: boolean;
  receivedAt: Date;
}): Promise<{
  ignoredUnknown: boolean;
  conversationId: string | null;
  audienceTrack: PipelineAudienceTrackValue | null;
  flagsCreated: number;
  draftId: string | null;
  autoSent: boolean;
}> {
  const [workspace, waAccount, lastOutbound, existingConv, activeSequence] = await Promise.all([
    prisma.clientWorkspace.findUnique({
      where: { id: params.workspaceId },
      select: { id: true, name: true, slug: true, countryCode: true, defaultPerkTitle: true },
    }),
    prisma.whatsAppAccount.findUnique({
      where: { id: params.whatsappAccountId },
      select: { id: true, purpose: true },
    }),
    prisma.outboundMessage.findFirst({
      where: {
        workspaceId: params.workspaceId,
        recipientPhoneE164: params.fromPhoneE164,
        status: { in: ['SENT', 'DELIVERED', 'READ'] },
      },
      orderBy: { sentAt: 'desc' },
      select: { id: true, messageKind: true, leadId: true, subscriberId: true, campaignId: true },
    }),
    prisma.salesConversation.findUnique({
      where: {
        workspaceId_contactPhoneE164: {
          workspaceId: params.workspaceId,
          contactPhoneE164: params.fromPhoneE164,
        },
      },
    }),
    prisma.outboundSequence.findFirst({
      where: {
        workspaceId: params.workspaceId,
        contactPhoneE164: params.fromPhoneE164,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, audienceTrack: true, leadId: true, subscriberId: true, campaignId: true },
    }),
  ]);

  if (!workspace) {
    throw new Error(`Workspace ${params.workspaceId} not found`);
  }

  let resolvedLeadId =
    params.leadId ?? lastOutbound?.leadId ?? activeSequence?.leadId ?? existingConv?.leadId ?? null;
  const resolvedSubscriberId =
    params.subscriberId ??
    lastOutbound?.subscriberId ??
    activeSequence?.subscriberId ??
    existingConv?.subscriberId ??
    null;

  if (!resolvedLeadId && !resolvedSubscriberId && !lastOutbound && !activeSequence) {
    resolvedLeadId = await resolveNormalizedLeadId(
      params.workspaceId,
      params.fromPhoneE164,
      workspace.countryCode || 'ZW'
    );
  }

  const audienceTrack = resolveAudienceTrack({
    subscriberId: resolvedSubscriberId,
    leadId: resolvedLeadId,
    whatsappAccountPurpose: waAccount?.purpose ?? null,
    lastOutboundKind: lastOutbound?.messageKind ?? null,
    existingTrack: existingConv
      ? (existingConv.audienceTrack as PipelineAudienceTrackValue)
      : activeSequence
        ? (activeSequence.audienceTrack as PipelineAudienceTrackValue)
        : null,
  });

  // Unknown-number guard: numbers not on our B2B Lead or NFC Card lists are handled manually by the restaurant.
  if (!audienceTrack) {
    const ignoreUnknown = await shouldIgnoreUnknownSendersForWorkspace(params.workspaceId);
    if (ignoreUnknown) {
      console.info(
        JSON.stringify({
          event: 'pipeline.unknown_sender_ignored',
          workspaceId: params.workspaceId,
          phone: maskPhoneForLog(params.fromPhoneE164),
        })
      );
      return {
        ignoredUnknown: true,
        conversationId: null,
        audienceTrack: null,
        flagsCreated: 0,
        draftId: null,
        autoSent: false,
      };
    }
  }

  const effectiveTrack: PipelineAudienceTrackValue = audienceTrack ?? 'B2B_BUSINESS';

  const [subscriber, lead, template, activeCampaign] = await Promise.all([
    resolvedSubscriberId
      ? prisma.subscriber.findUnique({
          where: { id: resolvedSubscriberId },
          include: {
            vouchers: {
              where: { status: 'ISSUED' },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { code: true, title: true },
            },
          },
        })
      : Promise.resolve(null),
    resolvedLeadId
      ? prisma.lead.findUnique({
          where: { id: resolvedLeadId },
          include: {
            business: { select: { name: true, category: true } },
            campaign: { select: { id: true, name: true, productName: true, ctaLink: true } },
          },
        })
      : Promise.resolve(null),
    getOrDefaultWorkspaceTemplate(params.workspaceId, effectiveTrack),
    prisma.campaign.findFirst({
      where: {
        workspaceId: params.workspaceId,
        status: 'ACTIVE',
        ...(effectiveTrack === 'VIP_NFC_DINER'
          ? { audienceSource: { in: ['VIP_ONLY', 'BOTH'] } }
          : { audienceSource: { in: ['DISCOVERY_ONLY', 'BOTH'] } }),
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, productName: true, ctaLink: true },
    }),
  ]);

  const contactType =
    effectiveTrack === 'B2B_BUSINESS'
      ? 'B2B_LEAD'
      : effectiveTrack === 'VIP_NFC_DINER'
        ? 'VIP_DINER'
        : 'UNKNOWN';

  const resolvedName =
    subscriber?.fullName?.trim() ||
    subscriber?.firstName?.trim() ||
    lead?.business?.name?.trim() ||
    params.contactName?.trim() ||
    null;

  const campaignId = lead?.campaign?.id ?? lastOutbound?.campaignId ?? activeCampaign?.id ?? null;
  const campaignName = lead?.campaign?.name ?? activeCampaign?.name ?? `${workspace.name} Invite`;
  const appUrl =
    process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') || 'https://app.creatvatestudio.co.zw';
  const ctaLink = lead?.campaign?.ctaLink || activeCampaign?.ctaLink || `${appUrl}/c/${workspace.slug}`;
  const offer =
    lead?.campaign?.productName ||
    activeCampaign?.productName ||
    subscriber?.vouchers?.[0]?.title ||
    workspace.defaultPerkTitle ||
    'our latest invitation';

  const preview = (params.bodyText || '[non-text message]').replace(/\s+/g, ' ').trim().slice(0, 160);

  // Atomic upsert prevents duplicate-key race under simultaneous webhooks from the same contact.
  const conversation = await prisma.salesConversation.upsert({
    where: {
      workspaceId_contactPhoneE164: {
        workspaceId: params.workspaceId,
        contactPhoneE164: params.fromPhoneE164,
      },
    },
    update: {
      whatsappAccountId: params.whatsappAccountId,
      audienceTrack: existingConv ? existingConv.audienceTrack : effectiveTrack,
      campaignId: campaignId ?? undefined,
      subscriberId: resolvedSubscriberId ?? undefined,
      leadId: resolvedLeadId ?? undefined,
      contactName: existingConv?.contactName || resolvedName || undefined,
      contactType: existingConv && existingConv.contactType !== 'UNKNOWN' ? existingConv.contactType : contactType,
      lastInboundAt: params.receivedAt,
      lastMessagePreview: preview,
      unreadCount: { increment: 1 },
      status: params.isOptOut
        ? 'ARCHIVED'
        : existingConv?.status === 'RESOLVED' || existingConv?.status === 'WAITING_CLIENT'
          ? 'OPEN'
          : undefined,
    },
    create: {
      workspaceId: params.workspaceId,
      audienceTrack: effectiveTrack,
      campaignId,
      whatsappAccountId: params.whatsappAccountId,
      subscriberId: resolvedSubscriberId,
      leadId: resolvedLeadId,
      contactPhoneE164: params.fromPhoneE164,
      contactName: resolvedName,
      contactType,
      stage: params.isOptOut ? 'OPTED_OUT' : 'NEW_INBOUND',
      status: params.isOptOut ? 'ARCHIVED' : 'OPEN',
      automationPaused: params.isOptOut,
      automationPausedReason: params.isOptOut ? 'Recipient opted out via STOP' : null,
      lastInboundAt: params.receivedAt,
      lastMessagePreview: preview,
      unreadCount: 1,
    },
  });

  await prisma.inboundMessage.update({
    where: { id: params.inboundMessageId },
    data: { conversationId: conversation.id },
  });

  // Stop-on-reply guarantee: cancel ALL remaining Touch 2/3 outbound follow-ups immediately
  // so HyprLead never follows up on someone already talking to the restaurant on Meta / WhatsApp.
  const stopNow = new Date();
  const [stoppedSeqs, canceledQueued] = await prisma.$transaction([
    prisma.outboundSequence.updateMany({
      where: {
        workspaceId: params.workspaceId,
        contactPhoneE164: params.fromPhoneE164,
        status: { in: ['ACTIVE', 'PAUSED'] },
      },
      data: {
        status: params.isOptOut ? 'OPTED_OUT' : 'REPLIED_HANDED_OFF',
        conversationId: conversation.id,
        nextTouchDueAt: null,
        stoppedAt: stopNow,
        stopReason: params.isOptOut
          ? 'Recipient opted out via STOP'
          : 'Lead replied; handed off to Meta Business Suite / restaurant staff',
      },
    }),
    prisma.outboundMessage.updateMany({
      where: {
        workspaceId: params.workspaceId,
        recipientPhoneE164: params.fromPhoneE164,
        sequenceId: { not: null },
        status: { in: ['PENDING_APPROVAL', 'APPROVED', 'QUEUED'] },
      },
      data: {
        status: 'CANCELED',
        lastError: params.isOptOut
          ? 'Recipient opted out via STOP'
          : 'Lead replied; remaining outbound sequence canceled',
      },
    }),
  ]);

  if (stoppedSeqs.count > 0 || canceledQueued.count > 0) {
    console.info(
      JSON.stringify({
        event: 'pipeline.sequence_stopped_on_reply',
        workspaceId: params.workspaceId,
        phone: maskPhoneForLog(params.fromPhoneE164),
        stoppedSequences: stoppedSeqs.count,
        canceledFollowUps: canceledQueued.count,
        isOptOut: params.isOptOut,
      })
    );
  }

  if (params.isOptOut) {
    await prisma.$transaction([
      prisma.salesConversation.update({
        where: { id: conversation.id },
        data: {
          stage: 'OPTED_OUT',
          status: 'ARCHIVED',
          automationPaused: true,
          automationPausedReason: 'Recipient opted out via STOP',
        },
      }),
      prisma.conversationDraftReply.updateMany({
        where: { conversationId: conversation.id, status: 'PENDING_APPROVAL' },
        data: { status: 'EXPIRED', errorMessage: 'Recipient opted out via STOP' },
      }),
    ]);
    return {
      ignoredUnknown: false,
      conversationId: conversation.id,
      audienceTrack: effectiveTrack,
      flagsCreated: 0,
      draftId: null,
      autoSent: false,
    };
  }

  const [recentIn, recentOut, automatedOutboundCount] = await Promise.all([
    prisma.inboundMessage.findMany({
      where: { conversationId: conversation.id, id: { not: params.inboundMessageId } },
      orderBy: { receivedAt: 'desc' },
      take: 6,
      select: { bodyText: true, receivedAt: true },
    }),
    prisma.outboundMessage.findMany({
      where: {
        OR: [
          { conversationId: conversation.id },
          {
            workspaceId: params.workspaceId,
            recipientPhoneE164: params.fromPhoneE164,
            status: { in: ['SENT', 'DELIVERED', 'READ'] },
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: { bodyText: true, sentAt: true, createdAt: true },
    }),
    countAutomatedOutboundMessagesForContact(params.workspaceId, params.fromPhoneE164),
  ]);

  const effectiveAutoCount = Math.max(conversation.autoReplyCount, automatedOutboundCount);
  const autoCap = Math.min(MAX_ALLOWED_AUTO_MESSAGES, Math.max(1, template.maxAutoRepliesPerThread));
  const hitAutoCap = effectiveAutoCount >= autoCap;

  const recentHistory = [
    ...recentIn
      .filter((m) => m.bodyText)
      .map((m) => ({ direction: 'INBOUND' as const, text: m.bodyText as string, at: m.receivedAt.getTime() })),
    ...recentOut
      .filter((m) => m.bodyText)
      .map((m) => ({
        direction: 'OUTBOUND' as const,
        text: m.bodyText,
        at: (m.sentAt ?? m.createdAt).getTime(),
      })),
  ]
    .sort((a, b) => a.at - b.at)
    .slice(-8)
    .map(({ direction, text }) => ({ direction, text }));

  const engineResult = await runTemplateAndFlagEngine({
    template,
    currentStage: conversation.stage,
    contactName: conversation.contactName || 'there',
    firstName: subscriber?.firstName || conversation.contactName || 'there',
    contactType: conversation.contactType,
    venueName: workspace.name,
    businessName: lead?.business?.name || conversation.contactName || 'your team',
    campaignName,
    offer,
    ctaLink,
    industry: lead?.industry || lead?.business?.category || '',
    painPoint: lead?.painPoint || '',
    favoriteDishes: subscriber?.favoriteDishes?.join(', ') || '',
    voucherCode: subscriber?.vouchers?.[0]?.code || '',
    recentHistory,
    messageText: params.bodyText || '',
  });

  let flagsCreated = 0;
  const pauseReasons = engineResult.flags.filter((f) => f.pauseAutomation).map((f) => f.label);

  await prisma.$transaction(async (tx) => {
    for (const flag of engineResult.flags) {
      const duplicate = await tx.conversationFlag.findFirst({
        where: {
          conversationId: conversation.id,
          inboundMessageId: params.inboundMessageId,
          code: flag.code,
        },
        select: { id: true },
      });
      if (duplicate) continue;

      await tx.conversationFlag.create({
        data: {
          workspaceId: params.workspaceId,
          conversationId: conversation.id,
          inboundMessageId: params.inboundMessageId,
          code: flag.code,
          label: flag.label,
          severity: flag.severity,
          status: 'OPEN',
          source: flag.source,
          confidence: flag.confidence,
          reason: flag.reason,
          evidenceQuote: flag.evidenceQuote,
          pausedAutomation: flag.pauseAutomation,
        },
      });
      flagsCreated++;
    }

    const isPassiveMode =
      template.replyMode === 'PASSIVE_FLAG_ONLY' || template.replyMode === 'MANUAL_ONLY';
    const nextPaused =
      isPassiveMode || conversation.automationPaused || engineResult.shouldPauseAutomation || hitAutoCap;
    const nextPausedReason = isPassiveMode
      ? 'Lead replied; Meta Business Suite / restaurant staff handle replies'
      : engineResult.shouldPauseAutomation
        ? `Flag raised: ${pauseReasons.join(', ')}`.slice(0, 280)
        : hitAutoCap
          ? `Max ${autoCap} automated messages reached; handed off to manual replies.`
          : conversation.automationPausedReason;

    const nextStatus =
      engineResult.flags.length > 0 || (nextPaused && !isPassiveMode)
        ? 'NEEDS_ATTENTION'
        : isPassiveMode
          ? 'OPEN'
          : conversation.status;

    const nextStage =
      conversation.stage === 'WON' || conversation.stage === 'OPTED_OUT'
        ? conversation.stage
        : engineResult.suggestedStage;

    await tx.salesConversation.update({
      where: { id: conversation.id },
      data: {
        stage: nextStage,
        status: nextStatus,
        automationPaused: nextPaused,
        automationPausedReason: nextPausedReason,
      },
    });

    await recomputeConversationFlagStats(tx, conversation.id);
  });

  let draftId: string | null = null;
  let autoSent = false;

  if (
    template.replyMode !== 'PASSIVE_FLAG_ONLY' &&
    template.replyMode !== 'MANUAL_ONLY' &&
    engineResult.replyText.length > 0 &&
    !hitAutoCap
  ) {
    await prisma.conversationDraftReply.updateMany({
      where: { conversationId: conversation.id, status: 'PENDING_APPROVAL' },
      data: { status: 'EXPIRED' },
    });

    const draft = await prisma.conversationDraftReply.create({
      data: {
        workspaceId: params.workspaceId,
        conversationId: conversation.id,
        inboundMessageId: params.inboundMessageId,
        templateId: template.id,
        suggestedStage: engineResult.suggestedStage,
        bodyText: engineResult.replyText,
        status: 'PENDING_APPROVAL',
        generationSource: engineResult.generationSource,
      },
    });
    draftId = draft.id;

    const decision = shouldAutoSendReply({
      replyMode: template.replyMode,
      conversationAutomationPaused: conversation.automationPaused,
      isOptOut: false,
      anyFlagPausesAutomation: engineResult.shouldPauseAutomation,
      autoReplyCount: effectiveAutoCount,
      maxAutoRepliesPerThread: autoCap,
      lastAutoReplyAt: conversation.lastAutoReplyAt,
      cooldownSeconds: template.autoReplyCooldownSeconds,
      lastInboundAt: params.receivedAt,
      replyBody: engineResult.replyText,
    });

    if (decision.allowed) {
      const idempotencyKey = `pipe-auto:${params.inboundMessageId}`;
      try {
        const sendResult = await sendTextReply({
          whatsappAccountId: params.whatsappAccountId,
          recipientPhone: params.fromPhoneE164,
          bodyText: engineResult.replyText,
          subscriberId: resolvedSubscriberId,
        });

        const sentAt = new Date();
        const reachedCapAfterSend = effectiveAutoCount + 1 >= autoCap;

        await prisma.$transaction(async (tx) => {
          const outbound = await tx.outboundMessage.create({
            data: {
              workspaceId: params.workspaceId,
              whatsappAccountId: params.whatsappAccountId,
              campaignId,
              conversationId: conversation.id,
              leadId: resolvedLeadId,
              subscriberId: resolvedSubscriberId,
              recipientPhoneE164: sendResult.recipientPhoneE164,
              channel: 'WHATSAPP_CLOUD_API',
              messageKind: 'SERVICE_REPLY',
              bodyText: engineResult.replyText,
              status: 'SENT',
              metaMessageId: sendResult.metaMessageId,
              idempotencyKey,
              sentAt,
            },
          });

          await tx.conversationDraftReply.update({
            where: { id: draft.id },
            data: {
              status: 'SENT',
              autoSent: true,
              sentOutboundMessageId: outbound.id,
              approvedAt: sentAt,
            },
          });

          await tx.salesConversation.update({
            where: { id: conversation.id },
            data: {
              autoReplyCount: { increment: 1 },
              lastAutoReplyAt: sentAt,
              lastOutboundAt: sentAt,
              lastMessagePreview: engineResult.replyText.replace(/\s+/g, ' ').slice(0, 160),
              automationPaused: reachedCapAfterSend || undefined,
              automationPausedReason: reachedCapAfterSend
                ? `Max ${autoCap} automated messages reached; handed off to manual replies.`
                : undefined,
              status:
                engineResult.flags.length > 0 || reachedCapAfterSend
                  ? 'NEEDS_ATTENTION'
                  : 'WAITING_CLIENT',
            },
          });

          await tx.auditLog.create({
            data: {
              workspaceId: params.workspaceId,
              action: 'pipeline.auto_reply_sent',
              targetType: 'SalesConversation',
              targetId: conversation.id,
              metadata: {
                audienceTrack: effectiveTrack,
                draftId: draft.id,
                outboundId: outbound.id,
                phoneMasked: maskPhoneForLog(params.fromPhoneE164),
                automatedCountAfter: effectiveAutoCount + 1,
                autoCap,
              },
            },
          });
        });
        autoSent = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 400) : 'Auto-send failed';
        await prisma.conversationDraftReply.update({
          where: { id: draft.id },
          data: { status: 'FAILED', errorMessage: msg },
        });
        console.warn(
          JSON.stringify({
            event: 'pipeline.auto_reply_failed',
            workspaceId: params.workspaceId,
            conversationId: conversation.id,
            error: msg,
          })
        );
      }
    }
  }

  if (engineResult.shouldNotifyAdmin && template.alertWebhookUrl && flagsCreated > 0) {
    await sendFlagAlertWebhook({
      webhookUrl: template.alertWebhookUrl,
      workspaceId: params.workspaceId,
      workspaceName: workspace.name,
      audienceTrack: effectiveTrack,
      conversationId: conversation.id,
      contactPhoneE164: params.fromPhoneE164,
      contactName: conversation.contactName,
      flags: engineResult.flags,
    });
  }

  return {
    ignoredUnknown: false,
    conversationId: conversation.id,
    audienceTrack: effectiveTrack,
    flagsCreated,
    draftId,
    autoSent,
  };
}

const META_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_ENROLL_BATCH = 500;
const ENROLL_CHUNK_SIZE = 100;

export async function sendConversationReply(params: {
  workspaceId: string;
  conversationId: string;
  actorUserId: string;
  bodyText: string;
  draftId: string | null;
  nextStage: PipelineStageValue | null;
  templateId?: string | null;
  templateBodyVariables?: string[];
}) {
  const conversation = await prisma.salesConversation.findFirst({
    where: { id: params.conversationId, workspaceId: params.workspaceId },
  });

  if (!conversation) {
    throw new Error('Conversation not found');
  }

  if (params.draftId) {
    const draft = await prisma.conversationDraftReply.findFirst({
      where: {
        id: params.draftId,
        conversationId: conversation.id,
        workspaceId: params.workspaceId,
      },
      select: { id: true },
    });
    if (!draft) {
      throw new Error('Draft reply not found for this conversation');
    }
  }

  let accountId = conversation.whatsappAccountId;
  if (!accountId) {
    const fallbackAccount = await prisma.whatsAppAccount.findFirst({
      where: { workspaceId: params.workspaceId, status: 'CONNECTED' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    accountId = fallbackAccount?.id ?? null;
  }

  if (!accountId) {
    throw new Error('No connected WhatsApp account available for this workspace');
  }

  const sanitizedBody = params.bodyText.trim();
  const templateId = params.templateId?.trim() || null;
  if (!sanitizedBody && !templateId) {
    throw new Error('Reply text or an approved template is required');
  }

  let sendResult: { metaMessageId: string; recipientPhoneE164: string };
  let storedBodyText = sanitizedBody;
  let storedTemplateParams: Prisma.InputJsonValue | undefined;

  if (templateId) {
    const tpl = await prisma.messageTemplate.findFirst({
      where: {
        id: templateId,
        workspaceId: params.workspaceId,
        whatsappAccountId: accountId,
        status: 'APPROVED',
      },
      select: { id: true, name: true, bodyText: true },
    });
    if (!tpl) {
      throw new WhatsAppSendError('Selected Meta template not found or not APPROVED for this account', {
        retryable: false,
        httpStatus: 422,
      });
    }
    const vars =
      Array.isArray(params.templateBodyVariables) && params.templateBodyVariables.length > 0
        ? params.templateBodyVariables
        : [conversation.contactName || 'there', sanitizedBody || tpl.bodyText].filter(Boolean);

    sendResult = await sendTemplateMessage({
      whatsappAccountId: accountId,
      recipientPhone: conversation.contactPhoneE164,
      templateId: tpl.id,
      messageKind: 'SERVICE_REPLY',
      subscriberId: conversation.subscriberId,
      bodyVariables: vars,
    });
    storedBodyText = sanitizedBody || tpl.bodyText;
    storedTemplateParams = { bodyVariables: vars };
  } else {
    const lastInboundMs = conversation.lastInboundAt ? conversation.lastInboundAt.getTime() : 0;
    const withinWindow = lastInboundMs > 0 && Date.now() - lastInboundMs < META_SERVICE_WINDOW_MS;
    if (!withinWindow) {
      throw new WhatsAppSendError(
        'The 24-hour Meta customer service window has expired for this contact. Please select an approved Meta template to re-open the conversation.',
        {
          retryable: false,
          httpStatus: 422,
          metaErrorCode: 131047,
        }
      );
    }

    sendResult = await sendTextReply({
      whatsappAccountId: accountId,
      recipientPhone: conversation.contactPhoneE164,
      bodyText: sanitizedBody,
      subscriberId: conversation.subscriberId,
    });
  }

  const sentAt = new Date();
  const idempotencyKey = `pipe-manual:${conversation.id}:${sentAt.getTime()}:${crypto.randomBytes(4).toString('hex')}`;

  const result = await prisma.$transaction(async (tx) => {
    const outbound = await tx.outboundMessage.create({
      data: {
        workspaceId: params.workspaceId,
        whatsappAccountId: accountId,
        campaignId: conversation.campaignId,
        conversationId: conversation.id,
        leadId: conversation.leadId,
        subscriberId: conversation.subscriberId,
        templateId,
        recipientPhoneE164: sendResult.recipientPhoneE164,
        channel: 'WHATSAPP_CLOUD_API',
        messageKind: 'SERVICE_REPLY',
        bodyText: storedBodyText,
        ...(storedTemplateParams ? { templateParams: storedTemplateParams } : {}),
        status: 'SENT',
        metaMessageId: sendResult.metaMessageId,
        idempotencyKey,
        approvedByUserId: params.actorUserId,
        approvedAt: sentAt,
        sentAt,
      },
    });

    if (params.draftId) {
      await tx.conversationDraftReply.update({
        where: { id: params.draftId },
        data: {
          bodyText: storedBodyText,
          status: 'SENT',
          autoSent: false,
          sentOutboundMessageId: outbound.id,
          approvedByUserId: params.actorUserId,
          approvedAt: sentAt,
        },
      });
    } else {
      await tx.conversationDraftReply.updateMany({
        where: { conversationId: conversation.id, status: 'PENDING_APPROVAL' },
        data: { status: 'EXPIRED' },
      });
    }

    const updatedConversation = await tx.salesConversation.update({
      where: { id: conversation.id },
      data: {
        whatsappAccountId: accountId,
        lastOutboundAt: sentAt,
        lastMessagePreview: storedBodyText.replace(/\s+/g, ' ').slice(0, 160),
        unreadCount: 0,
        status: 'WAITING_CLIENT',
        ...(params.nextStage ? { stage: params.nextStage } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: params.workspaceId,
        actorUserId: params.actorUserId,
        action: params.draftId ? 'pipeline.draft_approved_and_sent' : 'pipeline.manual_reply_sent',
        targetType: 'SalesConversation',
        targetId: conversation.id,
        metadata: {
          outboundId: outbound.id,
          draftId: params.draftId,
          templateId,
          phoneMasked: maskPhoneForLog(conversation.contactPhoneE164),
        },
      },
    });

    return { outbound, conversation: updatedConversation };
  });

  return result;
}

// =============================================================================
// Outbound 3-Touch Invitation Sequence Enrollment & Follow-Up Scheduler
// =============================================================================

export interface EnrollSequenceSummary {
  campaignId: string;
  campaignName: string;
  accountPhone: string;
  metaTemplateName: string;
  enrolledCount: number;
  skippedAlreadyEnrolled: number;
  skippedSuppressed: number;
  skippedReplied: number;
  skippedInvalidPhone: number;
  truncated: boolean;
}

export async function enrollCampaignIntoOutboundSequence(params: {
  workspaceId: string;
  actorUserId: string;
  campaignId: string;
  audienceTrack: 'B2B_BUSINESS' | 'VIP_NFC_DINER' | 'BOTH';
  metaTemplateId: string;
  whatsappAccountId: string | null;
  maxTouches: number;
}): Promise<EnrollSequenceSummary> {
  const [workspace, campaign] = await Promise.all([
    prisma.clientWorkspace.findUnique({
      where: { id: params.workspaceId },
      select: { id: true, name: true, slug: true, countryCode: true, defaultPerkTitle: true, isActive: true },
    }),
    prisma.campaign.findFirst({
      where: { id: params.campaignId, workspaceId: params.workspaceId },
      select: { id: true, name: true, productName: true, ctaLink: true, createdAt: true },
    }),
  ]);

  if (!workspace || !workspace.isActive) {
    throw new Error('Workspace is not active');
  }
  if (!campaign) {
    throw new Error('Campaign not found in this workspace');
  }

  const metaTemplate = await prisma.messageTemplate.findFirst({
    where: {
      id: params.metaTemplateId,
      workspaceId: workspace.id,
      status: 'APPROVED',
      ...(params.whatsappAccountId ? { whatsappAccountId: params.whatsappAccountId } : {}),
    },
    include: {
      whatsappAccount: {
        select: { id: true, displayPhoneNumber: true, status: true, purpose: true },
      },
    },
  });

  if (!metaTemplate) {
    throw new Error('Selected Meta message template not found or not APPROVED');
  }
  if (metaTemplate.whatsappAccount.status !== 'CONNECTED') {
    throw new Error(`WhatsApp account ${metaTemplate.whatsappAccount.displayPhoneNumber} is not CONNECTED`);
  }

  const [templates, suppressions, existingSeqs, inboundContacts] = await Promise.all([
    getWorkspaceTemplates(workspace.id),
    prisma.suppressionEntry.findMany({
      where: { OR: [{ workspaceId: null }, { workspaceId: workspace.id }] },
      select: { phoneE164: true },
    }),
    prisma.outboundSequence.findMany({
      where: { workspaceId: workspace.id, campaignId: campaign.id },
      select: { contactPhoneE164: true },
    }),
    // Scope reply exclusion to messages received since this campaign was created so
    // contacts who interacted months ago on an older campaign are not permanently excluded.
    prisma.inboundMessage.findMany({
      where: {
        workspaceId: workspace.id,
        receivedAt: { gte: campaign.createdAt },
      },
      select: { fromPhoneE164: true },
      distinct: ['fromPhoneE164'],
    }),
  ]);

  const suppressedSet = new Set(suppressions.map((s) => s.phoneE164));
  const enrolledPhoneSet = new Set(existingSeqs.map((s) => s.contactPhoneE164));
  const repliedSet = new Set(inboundContacts.map((m) => m.fromPhoneE164));

  const appUrl =
    process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') || 'https://app.creatvatestudio.co.zw';
  const ctaLink = campaign.ctaLink || `${appUrl}/c/${workspace.slug}`;
  const offer = campaign.productName || workspace.defaultPerkTitle || 'our latest invite';
  const cappedTouches = Math.min(MAX_ALLOWED_AUTO_MESSAGES, Math.max(1, params.maxTouches));
  const now = new Date();

  interface Candidate {
    audienceTrack: PipelineAudienceTrackValue;
    phoneE164: string;
    contactName: string;
    leadId: string | null;
    subscriberId: string | null;
    variables: Record<string, string>;
  }

  const candidates: Candidate[] = [];
  const batchSeenPhones = new Set<string>();
  let skippedInvalidPhone = 0;
  let truncated = false;

  if (params.audienceTrack === 'B2B_BUSINESS' || params.audienceTrack === 'BOTH') {
    const leads = await prisma.lead.findMany({
      where: { campaignId: campaign.id },
      include: { business: { select: { name: true, phone: true, category: true } } },
      take: MAX_ENROLL_BATCH + 1,
    });
    if (leads.length > MAX_ENROLL_BATCH) {
      truncated = true;
      leads.length = MAX_ENROLL_BATCH;
    }
    for (const lead of leads) {
      const normalized = tryNormalizePhoneToE164(
        lead.business?.phone ?? '',
        workspace.countryCode || 'ZW'
      );
      if (!normalized) {
        skippedInvalidPhone++;
        continue;
      }
      if (batchSeenPhones.has(normalized)) continue;
      batchSeenPhones.add(normalized);
      const businessName = lead.business?.name?.trim() || 'Team';
      candidates.push({
        audienceTrack: 'B2B_BUSINESS',
        phoneE164: normalized,
        contactName: businessName,
        leadId: lead.id,
        subscriberId: null,
        variables: {
          contactName: businessName,
          firstName: businessName,
          businessName,
          venueName: workspace.name,
          campaignName: campaign.name,
          offer,
          ctaLink,
          industry: lead.industry || lead.business?.category || '',
          painPoint: lead.painPoint || '',
        },
      });
    }
  }

  if (params.audienceTrack === 'VIP_NFC_DINER' || params.audienceTrack === 'BOTH') {
    const subscribers = await prisma.subscriber.findMany({
      where: { workspaceId: workspace.id, consentStatus: 'OPTED_IN' },
      include: {
        vouchers: {
          where: { status: 'ISSUED' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { code: true, title: true },
        },
      },
      take: MAX_ENROLL_BATCH + 1,
    });
    if (subscribers.length > MAX_ENROLL_BATCH) {
      truncated = true;
      subscribers.length = MAX_ENROLL_BATCH;
    }
    for (const sub of subscribers) {
      if (batchSeenPhones.has(sub.phoneE164)) continue;
      batchSeenPhones.add(sub.phoneE164);
      const firstName = sub.firstName?.trim() || sub.fullName?.trim() || 'VIP Guest';
      candidates.push({
        audienceTrack: 'VIP_NFC_DINER',
        phoneE164: sub.phoneE164,
        contactName: sub.fullName?.trim() || firstName,
        leadId: null,
        subscriberId: sub.id,
        variables: {
          contactName: sub.fullName?.trim() || firstName,
          firstName,
          businessName: firstName,
          venueName: workspace.name,
          campaignName: campaign.name,
          offer: sub.vouchers[0]?.title || offer,
          ctaLink,
          favoriteDishes: sub.favoriteDishes.join(', '),
          voucherCode: sub.vouchers[0]?.code || '',
        },
      });
    }
  }

  let enrolledCount = 0;
  let skippedAlreadyEnrolled = 0;
  let skippedSuppressed = 0;
  let skippedReplied = 0;

  interface PreparedEnrollment {
    seqId: string;
    sequenceData: Prisma.OutboundSequenceCreateManyInput;
    messageData: Prisma.OutboundMessageCreateManyInput;
  }

  const toEnroll: PreparedEnrollment[] = [];

  for (const c of candidates) {
    if (suppressedSet.has(c.phoneE164)) {
      skippedSuppressed++;
      continue;
    }
    if (enrolledPhoneSet.has(c.phoneE164)) {
      skippedAlreadyEnrolled++;
      continue;
    }
    if (repliedSet.has(c.phoneE164)) {
      skippedReplied++;
      continue;
    }

    const trackTemplate = templates[c.audienceTrack];
    const renderedTouch1 = renderOutboundTouchMessage({
      template: trackTemplate,
      touchNumber: 1,
      variables: c.variables,
    });

    const bodyVariables = buildOutboundMetaBodyVariables({
      metaTemplateBodyText: metaTemplate.bodyText,
      contactName: c.contactName,
      renderedMessage: renderedTouch1,
      campaignName: campaign.name,
      offer: c.variables.offer || offer,
      ctaLink,
    });

    const messageKind =
      c.audienceTrack === 'VIP_NFC_DINER' ? 'VIP_BROADCAST' : 'B2B_GROUP_INVITE';
    const seqId = `seq_${crypto.randomUUID().replace(/-/g, '')}`;

    toEnroll.push({
      seqId,
      sequenceData: {
        id: seqId,
        workspaceId: workspace.id,
        campaignId: campaign.id,
        whatsappAccountId: metaTemplate.whatsappAccount.id,
        metaTemplateId: metaTemplate.id,
        audienceTrack: c.audienceTrack,
        leadId: c.leadId,
        subscriberId: c.subscriberId,
        contactPhoneE164: c.phoneE164,
        contactName: c.contactName,
        status: 'ACTIVE',
        maxTouches: cappedTouches,
        touchesSent: 0,
        nextTouchNumber: 1,
        nextTouchDueAt: null,
      },
      messageData: {
        workspaceId: workspace.id,
        whatsappAccountId: metaTemplate.whatsappAccount.id,
        campaignId: campaign.id,
        leadId: c.leadId,
        subscriberId: c.subscriberId,
        templateId: metaTemplate.id,
        sequenceId: seqId,
        sequenceTouchNumber: 1,
        recipientPhoneE164: c.phoneE164,
        channel: 'WHATSAPP_CLOUD_API',
        messageKind,
        bodyText: renderedTouch1,
        templateParams: { bodyVariables },
        status: 'QUEUED',
        idempotencyKey: `seq:${seqId}:t1`,
        scheduledAt: now,
      },
    });
    enrolledPhoneSet.add(c.phoneE164);
  }

  // Batch insert sequences + Touch 1 outbound messages in chunked transactions
  // (avoids 1,000+ sequential round-trips and stays safely within Vercel timeout budgets).
  for (let i = 0; i < toEnroll.length; i += ENROLL_CHUNK_SIZE) {
    const chunk = toEnroll.slice(i, i + ENROLL_CHUNK_SIZE);
    const chunkSeqIds = chunk.map((item) => item.seqId);

    const insertedCount = await prisma.$transaction(async (tx) => {
      await tx.outboundSequence.createMany({
        data: chunk.map((item) => item.sequenceData),
        skipDuplicates: true,
      });

      const insertedSeqs = await tx.outboundSequence.findMany({
        where: { id: { in: chunkSeqIds } },
        select: { id: true },
      });
      const insertedIdSet = new Set(insertedSeqs.map((s) => s.id));

      if (insertedIdSet.size > 0) {
        await tx.outboundMessage.createMany({
          data: chunk
            .filter((item) => insertedIdSet.has(item.seqId))
            .map((item) => item.messageData),
          skipDuplicates: true,
        });
      }

      return insertedIdSet.size;
    });

    enrolledCount += insertedCount;
    skippedAlreadyEnrolled += chunk.length - insertedCount;
  }

  await prisma.auditLog.create({
    data: {
      workspaceId: workspace.id,
      actorUserId: params.actorUserId,
      action: 'pipeline.sequence_enrolled',
      targetType: 'Campaign',
      targetId: campaign.id,
      metadata: {
        audienceTrack: params.audienceTrack,
        metaTemplateName: metaTemplate.name,
        maxTouches: cappedTouches,
        enrolledCount,
        skippedAlreadyEnrolled,
        skippedSuppressed,
        skippedReplied,
        skippedInvalidPhone,
        truncated,
      },
    },
  });

  return {
    campaignId: campaign.id,
    campaignName: campaign.name,
    accountPhone: metaTemplate.whatsappAccount.displayPhoneNumber,
    metaTemplateName: metaTemplate.name,
    enrolledCount,
    skippedAlreadyEnrolled,
    skippedSuppressed,
    skippedReplied,
    skippedInvalidPhone,
    truncated,
  };
}

/**
 * Finds ACTIVE sequences whose Touch 2 or Touch 3 follow-up is now due,
 * verifies they have NOT replied and are NOT suppressed, and enqueues the next touch.
 */
export async function enqueueDueSequenceFollowUps(now: Date = new Date()): Promise<{
  checked: number;
  enqueued: number;
  stoppedReplied: number;
  stoppedSuppressed: number;
}> {
  const stats = { checked: 0, enqueued: 0, stoppedReplied: 0, stoppedSuppressed: 0 };

  const due = await prisma.outboundSequence.findMany({
    where: {
      status: 'ACTIVE',
      nextTouchDueAt: { lte: now },
      nextTouchNumber: { gte: 2 },
    },
    orderBy: { nextTouchDueAt: 'asc' },
    take: 50,
    include: {
      workspace: { select: { id: true, name: true, slug: true, defaultPerkTitle: true, isActive: true } },
      campaign: { select: { id: true, name: true, productName: true, ctaLink: true } },
      metaTemplate: { select: { id: true, bodyText: true, status: true } },
      whatsappAccount: { select: { id: true, status: true } },
      lead: { select: { id: true, industry: true, painPoint: true, business: { select: { name: true, category: true } } } },
      subscriber: {
        select: {
          id: true,
          firstName: true,
          fullName: true,
          consentStatus: true,
          favoriteDishes: true,
          vouchers: {
            where: { status: 'ISSUED' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { code: true, title: true },
          },
        },
      },
    },
  });

  stats.checked = due.length;
  const appUrl =
    process.env.FRONTEND_URL?.trim().replace(/\/+$/, '') || 'https://app.creatvatestudio.co.zw';

  for (const seq of due) {
    if (!seq.workspace.isActive) continue;
    if (seq.touchesSent >= seq.maxTouches) {
      await prisma.outboundSequence.update({
        where: { id: seq.id },
        data: { status: 'COMPLETED', nextTouchDueAt: null, stopReason: 'Completed max outbound touches' },
      });
      continue;
    }

    const [suppressed, inboundReply] = await Promise.all([
      prisma.suppressionEntry.findFirst({
        where: {
          phoneE164: seq.contactPhoneE164,
          OR: [{ workspaceId: null }, { workspaceId: seq.workspaceId }],
        },
        select: { id: true },
      }),
      prisma.inboundMessage.findFirst({
        where: {
          workspaceId: seq.workspaceId,
          fromPhoneE164: seq.contactPhoneE164,
          receivedAt: { gte: seq.createdAt },
        },
        select: { id: true },
      }),
    ]);

    if (suppressed) {
      await prisma.outboundSequence.update({
        where: { id: seq.id },
        data: {
          status: 'OPTED_OUT',
          nextTouchDueAt: null,
          stoppedAt: now,
          stopReason: 'Recipient is on suppression list',
        },
      });
      stats.stoppedSuppressed++;
      continue;
    }

    if (inboundReply) {
      await prisma.outboundSequence.update({
        where: { id: seq.id },
        data: {
          status: 'REPLIED_HANDED_OFF',
          nextTouchDueAt: null,
          stoppedAt: now,
          stopReason: 'Lead replied; handed off to Meta Business Suite / restaurant staff',
        },
      });
      stats.stoppedReplied++;
      continue;
    }

    if (
      seq.audienceTrack === 'VIP_NFC_DINER' &&
      seq.subscriber &&
      seq.subscriber.consentStatus !== 'OPTED_IN'
    ) {
      await prisma.outboundSequence.update({
        where: { id: seq.id },
        data: {
          status: 'OPTED_OUT',
          nextTouchDueAt: null,
          stoppedAt: now,
          stopReason: 'Subscriber no longer OPTED_IN',
        },
      });
      stats.stoppedSuppressed++;
      continue;
    }

    if (
      !seq.whatsappAccount ||
      seq.whatsappAccount.status !== 'CONNECTED' ||
      !seq.metaTemplate ||
      seq.metaTemplate.status !== 'APPROVED'
    ) {
      continue;
    }

    const track = seq.audienceTrack as PipelineAudienceTrackValue;
    const trackTemplate = await getOrDefaultWorkspaceTemplate(seq.workspaceId, track);
    const contactName =
      seq.contactName ||
      seq.subscriber?.fullName ||
      seq.subscriber?.firstName ||
      seq.lead?.business?.name ||
      'there';
    const firstName = seq.subscriber?.firstName || contactName.split(/\s+/)[0] || 'there';
    const ctaLink = seq.campaign.ctaLink || `${appUrl}/c/${seq.workspace.slug}`;
    const offer =
      seq.campaign.productName ||
      seq.subscriber?.vouchers?.[0]?.title ||
      seq.workspace.defaultPerkTitle ||
      'our latest invite';

    const rendered = renderOutboundTouchMessage({
      template: trackTemplate,
      touchNumber: seq.nextTouchNumber,
      variables: {
        contactName,
        firstName,
        businessName: seq.lead?.business?.name || contactName,
        venueName: seq.workspace.name,
        campaignName: seq.campaign.name,
        offer,
        ctaLink,
        industry: seq.lead?.industry || seq.lead?.business?.category || '',
        painPoint: seq.lead?.painPoint || '',
        favoriteDishes: seq.subscriber?.favoriteDishes?.join(', ') || '',
        voucherCode: seq.subscriber?.vouchers?.[0]?.code || '',
      },
    });

    const bodyVariables = buildOutboundMetaBodyVariables({
      metaTemplateBodyText: seq.metaTemplate.bodyText,
      contactName,
      renderedMessage: rendered,
      campaignName: seq.campaign.name,
      offer,
      ctaLink,
    });

    const idempotencyKey = `seq:${seq.id}:t${seq.nextTouchNumber}`;
    const messageKind = track === 'VIP_NFC_DINER' ? 'VIP_BROADCAST' : 'B2B_GROUP_INVITE';

    try {
      await prisma.$transaction(async (tx) => {
        // Clear nextTouchDueAt atomically while queued so another tick cannot double-enqueue.
        const claimed = await tx.outboundSequence.updateMany({
          where: { id: seq.id, status: 'ACTIVE', nextTouchDueAt: { lte: now } },
          data: { nextTouchDueAt: null },
        });
        if (claimed.count !== 1) return;

        await tx.outboundMessage.upsert({
          where: { idempotencyKey },
          update: {},
          create: {
            workspaceId: seq.workspaceId,
            whatsappAccountId: seq.whatsappAccount!.id,
            campaignId: seq.campaignId,
            leadId: seq.leadId,
            subscriberId: seq.subscriberId,
            templateId: seq.metaTemplate!.id,
            sequenceId: seq.id,
            sequenceTouchNumber: seq.nextTouchNumber,
            recipientPhoneE164: seq.contactPhoneE164,
            channel: 'WHATSAPP_CLOUD_API',
            messageKind,
            bodyText: rendered,
            templateParams: { bodyVariables },
            status: 'QUEUED',
            idempotencyKey,
            scheduledAt: now,
          },
        });
        stats.enqueued++;
      });
    } catch (err) {
      console.warn(
        JSON.stringify({
          event: 'pipeline.followup_enqueue_failed',
          sequenceId: seq.id,
          error: err instanceof Error ? err.message.slice(0, 200) : 'Unknown error',
        })
      );
    }
  }

  return stats;
}
