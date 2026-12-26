import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildDishHook(dishes: string[]): string {
  const clean = dishes.map((d) => d.trim()).filter(Boolean).slice(0, 3);
  if (clean.length === 0) return 'Because you are part of our VIP Club';
  if (clean.length === 1) return `Since you enjoy ${clean[0]}`;
  if (clean.length === 2) return `Since you enjoy ${clean[0]} & ${clean[1]}`;
  return `Since you enjoy ${clean[0]}, ${clean[1]} & ${clean[2]}`;
}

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
          select: { id: true },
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
      const offerSummary = campaign.productDescription
        ? `${campaign.productName} — ${campaign.productDescription.slice(0, 180)}`
        : campaign.productName;
      const bodyText = `Hi ${greetingName}, ${campaign.companyName} here! ${dishHook}, we wanted to share: ${offerSummary}. Reply STOP anytime to opt out.`;

      const canQueue = Boolean(vipAccount && template);
      if (canQueue) queuedCount++;
      else pendingApprovalCount++;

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
          bodyVariables: [greetingName, dishHook, campaign.productName],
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
