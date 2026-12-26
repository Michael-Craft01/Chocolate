import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, authError } from '@/lib/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  automationMode: true,
  autoRunFrequency: true,
  createdAt: true,
  profile: {
    select: {
      companyName: true,
      industry: true,
      website: true,
      defaultSenderName: true,
      defaultSenderRole: true,
      onboardingComplete: true,
    },
  },
} as const;

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return authError();

  try {
    // Mirror authenticated Supabase user with safe, least-privilege defaults.
    // ADMIN role and higher limits are granted explicitly in the database / Operations panel.
    const dbUser = await prisma.user.upsert({
      where: { id: user.id },
      update: { email: user.email ?? undefined },
      create: {
        id: user.id,
        email: user.email,
        role: 'CLIENT',
        tier: 'FREE',
        dailyLimit: 10,
        maxCampaigns: 1,
        leadsPerCycle: 10,
        cyclesRemaining: 0,
        monthlyCycleLimit: 0,
        automationMode: 'MANUAL',
        autoRunFrequency: 'MANUAL',
        paymentStatus: 'free',
      },
      select: SAFE_USER_SELECT,
    });

    return NextResponse.json(dbUser, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('API Error in /api/me:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
