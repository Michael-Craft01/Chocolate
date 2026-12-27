import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { sanitizeCsvCell } from '@/lib/server/csvSecurity';
import { Parser } from 'json2csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_EXPORT_ROWS = 5000;

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const campaignId = req.nextUrl.searchParams.get('campaignId')?.trim();

    const campaignFilter: Prisma.CampaignWhereInput = {
      ...(auth.ctx.role === 'ADMIN' ? {} : { userId: auth.ctx.id }),
      ...(campaignId && campaignId !== 'ALL' ? { id: campaignId } : {}),
    };
    const where: Prisma.LeadWhereInput = { campaign: campaignFilter };

    const rows = await prisma.lead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS + 1,
      include: { business: true },
    });

    const truncated = rows.length > MAX_EXPORT_ROWS;
    const leads = truncated ? rows.slice(0, MAX_EXPORT_ROWS) : rows;

    type LeadExportRow = (typeof leads)[number];
    const fields = [
      { label: 'Business Name', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.name) },
      { label: 'Industry', value: (row: LeadExportRow) => sanitizeCsvCell(row.industry) },
      { label: 'Phone', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.phone) },
      { label: 'Email', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.email) },
      { label: 'Website', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.website) },
      { label: 'Contact Status', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.contactStatus) },
      { label: 'Best Contact Channel', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.bestContactChannel) },
      { label: 'Contact Confidence', value: (row: LeadExportRow) => sanitizeCsvCell(row.business?.contactConfidence) },
      {
        label: 'Contact Pages',
        value: (row: LeadExportRow) =>
          sanitizeCsvCell(Array.isArray(row.business?.contactPages) ? row.business.contactPages.join(' | ') : ''),
      },
      {
        label: 'Social Profiles',
        value: (row: LeadExportRow) =>
          sanitizeCsvCell(Array.isArray(row.business?.socialProfiles) ? row.business.socialProfiles.join(' | ') : ''),
      },
      {
        label: 'People To Contact',
        value: (row: LeadExportRow) =>
          sanitizeCsvCell(
            Array.isArray(row.business?.decisionMakers)
              ? row.business.decisionMakers
                  .map((p: unknown) => {
                    if (!p || typeof p !== 'object') return '';
                    const rec = p as Record<string, unknown>;
                    return [rec.name, rec.role].filter(Boolean).join(' - ');
                  })
                  .filter(Boolean)
                  .join(' | ')
              : ''
          ),
      },
      { label: 'Pain Point', value: (row: LeadExportRow) => sanitizeCsvCell(row.painPoint) },
      { label: 'Suggested Message', value: (row: LeadExportRow) => sanitizeCsvCell(row.suggestedMessage) },
    ];

    const json2csvParser = new Parser({ fields });
    const csv = json2csvParser.parse(leads);

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="leads.csv"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Export-Truncated': truncated ? 'true' : 'false',
      },
    });
  } catch (error) {
    console.error('API Error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
