import { NextRequest, NextResponse } from 'next/server';
import type { BusinessSize, CampaignAudienceSource, OutreachTone } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AUDIENCE_SOURCES = new Set<CampaignAudienceSource>(['DISCOVERY_ONLY', 'VIP_ONLY', 'BOTH']);
const BUSINESS_SIZES = new Set<BusinessSize>(['SMALL', 'MEDIUM', 'LARGE', 'ANY']);
const OUTREACH_TONES = new Set<OutreachTone>(['PROFESSIONAL', 'DIRECT', 'FRIENDLY', 'EDUCATIONAL']);

function asStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const cleaned = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 50);
  return cleaned.length > 0 ? cleaned : fallback;
}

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

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const campaigns = await prisma.campaign.findMany({
      where: {
        userId: auth.ctx.id,
        name: { not: 'Main Engine' },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        workspace: { select: { id: true, name: true, slug: true } },
        _count: { select: { leads: true, outboundMessages: true } },
        cycleRuns: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
    });
    return NextResponse.json(campaigns);
  } catch (error) {
    console.error('Failed to list campaigns:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }
  const body = bodyRes.data;

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
  const senderName = typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 120) : '';
  const senderRole = typeof body.senderRole === 'string' ? body.senderRole.trim().slice(0, 120) : '';
  const companyName = typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 120) : '';
  const productName = typeof body.productName === 'string' ? body.productName.trim().slice(0, 120) : '';
  const productDescription =
    typeof body.productDescription === 'string' ? body.productDescription.trim().slice(0, 2000) : '';
  const targetPainPoints =
    typeof body.targetPainPoints === 'string' && body.targetPainPoints.trim()
      ? body.targetPainPoints.trim().slice(0, 2000)
      : 'General industry efficiency';

  if (!name || !senderName || !senderRole || !companyName || !productName) {
    return NextResponse.json(
      { error: 'name, senderName, senderRole, companyName, and productName are required' },
      { status: 400 }
    );
  }

  const rawAudience =
    typeof body.audienceSource === 'string' ? body.audienceSource.trim() : 'DISCOVERY_ONLY';
  if (!AUDIENCE_SOURCES.has(rawAudience as CampaignAudienceSource)) {
    return NextResponse.json({ error: 'Invalid audienceSource' }, { status: 400 });
  }
  const audienceSource = rawAudience as CampaignAudienceSource;

  const rawWorkspaceId =
    typeof body.workspaceId === 'string' && body.workspaceId.trim()
      ? body.workspaceId.trim()
      : null;

  if ((audienceSource === 'VIP_ONLY' || audienceSource === 'BOTH') && !rawWorkspaceId) {
    return NextResponse.json(
      { error: 'Select a client workspace to include VIP Club leads.' },
      { status: 400 }
    );
  }

  try {
    if (rawWorkspaceId) {
      const workspace = await loadAuthorizedWorkspace(rawWorkspaceId, auth.ctx);
      if (!workspace) {
        return NextResponse.json({ error: 'Workspace not found or not authorized' }, { status: 404 });
      }
    }

    const rawTone = typeof body.outreachTone === 'string' ? body.outreachTone.trim() : 'PROFESSIONAL';
    const outreachTone: OutreachTone = OUTREACH_TONES.has(rawTone as OutreachTone)
      ? (rawTone as OutreachTone)
      : 'PROFESSIONAL';

    const rawSize =
      typeof body.targetBusinessSize === 'string' ? body.targetBusinessSize.trim() : 'ANY';
    const targetBusinessSize: BusinessSize = BUSINESS_SIZES.has(rawSize as BusinessSize)
      ? (rawSize as BusinessSize)
      : 'ANY';

    const targetCountry =
      typeof body.targetCountry === 'string' && /^[A-Za-z]{2}$/.test(body.targetCountry.trim())
        ? body.targetCountry.trim().toUpperCase()
        : 'ZW';

    const campaign = await prisma.campaign.create({
      data: {
        userId: auth.ctx.id,
        workspaceId: rawWorkspaceId,
        audienceSource,
        name,
        senderName,
        senderRole,
        companyName,
        targetCountry,
        locations: asStringArray(body.locations, ['Harare']),
        industries: asStringArray(body.industries, ['Business']),
        productName,
        productDescription: productDescription || productName,
        targetPainPoints,
        outreachTone,
        ctaLink: asOptionalUrl(body.ctaLink),
        discordWebhook: asOptionalUrl(body.discordWebhook),
        targetMarket:
          typeof body.targetMarket === 'string' && body.targetMarket.trim()
            ? body.targetMarket.trim().slice(0, 2000)
            : null,
        targetBusinessSize,
      },
      include: {
        workspace: { select: { id: true, name: true, slug: true } },
        _count: { select: { leads: true, outboundMessages: true } },
      },
    });

    return NextResponse.json(campaign, { status: 201 });
  } catch (error) {
    console.error('Failed to create campaign:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
