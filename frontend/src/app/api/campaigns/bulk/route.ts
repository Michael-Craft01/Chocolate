import { NextRequest, NextResponse } from 'next/server';
import type { BusinessSize, CampaignAudienceSource, OutreachTone } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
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
const MAX_BULK_WORKSPACES = 100;

function asStringArray(value: unknown, maxItems: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= 120)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Bulk-launches a Campaign Playbook across up to 100 active ClientWorkspaces in one transaction.
 * Strictly ADMIN-only and idempotent (skips workspaces that already have an active campaign
 * with the same hydrated name when skipExisting !== false).
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }
  const body = bodyRes.data;

  const rawIds = asStringArray(body.workspaceIds, MAX_BULK_WORKSPACES);
  if (!rawIds || rawIds.length === 0) {
    return NextResponse.json(
      { error: `workspaceIds must be a non-empty array (max ${MAX_BULK_WORKSPACES})` },
      { status: 400 }
    );
  }
  const workspaceIds = Array.from(new Set(rawIds));

  const playbookId = typeof body.playbookId === 'string' ? body.playbookId.trim() : '';
  const playbook = getPlaybookById(playbookId);
  if (!playbook) {
    return NextResponse.json({ error: 'A valid playbookId is required' }, { status: 400 });
  }

  const rawAudience =
    typeof body.audienceSource === 'string' && body.audienceSource.trim()
      ? body.audienceSource.trim()
      : undefined;
  if (rawAudience && !AUDIENCE_SOURCES.has(rawAudience as CampaignAudienceSource)) {
    return NextResponse.json({ error: 'Invalid audienceSource' }, { status: 400 });
  }

  const rawOverrides =
    body.overrides && typeof body.overrides === 'object' && !Array.isArray(body.overrides)
      ? (body.overrides as Record<string, unknown>)
      : {};

  const parsedTone =
    typeof rawOverrides.outreachTone === 'string' &&
    OUTREACH_TONES.has(rawOverrides.outreachTone as OutreachTone)
      ? (rawOverrides.outreachTone as OutreachTone)
      : undefined;
  const parsedSize =
    typeof rawOverrides.targetBusinessSize === 'string' &&
    BUSINESS_SIZES.has(rawOverrides.targetBusinessSize as BusinessSize)
      ? (rawOverrides.targetBusinessSize as BusinessSize)
      : undefined;

  const baseOverrides: CampaignHydrationOverrides = {
    ...(rawAudience ? { audienceSource: rawAudience as CampaignAudienceSource } : {}),
    ...(typeof rawOverrides.senderName === 'string' && rawOverrides.senderName.trim()
      ? { senderName: rawOverrides.senderName.trim() }
      : {}),
    ...(typeof rawOverrides.senderRole === 'string' && rawOverrides.senderRole.trim()
      ? { senderRole: rawOverrides.senderRole.trim() }
      : {}),
    ...(asStringArray(rawOverrides.locations, 50)
      ? { locations: asStringArray(rawOverrides.locations, 50) }
      : {}),
    ...(asStringArray(rawOverrides.industries, 50)
      ? { industries: asStringArray(rawOverrides.industries, 50) }
      : {}),
    ...(typeof rawOverrides.productName === 'string' && rawOverrides.productName.trim()
      ? { productName: rawOverrides.productName.trim() }
      : {}),
    ...(typeof rawOverrides.productDescription === 'string' && rawOverrides.productDescription.trim()
      ? { productDescription: rawOverrides.productDescription.trim() }
      : {}),
    ...(typeof rawOverrides.targetPainPoints === 'string' && rawOverrides.targetPainPoints.trim()
      ? { targetPainPoints: rawOverrides.targetPainPoints.trim() }
      : {}),
    ...(typeof rawOverrides.targetMarket === 'string' && rawOverrides.targetMarket.trim()
      ? { targetMarket: rawOverrides.targetMarket.trim() }
      : {}),
    ...(parsedTone ? { outreachTone: parsedTone } : {}),
    ...(parsedSize ? { targetBusinessSize: parsedSize } : {}),
  };

  const skipExisting = body.skipExisting !== false;

  try {
    const workspaces = await prisma.clientWorkspace.findMany({
      where: {
        id: { in: workspaceIds },
        isActive: true,
      },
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

    if (workspaces.length === 0) {
      return NextResponse.json(
        { error: 'No active client workspaces matched the provided workspaceIds' },
        { status: 400 }
      );
    }

    const baseUrl = getFrontendBaseUrl(req);
    const hydratedPayloads = workspaces.map((ws) => {
      const primaryQrCode = ws.qrCodes[0]?.code ?? null;
      return hydrateCampaignFromWorkspace(
        playbook.id,
        {
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          industry: ws.industry,
          countryCode: ws.countryCode,
          defaultPerkTitle: ws.defaultPerkTitle,
          primaryQrUrl: primaryQrCode ? buildPublicOptInUrl(baseUrl, primaryQrCode) : null,
          microsite: normalizeStoredMicrosite(ws.micrositeConfig),
        },
        baseOverrides
      );
    });

    const existingKeys = new Set<string>();
    if (skipExisting) {
      const existing = await prisma.campaign.findMany({
        where: {
          workspaceId: { in: workspaces.map((w) => w.id) },
          status: 'ACTIVE',
        },
        select: { workspaceId: true, name: true },
      });
      for (const row of existing) {
        if (row.workspaceId) {
          existingKeys.add(`${row.workspaceId}::${row.name.toLowerCase()}`);
        }
      }
    }

    const toCreate = hydratedPayloads.filter(
      (p) => !existingKeys.has(`${p.workspaceId}::${p.name.toLowerCase()}`)
    );
    const skippedCount = hydratedPayloads.length - toCreate.length;

    const createdCampaigns = await prisma.$transaction(async (tx) => {
      const rows = [];
      for (const payload of toCreate) {
        const created = await tx.campaign.create({
          data: {
            userId: auth.ctx.id,
            workspaceId: payload.workspaceId,
            audienceSource: payload.audienceSource,
            name: payload.name,
            senderName: payload.senderName,
            senderRole: payload.senderRole,
            companyName: payload.companyName,
            targetCountry: payload.targetCountry,
            locations: payload.locations,
            industries: payload.industries,
            productName: payload.productName,
            productDescription: payload.productDescription,
            targetPainPoints: payload.targetPainPoints,
            outreachTone: payload.outreachTone,
            ctaLink: payload.ctaLink,
            targetMarket: payload.targetMarket,
            targetBusinessSize: payload.targetBusinessSize,
          },
          select: {
            id: true,
            name: true,
            workspaceId: true,
            audienceSource: true,
            status: true,
          },
        });
        rows.push(created);
      }

      if (rows.length > 0) {
        await tx.auditLog.create({
          data: {
            actorUserId: auth.ctx.id,
            action: 'campaigns.bulk_launched',
            targetType: 'Campaign',
            targetId: playbook.id,
            metadata: {
              playbookId: playbook.id,
              requestedCount: workspaceIds.length,
              createdCount: rows.length,
              skippedCount,
            },
          },
        });
      }

      return rows;
    });

    return NextResponse.json(
      {
        createdCount: createdCampaigns.length,
        skippedCount,
        campaigns: createdCampaigns,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Bulk campaign launch failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
