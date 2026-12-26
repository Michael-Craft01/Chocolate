import { NextRequest, NextResponse } from 'next/server';
import type { AutoRunFrequency, CycleAutomationMode } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { CAMPAIGN_PLAYBOOKS } from '@/lib/playbooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_AUTOMATION_MODES = new Set<CycleAutomationMode>(['MANUAL', 'AUTOMATIC', 'SMART']);
const VALID_FREQUENCIES = new Set<AutoRunFrequency>(['MANUAL', 'WEEKLY', 'EVERY_2_DAYS', 'DAILY']);

/**
 * Agency-level settings only. Per-client business identity, menu, address,
 * and microsite URLs live on each ClientWorkspace (no legacy "Main Engine" campaign).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: auth.ctx.id },
      select: {
        automationMode: true,
        autoRunFrequency: true,
        role: true,
      },
    });

    return NextResponse.json(
      {
        automationMode: dbUser?.automationMode ?? 'MANUAL',
        autoRunFrequency: dbUser?.autoRunFrequency ?? 'MANUAL',
        role: dbUser?.role ?? auth.ctx.role,
        playbooks: CAMPAIGN_PLAYBOOKS,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Settings GET failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function updateAutomationSettings(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const bodyRes = await readJsonObject(req);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }
  const data = bodyRes.data;

  const automationMode =
    typeof data.automationMode === 'string' &&
    VALID_AUTOMATION_MODES.has(data.automationMode as CycleAutomationMode)
      ? (data.automationMode as CycleAutomationMode)
      : undefined;

  const autoRunFrequency =
    typeof data.autoRunFrequency === 'string' &&
    VALID_FREQUENCIES.has(data.autoRunFrequency as AutoRunFrequency)
      ? (data.autoRunFrequency as AutoRunFrequency)
      : undefined;

  if (!automationMode && !autoRunFrequency) {
    return NextResponse.json(
      { error: 'Provide automationMode or autoRunFrequency to update.' },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.user.update({
      where: { id: auth.ctx.id },
      data: {
        ...(automationMode ? { automationMode } : {}),
        ...(autoRunFrequency ? { autoRunFrequency } : {}),
      },
      select: {
        automationMode: true,
        autoRunFrequency: true,
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Settings update failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const POST = updateAutomationSettings;
export const PUT = updateAutomationSettings;
