import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { parsePositiveIntParam } from '@/lib/server/csvSecurity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaignId')?.trim() || undefined;
    const page = parsePositiveIntParam(searchParams.get('page'), { fallback: 1, min: 1, max: 10000 });
    const limit = parsePositiveIntParam(searchParams.get('limit'), { fallback: 50, min: 1, max: 100 });

    const campaignFilter: Prisma.CampaignWhereInput = {
      ...(auth.ctx.role === 'ADMIN' ? {} : { userId: auth.ctx.id }),
      ...(campaignId ? { id: campaignId } : {}),
    };
    const where: Prisma.LeadWhereInput = { campaign: campaignFilter };

    const [leads, totalLeads] = await Promise.all([
      prisma.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          business: true,
          campaign: {
            select: {
              id: true,
              name: true,
              status: true,
              companyName: true,
              senderName: true,
              senderRole: true,
              targetCountry: true,
              locations: true,
              industries: true,
              productName: true,
              productDescription: true,
              targetPainPoints: true,
              outreachTone: true,
              ctaLink: true
            }
          },
          cycleRun: true
        }
      }),
      prisma.lead.count({ where })
    ]);

    return NextResponse.json({
      leads,
      pagination: { page, limit, totalPages: Math.ceil(totalLeads / limit), totalLeads }
    });
  } catch (error) {
    console.error('API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
