import { NextRequest, NextResponse } from 'next/server';
import type { OutboundSequenceStatus, PipelineAudienceTrack, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { enrollCampaignIntoOutboundSequence } from '@/lib/server/pipelineAgentService';
import {
  normalizeAudienceTrackValue,
  OUTBOUND_SEQUENCE_STATUSES,
  validateEnrollSequenceInput,
} from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_SEQ_STATUS_SET = new Set<string>(OUTBOUND_SEQUENCE_STATUSES);

export async function GET(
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

    const sp = req.nextUrl.searchParams;
    const statusParam = sp.get('status');
    const trackParam = sp.get('audienceTrack');
    const campaignIdParam = sp.get('campaignId');
    const search = (sp.get('search') ?? '').trim().slice(0, 100);

    const where: Prisma.OutboundSequenceWhereInput = {
      workspaceId: authorized.id,
    };

    if (statusParam && statusParam !== 'ALL') {
      const upper = statusParam.trim().toUpperCase();
      if (!VALID_SEQ_STATUS_SET.has(upper)) {
        return NextResponse.json({ error: 'Invalid status filter' }, { status: 400 });
      }
      where.status = upper as OutboundSequenceStatus;
    }

    if (trackParam && trackParam !== 'ALL') {
      const track = normalizeAudienceTrackValue(trackParam);
      if (!track) {
        return NextResponse.json({ error: 'Invalid audienceTrack filter' }, { status: 400 });
      }
      where.audienceTrack = track as PipelineAudienceTrack;
    }

    if (campaignIdParam && campaignIdParam !== 'ALL') {
      where.campaignId = campaignIdParam;
    }

    if (search) {
      where.OR = [
        { contactName: { contains: search, mode: 'insensitive' } },
        { contactPhoneE164: { contains: search } },
      ];
    }

    const [
      sequences,
      totalEnrolled,
      activeCount,
      repliedHandedOffCount,
      completedCount,
      optedOutCount,
      hotSignalCount,
      campaigns,
      optedInSubscriberCount,
      metaTemplates,
    ] = await Promise.all([
      prisma.outboundSequence.findMany({
        where,
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        take: 100,
        include: {
          campaign: { select: { id: true, name: true, audienceSource: true, status: true } },
          metaTemplate: { select: { id: true, name: true, language: true } },
          whatsappAccount: { select: { id: true, displayPhoneNumber: true, status: true } },
          conversation: {
            select: { id: true, openFlagCount: true, highestFlagSeverity: true, stage: true },
          },
        },
      }),
      prisma.outboundSequence.count({ where: { workspaceId: authorized.id } }),
      prisma.outboundSequence.count({ where: { workspaceId: authorized.id, status: 'ACTIVE' } }),
      prisma.outboundSequence.count({
        where: { workspaceId: authorized.id, status: 'REPLIED_HANDED_OFF' },
      }),
      prisma.outboundSequence.count({ where: { workspaceId: authorized.id, status: 'COMPLETED' } }),
      prisma.outboundSequence.count({ where: { workspaceId: authorized.id, status: 'OPTED_OUT' } }),
      prisma.conversationFlag.count({
        where: {
          workspaceId: authorized.id,
          status: { in: ['OPEN', 'ACKNOWLEDGED'] },
          severity: { in: ['HIGH', 'CRITICAL'] },
        },
      }),
      prisma.campaign.findMany({
        where: { workspaceId: authorized.id },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          name: true,
          status: true,
          audienceSource: true,
          productName: true,
          _count: { select: { leads: true } },
        },
      }),
      prisma.subscriber.count({
        where: { workspaceId: authorized.id, consentStatus: 'OPTED_IN' },
      }),
      prisma.messageTemplate.findMany({
        where: { workspaceId: authorized.id, status: 'APPROVED' },
        orderBy: { lastSyncedAt: 'desc' },
        select: {
          id: true,
          name: true,
          language: true,
          category: true,
          bodyText: true,
          whatsappAccount: {
            select: { id: true, displayPhoneNumber: true, purpose: true, status: true },
          },
        },
      }),
    ]);

    return NextResponse.json({
      sequences,
      kpis: {
        totalEnrolled,
        activeCount,
        repliedHandedOffCount,
        completedCount,
        optedOutCount,
        hotSignalCount,
      },
      options: {
        campaigns: campaigns.map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          audienceSource: c.audienceSource,
          productName: c.productName,
          leadCount: c._count.leads,
        })),
        optedInSubscriberCount,
        metaTemplates: metaTemplates.filter((t) => t.whatsappAccount.status === 'CONNECTED'),
      },
    });
  } catch (err) {
    console.error('GET pipeline sequences failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load outbound sequences' }, { status: 500 });
  }
}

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

    const parsedBody = await readJsonObject(req, 16 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validateEnrollSequenceInput(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const summary = await enrollCampaignIntoOutboundSequence({
      workspaceId: authorized.id,
      actorUserId: auth.ctx.id,
      ...validated.data,
    });

    return NextResponse.json({ ok: true, summary }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to enroll campaign';
    const isClientErr =
      msg.includes('not found') || msg.includes('not active') || msg.includes('not CONNECTED') || msg.includes('not APPROVED');
    return NextResponse.json({ error: msg }, { status: isClientErr ? 422 : 500 });
  }
}
