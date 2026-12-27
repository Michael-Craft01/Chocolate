import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl, readJsonObject } from '@/lib/server/http';
import {
  getOrDefaultWorkspaceTemplate,
  runTemplateAndFlagEngine,
} from '@/lib/server/pipelineAgentService';
import {
  inspectReplyStyle,
  renderOutboundTouchMessage,
  shouldAutoSendReply,
  validateSimulateInput,
  type PipelineTemplateConfig,
} from '@/lib/server/pipelineHelpers';
import { isOptOutKeyword } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const parsedBody = await readJsonObject(req, 128 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateSimulateInput(parsedBody.data, authorized.countryCode || 'ZW');
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const track = validated.data.audienceTrack;
    const optOutDetected = isOptOutKeyword(validated.data.sampleMessage);
    const [savedTemplate, activeCampaign] = await Promise.all([
      getOrDefaultWorkspaceTemplate(authorized.id, track),
      prisma.campaign.findFirst({
        where: {
          workspaceId: authorized.id,
          status: 'ACTIVE',
          ...(track === 'VIP_NFC_DINER'
            ? { audienceSource: { in: ['VIP_ONLY', 'BOTH'] } }
            : { audienceSource: { in: ['DISCOVERY_ONLY', 'BOTH'] } }),
        },
        orderBy: { updatedAt: 'desc' },
        select: { name: true, productName: true, ctaLink: true },
      }),
    ]);

    const effectiveTemplate: PipelineTemplateConfig = validated.data.templateOverride
      ? {
          id: savedTemplate.id,
          workspaceId: authorized.id,
          ...validated.data.templateOverride,
        }
      : savedTemplate;

    const ctaLink = activeCampaign?.ctaLink || `${getFrontendBaseUrl(req)}/c/${authorized.slug}`;
    const campaignName =
      validated.data.campaignName || activeCampaign?.name || `${authorized.name} Campaign`;
    const offer =
      activeCampaign?.productName || authorized.defaultPerkTitle || 'our latest invitation';

    const touchVariables = {
      contactName: validated.data.contactName,
      firstName: validated.data.contactName.split(/\s+/)[0] || validated.data.contactName,
      venueName: authorized.name,
      businessName: validated.data.businessName,
      campaignName,
      offer,
      ctaLink,
      favoriteDishes: validated.data.favoriteDishes,
      voucherCode: validated.data.voucherCode,
    };

    const outboundPreview = [1, 2, 3].map((touchNumber) => {
      const text = renderOutboundTouchMessage({
        template: effectiveTemplate,
        touchNumber,
        variables: touchVariables,
      });
      const delayLabel =
        touchNumber === 1
          ? 'Day 0 (Enrollment)'
          : touchNumber === 2
            ? `+${effectiveTemplate.touch2DelayDays}d if no reply`
            : `+${effectiveTemplate.touch3DelayDays}d after Touch 2 (Final)`;
      return {
        touchNumber,
        delayLabel,
        text,
        styleChecks: inspectReplyStyle(text),
      };
    });

    if (optOutDetected) {
      return NextResponse.json({
        audienceTrack: track,
        optOutDetected: true,
        flags: [],
        highestSeverity: null,
        shouldPauseAutomation: true,
        shouldNotifyAdmin: false,
        suggestedStage: 'OPTED_OUT',
        replyText: '',
        generationSource: 'OPT_OUT_GUARD',
        summary: 'STOP / opt-out keyword detected: sequence canceled, contact suppressed, zero replies sent.',
        aiUsed: false,
        aiError: null,
        styleChecks: null,
        outboundPreview,
        autoSendDecision: {
          allowed: false,
          reasons: ['Contact opted out (STOP).'],
        },
      });
    }

    const result = await runTemplateAndFlagEngine({
      template: effectiveTemplate,
      currentStage: validated.data.currentStage,
      contactName: validated.data.contactName,
      firstName: validated.data.contactName.split(/\s+/)[0] || validated.data.contactName,
      contactType: track === 'B2B_BUSINESS' ? 'B2B_LEAD' : 'VIP_DINER',
      venueName: authorized.name,
      businessName: validated.data.businessName,
      campaignName,
      offer,
      ctaLink,
      favoriteDishes: validated.data.favoriteDishes,
      voucherCode: validated.data.voucherCode,
      recentHistory: [],
      messageText: validated.data.sampleMessage,
    });

    const autoSendDecision = shouldAutoSendReply({
      replyMode: effectiveTemplate.replyMode,
      conversationAutomationPaused: false,
      isOptOut: false,
      anyFlagPausesAutomation: result.shouldPauseAutomation,
      autoReplyCount: 0,
      maxAutoRepliesPerThread: effectiveTemplate.maxAutoRepliesPerThread,
      lastAutoReplyAt: null,
      cooldownSeconds: effectiveTemplate.autoReplyCooldownSeconds,
      lastInboundAt: new Date(),
      replyBody: result.replyText,
    });

    return NextResponse.json({
      audienceTrack: track,
      optOutDetected: false,
      ...result,
      styleChecks: inspectReplyStyle(result.replyText),
      outboundPreview,
      autoSendDecision,
    });
  } catch (err) {
    console.error('POST pipeline simulate failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Simulation failed' }, { status: 500 });
  }
}
