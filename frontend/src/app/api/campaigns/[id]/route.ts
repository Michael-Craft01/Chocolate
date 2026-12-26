import { NextRequest, NextResponse } from 'next/server';
import type { BusinessSize, CampaignAudienceSource, OutreachTone, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AUDIENCE_SOURCES = new Set<CampaignAudienceSource>(['DISCOVERY_ONLY', 'VIP_ONLY', 'BOTH']);
const BUSINESS_SIZES = new Set<BusinessSize>(['SMALL', 'MEDIUM', 'LARGE', 'ANY']);
const OUTREACH_TONES = new Set<OutreachTone>(['PROFESSIONAL', 'DIRECT', 'FRIENDLY', 'EDUCATIONAL']);

function asOptionalUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id } = await params;

  try {
    const campaign = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
      include: {
        workspace: { select: { id: true, name: true, slug: true } },
        _count: { select: { leads: true, outboundMessages: true } },
        cycleRuns: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    return NextResponse.json(campaign);
  } catch (error) {
    console.error('Failed to load campaign:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function withPrismaRetry<T>(fn: () => Promise<T>, maxRetries = 3, delay = 500): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const e = err as { code?: string; message?: string };
      const isConflict =
        e?.code === 'P2034' ||
        e?.code === 'P2002' ||
        String(e?.message).includes('deadlock') ||
        String(e?.message).includes('conflict') ||
        String(e?.message).includes('serialization') ||
        String(e?.message).includes('transaction');

      if (!isConflict) {
        throw err;
      }
      console.warn(`[PRISMA RETRY] Conflict/lock detected. Retrying attempt ${i + 1}/${maxRetries} after ${delay}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * 200));
    }
  }
  throw lastErr;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id } = await params;
  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }
  const body = bodyRes.data;

  try {
    const existing = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
      select: { id: true, workspaceId: true, audienceSource: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const data: Prisma.CampaignUncheckedUpdateInput = {};

    if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim().slice(0, 120);
    if (typeof body.senderName === 'string' && body.senderName.trim()) {
      data.senderName = body.senderName.trim().slice(0, 120);
    }
    if (typeof body.senderRole === 'string' && body.senderRole.trim()) {
      data.senderRole = body.senderRole.trim().slice(0, 120);
    }
    if (typeof body.companyName === 'string' && body.companyName.trim()) {
      data.companyName = body.companyName.trim().slice(0, 120);
    }
    if (typeof body.productName === 'string' && body.productName.trim()) {
      data.productName = body.productName.trim().slice(0, 120);
    }
    if (typeof body.productDescription === 'string') {
      data.productDescription = body.productDescription.trim().slice(0, 2000);
    }
    if (typeof body.targetPainPoints === 'string') {
      data.targetPainPoints = body.targetPainPoints.trim().slice(0, 2000) || 'General industry efficiency';
    }
    if (typeof body.targetCountry === 'string' && /^[A-Za-z]{2}$/.test(body.targetCountry.trim())) {
      data.targetCountry = body.targetCountry.trim().toUpperCase();
    }
    if (Array.isArray(body.locations)) {
      const cleaned = body.locations
        .filter((i): i is string => typeof i === 'string')
        .map((i) => i.trim())
        .filter(Boolean)
        .slice(0, 50);
      if (cleaned.length > 0) data.locations = cleaned;
    }
    if (Array.isArray(body.industries)) {
      const cleaned = body.industries
        .filter((i): i is string => typeof i === 'string')
        .map((i) => i.trim())
        .filter(Boolean)
        .slice(0, 50);
      if (cleaned.length > 0) data.industries = cleaned;
    }
    if (typeof body.outreachTone === 'string' && OUTREACH_TONES.has(body.outreachTone as OutreachTone)) {
      data.outreachTone = body.outreachTone as OutreachTone;
    }
    if (
      typeof body.targetBusinessSize === 'string' &&
      BUSINESS_SIZES.has(body.targetBusinessSize as BusinessSize)
    ) {
      data.targetBusinessSize = body.targetBusinessSize as BusinessSize;
    }
    if (body.ctaLink !== undefined) {
      data.ctaLink = body.ctaLink === null || body.ctaLink === '' ? null : asOptionalUrl(body.ctaLink);
    }
    if (body.discordWebhook !== undefined) {
      data.discordWebhook =
        body.discordWebhook === null || body.discordWebhook === ''
          ? null
          : asOptionalUrl(body.discordWebhook);
    }
    if (body.targetMarket !== undefined) {
      data.targetMarket =
        typeof body.targetMarket === 'string' && body.targetMarket.trim()
          ? body.targetMarket.trim().slice(0, 2000)
          : null;
    }

    let nextWorkspaceId = existing.workspaceId;
    if (body.workspaceId !== undefined) {
      if (body.workspaceId === null || body.workspaceId === '') {
        nextWorkspaceId = null;
      } else if (typeof body.workspaceId === 'string') {
        const wsId = body.workspaceId.trim();
        const ws = await loadAuthorizedWorkspace(wsId, auth.ctx);
        if (!ws) {
          return NextResponse.json({ error: 'Workspace not found or not authorized' }, { status: 404 });
        }
        nextWorkspaceId = ws.id;
      } else {
        return NextResponse.json({ error: 'Invalid workspaceId' }, { status: 400 });
      }
      data.workspaceId = nextWorkspaceId;
    }

    let nextAudienceSource = existing.audienceSource;
    if (body.audienceSource !== undefined) {
      if (
        typeof body.audienceSource !== 'string' ||
        !AUDIENCE_SOURCES.has(body.audienceSource.trim() as CampaignAudienceSource)
      ) {
        return NextResponse.json({ error: 'Invalid audienceSource' }, { status: 400 });
      }
      nextAudienceSource = body.audienceSource.trim() as CampaignAudienceSource;
      data.audienceSource = nextAudienceSource;
    }

    if ((nextAudienceSource === 'VIP_ONLY' || nextAudienceSource === 'BOTH') && !nextWorkspaceId) {
      return NextResponse.json(
        { error: 'Select a client workspace to include VIP Club leads.' },
        { status: 400 }
      );
    }

    const updated = await withPrismaRetry(async () =>
      prisma.campaign.update({
        where: { id },
        data,
        include: {
          workspace: { select: { id: true, name: true, slug: true } },
          _count: { select: { leads: true, outboundMessages: true } },
        },
      })
    );

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Failed to update campaign:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id } = await params;

  try {
    const campaign = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
      select: { id: true },
    });

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    await prisma.$transaction([
      prisma.lead.deleteMany({ where: { campaignId: id } }),
      prisma.queryHistory.deleteMany({ where: { campaignId: id } }),
      prisma.campaign.delete({ where: { id } }),
    ]);

    return NextResponse.json({ success: true, message: 'Campaign deleted' });
  } catch (error) {
    console.error('Failed to delete campaign:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
