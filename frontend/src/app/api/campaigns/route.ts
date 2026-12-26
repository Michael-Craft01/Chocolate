import { NextRequest, NextResponse } from 'next/server';
import type { BusinessSize, CampaignAudienceSource, OutreachTone, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getFrontendBaseUrl, readJsonObject } from '@/lib/server/http';
import { normalizeStoredMicrosite } from '@/lib/server/microsite';
import { buildPublicOptInUrl } from '@/lib/server/qrHelpers';
import {
  getPlaybookById,
  hydrateCampaignFromWorkspace,
  type CampaignHydrationOverrides,
} from '@/lib/playbooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AUDIENCE_SOURCES = new Set<CampaignAudienceSource>(['DISCOVERY_ONLY', 'VIP_ONLY', 'BOTH']);
const BUSINESS_SIZES = new Set<BusinessSize>(['SMALL', 'MEDIUM', 'LARGE', 'ANY']);
const OUTREACH_TONES = new Set<OutreachTone>(['PROFESSIONAL', 'DIRECT', 'FRIENDLY', 'EDUCATIONAL']);

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= 120)
    .slice(0, 50);
  return cleaned.length > 0 ? cleaned : undefined;
}

function asOptionalUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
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

  const workspaceIdFilter = req.nextUrl.searchParams.get('workspaceId')?.trim() || '';

  try {
    let where: Prisma.CampaignWhereInput;

    if (workspaceIdFilter) {
      const ws = await loadAuthorizedWorkspace(workspaceIdFilter, auth.ctx);
      if (!ws) {
        return NextResponse.json({ error: 'Workspace not found or not authorized' }, { status: 404 });
      }
      where = {
        workspaceId: ws.id,
        name: { not: 'Main Engine' },
      };
    } else if (auth.ctx.role === 'ADMIN') {
      where = {
        name: { not: 'Main Engine' },
      };
    } else {
      where = {
        name: { not: 'Main Engine' },
        OR: [{ userId: auth.ctx.id }, { workspace: { ownerId: auth.ctx.id } }],
      };
    }

    const campaigns = await prisma.campaign.findMany({
      where,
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
    return NextResponse.json(campaigns, { headers: { 'Cache-Control': 'no-store' } });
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

  const rawWorkspaceId =
    typeof body.workspaceId === 'string' && body.workspaceId.trim()
      ? body.workspaceId.trim()
      : null;

  const rawPlaybookId =
    typeof body.playbookId === 'string' && body.playbookId.trim() ? body.playbookId.trim() : null;
  if (rawPlaybookId && !getPlaybookById(rawPlaybookId)) {
    return NextResponse.json({ error: 'Invalid playbookId' }, { status: 400 });
  }

  const rawAudience =
    typeof body.audienceSource === 'string' && body.audienceSource.trim()
      ? body.audienceSource.trim()
      : undefined;
  if (rawAudience && !AUDIENCE_SOURCES.has(rawAudience as CampaignAudienceSource)) {
    return NextResponse.json({ error: 'Invalid audienceSource' }, { status: 400 });
  }

  const rawTone =
    typeof body.outreachTone === 'string' && body.outreachTone.trim()
      ? body.outreachTone.trim()
      : undefined;
  const parsedTone =
    rawTone && OUTREACH_TONES.has(rawTone as OutreachTone) ? (rawTone as OutreachTone) : undefined;

  const rawSize =
    typeof body.targetBusinessSize === 'string' && body.targetBusinessSize.trim()
      ? body.targetBusinessSize.trim()
      : undefined;
  const parsedSize =
    rawSize && BUSINESS_SIZES.has(rawSize as BusinessSize) ? (rawSize as BusinessSize) : undefined;

  if (
    (rawAudience === 'VIP_ONLY' || rawAudience === 'BOTH') &&
    !rawWorkspaceId
  ) {
    return NextResponse.json(
      { error: 'Select a client workspace to include VIP Club leads.' },
      { status: 400 }
    );
  }

  try {
    let dataToCreate: Prisma.CampaignUncheckedCreateInput;

    if (rawWorkspaceId) {
      const authorized = await loadAuthorizedWorkspace(rawWorkspaceId, auth.ctx);
      if (!authorized) {
        return NextResponse.json({ error: 'Workspace not found or not authorized' }, { status: 404 });
      }

      const wsFull = await prisma.clientWorkspace.findUnique({
        where: { id: authorized.id },
        select: {
          id: true,
          name: true,
          slug: true,
          industry: true,
          countryCode: true,
          defaultPerkTitle: true,
          micrositeConfig: true,
          qrCodes: {
            where: { isActive: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { code: true },
          },
        },
      });

      if (!wsFull) {
        return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
      }

      const baseUrl = getFrontendBaseUrl(req);
      const primaryQrCode = wsFull.qrCodes[0]?.code ?? null;
      const microsite = normalizeStoredMicrosite(wsFull.micrositeConfig);

      const overrides: CampaignHydrationOverrides = {
        ...(typeof body.name === 'string' && body.name.trim() ? { name: body.name.trim() } : {}),
        ...(rawAudience ? { audienceSource: rawAudience as CampaignAudienceSource } : {}),
        ...(typeof body.senderName === 'string' && body.senderName.trim()
          ? { senderName: body.senderName.trim() }
          : {}),
        ...(typeof body.senderRole === 'string' && body.senderRole.trim()
          ? { senderRole: body.senderRole.trim() }
          : {}),
        ...(asStringArray(body.locations) ? { locations: asStringArray(body.locations) } : {}),
        ...(asStringArray(body.industries) ? { industries: asStringArray(body.industries) } : {}),
        ...(typeof body.productName === 'string' && body.productName.trim()
          ? { productName: body.productName.trim() }
          : {}),
        ...(typeof body.productDescription === 'string' && body.productDescription.trim()
          ? { productDescription: body.productDescription.trim() }
          : {}),
        ...(typeof body.targetPainPoints === 'string' && body.targetPainPoints.trim()
          ? { targetPainPoints: body.targetPainPoints.trim() }
          : {}),
        ...(parsedTone ? { outreachTone: parsedTone } : {}),
        ...(body.ctaLink !== undefined ? { ctaLink: asOptionalUrl(body.ctaLink) ?? null } : {}),
        ...(body.targetMarket !== undefined
          ? { targetMarket: typeof body.targetMarket === 'string' ? body.targetMarket : null }
          : {}),
        ...(parsedSize ? { targetBusinessSize: parsedSize } : {}),
      };

      const hydrated = hydrateCampaignFromWorkspace(
        rawPlaybookId || 'custom',
        {
          id: wsFull.id,
          name: wsFull.name,
          slug: wsFull.slug,
          industry: wsFull.industry,
          countryCode: wsFull.countryCode,
          defaultPerkTitle: wsFull.defaultPerkTitle,
          primaryQrUrl: primaryQrCode ? buildPublicOptInUrl(baseUrl, primaryQrCode) : null,
          microsite,
        },
        overrides
      );

      dataToCreate = {
        userId: auth.ctx.id,
        workspaceId: hydrated.workspaceId,
        audienceSource: hydrated.audienceSource,
        name: hydrated.name,
        senderName: hydrated.senderName,
        senderRole: hydrated.senderRole,
        companyName:
          typeof body.companyName === 'string' && body.companyName.trim()
            ? body.companyName.trim().slice(0, 120)
            : hydrated.companyName,
        targetCountry:
          typeof body.targetCountry === 'string' && /^[A-Za-z]{2}$/.test(body.targetCountry.trim())
            ? body.targetCountry.trim().toUpperCase()
            : hydrated.targetCountry,
        locations: hydrated.locations,
        industries: hydrated.industries,
        productName: hydrated.productName,
        productDescription: hydrated.productDescription,
        targetPainPoints: hydrated.targetPainPoints,
        outreachTone: hydrated.outreachTone,
        ctaLink: hydrated.ctaLink,
        targetMarket: hydrated.targetMarket,
        targetBusinessSize: hydrated.targetBusinessSize,
      };
    } else {
      // Legacy manual payload fallback (no workspace selected)
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      const senderName =
        typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 120) : '';
      const senderRole =
        typeof body.senderRole === 'string' ? body.senderRole.trim().slice(0, 120) : '';
      const companyName =
        typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 120) : '';
      const productName =
        typeof body.productName === 'string' ? body.productName.trim().slice(0, 120) : '';

      if (!name || !senderName || !senderRole || !companyName || !productName) {
        return NextResponse.json(
          { error: 'Select a client workspace, or provide name, senderName, senderRole, companyName, and productName.' },
          { status: 400 }
        );
      }

      dataToCreate = {
        userId: auth.ctx.id,
        workspaceId: null,
        audienceSource: (rawAudience as CampaignAudienceSource) || 'DISCOVERY_ONLY',
        name,
        senderName,
        senderRole,
        companyName,
        targetCountry:
          typeof body.targetCountry === 'string' && /^[A-Za-z]{2}$/.test(body.targetCountry.trim())
            ? body.targetCountry.trim().toUpperCase()
            : 'ZW',
        locations: asStringArray(body.locations) ?? ['Harare'],
        industries: asStringArray(body.industries) ?? ['Business'],
        productName,
        productDescription:
          typeof body.productDescription === 'string' && body.productDescription.trim()
            ? body.productDescription.trim().slice(0, 2000)
            : productName,
        targetPainPoints:
          typeof body.targetPainPoints === 'string' && body.targetPainPoints.trim()
            ? body.targetPainPoints.trim().slice(0, 2000)
            : 'General industry efficiency',
        outreachTone: parsedTone || 'PROFESSIONAL',
        ctaLink: asOptionalUrl(body.ctaLink) ?? null,
        targetMarket:
          typeof body.targetMarket === 'string' && body.targetMarket.trim()
            ? body.targetMarket.trim().slice(0, 2000)
            : null,
        targetBusinessSize: parsedSize || 'ANY',
      };
    }

    const campaign = await prisma.campaign.create({
      data: dataToCreate,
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
