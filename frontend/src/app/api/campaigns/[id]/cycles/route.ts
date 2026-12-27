import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { parsePositiveIntParam } from '@/lib/server/csvSecurity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ── GET: fetch cycle history for a campaign ──────────────────────────────────
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  const { id } = await params;

  try {
    const limit = parsePositiveIntParam(req.nextUrl.searchParams.get('limit'), {
      fallback: 10,
      min: 1,
      max: 100,
    });
    const campaign = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
    });
    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

    const cycles = await prisma.cycleRun.findMany({
      where: auth.ctx.role === 'ADMIN' ? { campaignId: id } : { campaignId: id, userId: auth.ctx.id },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        campaign: { select: { id: true, name: true, status: true } }
      }
    });

    return NextResponse.json(cycles, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    console.error('API Error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// ── POST: trigger a manual search cycle ──────────────────────────────────────
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  const { id } = await params;

  try {
    // Validate campaign ownership & existence
    const campaign = await prisma.campaign.findFirst({
      where: auth.ctx.role === 'ADMIN' ? { id } : { id, userId: auth.ctx.id },
      include: {
        workspace: { select: { id: true, isActive: true, leadsPerCycle: true } },
      },
    });
    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

    if (campaign.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: `Campaign is ${campaign.status}. Activate it before running discovery.` },
        { status: 400 }
      );
    }

    if (campaign.workspace && !campaign.workspace.isActive) {
      return NextResponse.json(
        { error: 'Linked client workspace is paused/inactive.' },
        { status: 400 }
      );
    }

    if (campaign.audienceSource === 'VIP_ONLY') {
      return NextResponse.json(
        { error: 'VIP Club only campaigns do not use B2B lead discovery. Use Queue VIP instead.' },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({ where: { id: campaign.userId } });
    if (!dbUser) return NextResponse.json({ error: 'Campaign owner not found' }, { status: 404 });

    // Prevent concurrent duplicate cycles for the same campaign
    const existingActiveCycle = await prisma.cycleRun.findFirst({
      where: {
        campaignId: id,
        status: { in: ['QUEUED', 'RUNNING'] },
      },
      select: { id: true, status: true },
    });

    if (existingActiveCycle) {
      return NextResponse.json(
        {
          error: 'A discovery cycle is already queued or running for this campaign.',
          activeCycleId: existingActiveCycle.id,
          status: existingActiveCycle.status,
        },
        { status: 409 }
      );
    }

    const maxLeads = Math.min(
      100,
      Math.max(10, campaign.workspace?.leadsPerCycle || dbUser.leadsPerCycle || 20)
    );

    // Create a QUEUED cycle record in database so the mission is preserved
    const pendingCycle = await prisma.cycleRun.create({
      data: {
        campaignId: id,
        userId: campaign.userId,
        status: 'QUEUED',
        triggerType: 'MANUAL',
        leadsFound: 0,
        maxLeads,
      }
    });

    // Trigger GitHub Actions repository_dispatch
    const ghToken =
      process.env.GH_DISPATCH_TOKEN ||
      process.env.GITHUB_TOKEN ||
      process.env.GH_TOKEN ||
      process.env.GITHUB_PAT ||
      process.env.GITHUB_ACCESS_TOKEN;
    const ghRepo = process.env.GH_REPO?.trim() || 'Michael-Craft01/Chocolate';

    if (ghToken && ghRepo) {
      try {
        const dispatchRes = await fetch(`https://api.github.com/repos/${ghRepo}/dispatches`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            event_type: 'manual_cycle_trigger',
            client_payload: {
              campaign_id: id,
              user_id: campaign.userId,
              cycle_run_id: pendingCycle.id,
            }
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (dispatchRes.ok) {
          console.info(`[Cycles] Dispatched cycle for campaign ${id} to GitHub Actions (${ghRepo})`);
          return NextResponse.json(
            { message: 'Discovery cycle triggered on GitHub runner.', cycle: pendingCycle, dispatched: true },
            { status: 202 }
          );
        } else {
          const errText = await dispatchRes.text();
          console.warn(`[Cycles] GitHub dispatch responded with ${dispatchRes.status}: ${errText}`);
        }
      } catch (dispatchErr: unknown) {
        console.warn(`[Cycles] GitHub dispatch error: ${dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr)}`);
      }
    }

    return NextResponse.json(
      {
        message: 'Search cycle queued in database; runner dispatch unavailable and will be picked up on the next scheduled sweep.',
        cycle: pendingCycle,
        queued: true,
        dispatched: false,
      },
      { status: 202 }
    );

  } catch (error: unknown) {
    console.error('Cycle trigger error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Failed to start cycle' }, { status: 500 });
  }
}
