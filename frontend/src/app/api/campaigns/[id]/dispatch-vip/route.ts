import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  buildDishHook,
  renderVipCampaignMessage,
  splitCampaignOfferCopy,
} from '@/lib/campaignMessages';
import { requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { alignTemplateBodyVariables } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Queues personalized WhatsApp VIP outreach messages for all opted-in, non-suppressed
 * NFC/QR subscribers in the campaign's linked ClientWorkspace.
 * Uses each guest's name and favourite dishes captured on /c/[code].
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id } = await params;

  let requestedTemplateId: string | null = null;
  const contentLength = Number(req.headers.get('content-length') || '0');
  if (contentLength > 0) {
    const bodyRes = await readJsonObject(req);
    if (bodyRes.error === null && typeof bodyRes.data.templateId === 'string') {
      requestedTemplateId = bodyRes.data.templateId.trim() || null;
    }
  }

  try {
    const campaign = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
      include: {
        workspace: { select: { id: true, name: true, isActive: true } },
      },
    });

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }
    if (!campaign.workspaceId || !campaign.workspace) {
      return NextResponse.json(
        { error: 'Link a client workspace to this campaign before queuing VIP outreach.' },
        { status: 400 }
      );
    }
    if (!campaign.workspace.isActive) {
      return NextResponse.json(
        { error: 'Linked client workspace is paused/inactive. Reactivate it before queuing VIP outreach.' },
        { status: 400 }
      );
    }
    if (campaign.audienceSource === 'DISCOVERY_ONLY') {
      return NextResponse.json(
        { error: 'Set campaign audience to VIP Club or New Leads + VIP Club first.' },
        { status: 400 }
      );
    }

    const [subscribers, suppressions, accounts] = await Promise.all([
      prisma.subscriber.findMany({
        where: { workspaceId: campaign.workspaceId, consentStatus: 'OPTED_IN' },
        select: {
          id: true,
          firstName: true,
          fullName: true,
          phoneE164: true,
          favoriteDishes: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.suppressionEntry.findMany({
        where: { OR: [{ workspaceId: null }, { workspaceId: campaign.workspaceId }] },
        select: { phoneE164: true },
      }),
      prisma.whatsAppAccount.findMany({
        where: {
          workspaceId: campaign.workspaceId,
          status: 'CONNECTED',
          purpose: { in: ['VIP_BROADCAST', 'OUTREACH_B2B'] },
        },
        select: { id: true, purpose: true },
      }),
    ]);

    const suppressedPhones = new Set(suppressions.map((s) => s.phoneE164));
    const vipAccount =
      accounts.find((a) => a.purpose === 'VIP_BROADCAST') ||
      accounts.find((a) => a.purpose === 'OUTREACH_B2B') ||
      null;

    const template = vipAccount
      ? await prisma.messageTemplate.findFirst({
          where: {
            workspaceId: campaign.workspaceId,
            whatsappAccountId: vipAccount.id,
            status: 'APPROVED',
            ...(requestedTemplateId ? { id: requestedTemplateId } : {}),
          },
          orderBy: { lastSyncedAt: 'desc' },
          select: { id: true, bodyText: true },
        })
      : null;

    const idempotencyKeys = subscribers.map((s) => `campaign_vip:${campaign.id}:${s.id}`);
    const existingMessages = idempotencyKeys.length
      ? await prisma.outboundMessage.findMany({
          where: { idempotencyKey: { in: idempotencyKeys } },
          select: { idempotencyKey: true },
        })
      : [];
    const existingKeySet = new Set(existingMessages.map((m) => m.idempotencyKey));

    let queuedCount = 0;
    let pendingApprovalCount = 0;
    let alreadyQueuedCount = 0;
    let skippedSuppressedCount = 0;

    const now = new Date();
    const toCreate: Array<{
      workspaceId: string;
      whatsappAccountId: string | null;
      campaignId: string;
      subscriberId: string;
      templateId: string | null;
      recipientPhoneE164: string;
      channel: 'WHATSAPP_CLOUD_API';
      messageKind: 'VIP_BROADCAST';
      bodyText: string;
      templateParams: { bodyVariables: string[] };
      status: 'QUEUED' | 'PENDING_APPROVAL';
      idempotencyKey: string;
      scheduledAt: Date;
    }> = [];

    const { b2bOffer, vipMessage } = splitCampaignOfferCopy(campaign.productDescription);
    const effectiveVipCopy = vipMessage || b2bOffer;

    for (const subscriber of subscribers) {
      if (suppressedPhones.has(subscriber.phoneE164)) {
        skippedSuppressedCount++;
        continue;
      }

      const idempotencyKey = `campaign_vip:${campaign.id}:${subscriber.id}`;
      if (existingKeySet.has(idempotencyKey)) {
        alreadyQueuedCount++;
        continue;
      }

      const greetingName = subscriber.firstName || subscriber.fullName || 'there';
      const dishHook = buildDishHook(subscriber.favoriteDishes);
      const bodyText = renderVipCampaignMessage({
        guestName: greetingName,
        venueName: campaign.companyName,
        favoriteDishes: subscriber.favoriteDishes,
        vipMessage: effectiveVipCopy,
        fallbackOfferTitle: campaign.productName,
      });

      const canQueue = Boolean(vipAccount && template);
      if (canQueue) queuedCount++;
      else pendingApprovalCount++;

      const candidateVars = [
        greetingName,
        dishHook || 'As one of our VIP Club guests',
        effectiveVipCopy.slice(0, 180) || campaign.productName,
      ];
      const alignedVars = template
        ? alignTemplateBodyVariables(template.bodyText, candidateVars, greetingName)
        : candidateVars;

      toCreate.push({
        workspaceId: campaign.workspaceId,
        whatsappAccountId: vipAccount?.id ?? null,
        campaignId: campaign.id,
        subscriberId: subscriber.id,
        templateId: template?.id ?? null,
        recipientPhoneE164: subscriber.phoneE164,
        channel: 'WHATSAPP_CLOUD_API',
        messageKind: 'VIP_BROADCAST',
        bodyText,
        templateParams: {
          bodyVariables: alignedVars,
        },
        status: canQueue ? 'QUEUED' : 'PENDING_APPROVAL',
        idempotencyKey,
        scheduledAt: now,
      });
    }

    await prisma.$transaction(async (tx) => {
      if (toCreate.length > 0) {
        await tx.outboundMessage.createMany({
          data: toCreate,
          skipDuplicates: true,
        });
      }

      await tx.auditLog.create({
        data: {
          workspaceId: campaign.workspaceId,
          actorUserId: auth.ctx.id,
          action: 'campaign.vip_dispatched',
          targetType: 'Campaign',
          targetId: campaign.id,
          metadata: {
            totalSubscribers: subscribers.length,
            queuedCount,
            pendingApprovalCount,
            alreadyQueuedCount,
            skippedSuppressedCount,
          },
        },
      });
    });

    return NextResponse.json({
      ok: true,
      workspaceName: campaign.workspace.name,
      totalEligible: subscribers.length - skippedSuppressedCount,
      queuedCount,
      pendingApprovalCount,
      alreadyQueuedCount,
      skippedSuppressedCount,
    });
  } catch (err) {
    console.error('Campaign VIP dispatch failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
