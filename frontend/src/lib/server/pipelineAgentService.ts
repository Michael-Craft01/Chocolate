import OpenAI from 'openai';
import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from '@/lib/prisma';
import { maskPhoneForLog, tryNormalizePhoneToE164 } from './phone';
import {
  buildDefaultPipelineTemplate,
  buildPipelineAgentPrompts,
  computeHighestSeverity,
  DEFAULT_END_EMOJI_BY_TRACK,
  enforceBoldShortStyle,
  evaluateDeterministicFlagRules,
  extractPipelineAiJson,
  MAX_ALLOWED_AUTO_MESSAGES,
  mergeAndDeduplicateFlags,
  normalizeStoredFlagRules,
  normalizeStoredStageDefinitions,
  renderCustomTemplate,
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
import { sendTextReply } from './whatsappCloudService';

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
  replyMode: 'DRAFT_ONLY' | 'AUTO_SEND_UNFLAGGED' | 'MANUAL_ONLY';
  systemInstructions: string;
  templateBody: string;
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
  const [workspace, waAccount, lastOutbound, existingConv] = await Promise.all([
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
  ]);

  if (!workspace) {
    throw new Error(`Workspace ${params.workspaceId} not found`);
  }

  let resolvedLeadId = params.leadId ?? lastOutbound?.leadId ?? existingConv?.leadId ?? null;
  const resolvedSubscriberId =
    params.subscriberId ?? lastOutbound?.subscriberId ?? existingConv?.subscriberId ?? null;

  if (!resolvedLeadId && !resolvedSubscriberId && !lastOutbound) {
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
    existingTrack: existingConv ? (existingConv.audienceTrack as PipelineAudienceTrackValue) : null,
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

    const nextPaused = conversation.automationPaused || engineResult.shouldPauseAutomation || hitAutoCap;
    const nextPausedReason = engineResult.shouldPauseAutomation
      ? `Flag raised: ${pauseReasons.join(', ')}`.slice(0, 280)
      : hitAutoCap
        ? `Max ${autoCap} automated messages reached; handed off to manual replies.`
        : conversation.automationPausedReason;

    const nextStatus =
      engineResult.flags.length > 0 || nextPaused ? 'NEEDS_ATTENTION' : conversation.status;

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

  if (template.replyMode !== 'MANUAL_ONLY' && engineResult.replyText.length > 0 && !hitAutoCap) {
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

export async function sendConversationReply(params: {
  workspaceId: string;
  conversationId: string;
  actorUserId: string;
  bodyText: string;
  draftId: string | null;
  nextStage: PipelineStageValue | null;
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
  if (!sanitizedBody) {
    throw new Error('Reply text cannot be empty');
  }

  const sendResult = await sendTextReply({
    whatsappAccountId: accountId,
    recipientPhone: conversation.contactPhoneE164,
    bodyText: sanitizedBody,
    subscriberId: conversation.subscriberId,
  });

  const sentAt = new Date();
  const idempotencyKey = `pipe-manual:${conversation.id}:${sentAt.getTime()}:${Math.random().toString(36).slice(2, 8)}`;

  const result = await prisma.$transaction(async (tx) => {
    const outbound = await tx.outboundMessage.create({
      data: {
        workspaceId: params.workspaceId,
        whatsappAccountId: accountId,
        campaignId: conversation.campaignId,
        conversationId: conversation.id,
        leadId: conversation.leadId,
        subscriberId: conversation.subscriberId,
        recipientPhoneE164: sendResult.recipientPhoneE164,
        channel: 'WHATSAPP_CLOUD_API',
        messageKind: 'SERVICE_REPLY',
        bodyText: sanitizedBody,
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
          bodyText: sanitizedBody,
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
        lastMessagePreview: sanitizedBody.replace(/\s+/g, ' ').slice(0, 160),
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
          phoneMasked: maskPhoneForLog(conversation.contactPhoneE164),
        },
      },
    });

    return { outbound, conversation: updatedConversation };
  });

  return result;
}
