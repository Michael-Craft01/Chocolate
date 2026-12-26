import { NextRequest, NextResponse } from 'next/server';
import type { AutoRunFrequency, CycleAutomationMode } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getAuthUser, authError } from '@/lib/api-auth';

const VALID_AUTOMATION_MODES = new Set<CycleAutomationMode>(['MANUAL', 'AUTOMATIC', 'SMART']);
const VALID_FREQUENCIES = new Set<AutoRunFrequency>(['MANUAL', 'WEEKLY', 'EVERY_2_DAYS', 'DAILY']);

function toStringArray(value: unknown, fallback: string[]): string[] {
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0 && item.length <= 120)
      .slice(0, 50);
    return cleaned.length > 0 ? cleaned : fallback;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= 120)
      .slice(0, 50);
    return cleaned.length > 0 ? cleaned : fallback;
  }
  return fallback;
}

function optionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim().slice(0, maxLen);
}

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return authError();

  try {
    let profile = await prisma.profile.findUnique({ where: { userId: user.id } });
    let campaign = await prisma.campaign.findFirst({ where: { userId: user.id, name: 'Main Engine' } });
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { automationMode: true, autoRunFrequency: true },
    });

    if (!profile) {
      profile = await prisma.profile.create({
        data: {
          userId: user.id,
          companyName: '',
          industry: '',
          website: '',
          defaultSenderName: '',
          defaultSenderRole: '',
          onboardingComplete: false,
        },
      });
    }

    if (!campaign) {
      campaign = await prisma.campaign.create({
        data: {
          userId: user.id,
          name: 'Main Engine',
          status: 'PAUSED',
          senderName: profile.defaultSenderName || '',
          senderRole: profile.defaultSenderRole || '',
          companyName: profile.companyName || '',
          targetCountry: 'ZW',
          locations: [],
          industries: [],
          productName: '',
          productDescription: '',
          targetPainPoints: '',
          outreachTone: 'PROFESSIONAL',
        },
      });
    }

    return NextResponse.json({ profile, campaign, user: dbUser });
  } catch (error: unknown) {
    console.error('Settings GET failed:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function upsertSettings(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return authError();

  try {
    const data = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const automationMode =
      typeof data.automationMode === 'string' && VALID_AUTOMATION_MODES.has(data.automationMode as CycleAutomationMode)
        ? (data.automationMode as CycleAutomationMode)
        : undefined;
    const autoRunFrequency =
      typeof data.autoRunFrequency === 'string' && VALID_FREQUENCIES.has(data.autoRunFrequency as AutoRunFrequency)
        ? (data.autoRunFrequency as AutoRunFrequency)
        : undefined;

    if (automationMode || autoRunFrequency) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          ...(automationMode ? { automationMode } : {}),
          ...(autoRunFrequency ? { autoRunFrequency } : {}),
        },
      });
    }

    const hasProfileOrCampaignFields =
      'companyName' in data ||
      'website' in data ||
      'industry' in data ||
      'defaultSenderName' in data ||
      'defaultSenderRole' in data ||
      'targetCountry' in data ||
      'locations' in data ||
      'industries' in data ||
      'targetPainPoints' in data;

    let profile = await prisma.profile.findUnique({ where: { userId: user.id } });
    let campaign = await prisma.campaign.findFirst({ where: { userId: user.id, name: 'Main Engine' } });

    if (hasProfileOrCampaignFields) {
      const companyName = optionalString(data.companyName, 160);
      const website = optionalString(data.website, 300);
      const industry = optionalString(data.industry, 120);
      const defaultSenderName = optionalString(data.defaultSenderName, 120);
      const defaultSenderRole = optionalString(data.defaultSenderRole, 120);
      const targetCountry = optionalString(data.targetCountry, 8);
      const targetPainPoints = optionalString(data.targetPainPoints, 2000);

      const profileUpdate = {
        ...(companyName !== undefined ? { companyName } : {}),
        ...(website !== undefined ? { website } : {}),
        ...(industry !== undefined ? { industry } : {}),
        ...(defaultSenderName !== undefined ? { defaultSenderName } : {}),
        ...(defaultSenderRole !== undefined ? { defaultSenderRole } : {}),
        onboardingComplete: true,
      };

      profile = await prisma.profile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          companyName: companyName ?? '',
          website: website ?? '',
          industry: industry ?? '',
          defaultSenderName: defaultSenderName ?? '',
          defaultSenderRole: defaultSenderRole ?? '',
          onboardingComplete: true,
        },
        update: profileUpdate,
      });

      const campaignUpdate = {
        ...(defaultSenderName !== undefined ? { senderName: defaultSenderName } : {}),
        ...(defaultSenderRole !== undefined ? { senderRole: defaultSenderRole } : {}),
        ...(companyName !== undefined ? { companyName } : {}),
        ...(targetCountry !== undefined ? { targetCountry: targetCountry || 'ZW' } : {}),
        ...(data.locations !== undefined ? { locations: toStringArray(data.locations, ['Harare']) } : {}),
        ...(data.industries !== undefined
          ? { industries: toStringArray(data.industries, [industry || 'Hospitality']) }
          : {}),
        ...(targetPainPoints !== undefined ? { targetPainPoints } : {}),
      };

      if (campaign) {
        campaign = await prisma.campaign.update({
          where: { id: campaign.id },
          data: campaignUpdate,
        });
      } else {
        campaign = await prisma.campaign.create({
          data: {
            userId: user.id,
            name: 'Main Engine',
            status: 'PAUSED',
            senderName: defaultSenderName ?? '',
            senderRole: defaultSenderRole ?? '',
            companyName: companyName ?? '',
            targetCountry: targetCountry || 'ZW',
            locations: toStringArray(data.locations, ['Harare']),
            industries: toStringArray(data.industries, [industry || 'Hospitality']),
            productName: optionalString(data.productName, 160) || companyName || '',
            productDescription: optionalString(data.productDescription, 2000) || '',
            targetPainPoints: targetPainPoints ?? '',
            outreachTone: 'PROFESSIONAL',
          },
        });
      }
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { automationMode: true, autoRunFrequency: true },
    });

    return NextResponse.json({ profile, campaign, user: dbUser });
  } catch (error: unknown) {
    console.error('Settings update failed:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const POST = upsertSettings;
export const PUT = upsertSettings;
