import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/server/http';
import {
  getSafeHttpsUrl,
  isQrCodeAvailable,
  isValidQrSlug,
  SlidingWindowRateLimiter,
} from '@/lib/server/qrHelpers';
import { normalizeStoredMicrosite } from '@/lib/server/microsite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const publicReadLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 60 });

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const ip = getClientIp(req);
  const limitCheck = publicReadLimiter.check(`qr_read:${ip}`);
  if (!limitCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(limitCheck.retryAfterSeconds) } }
    );
  }

  const { code: rawCode } = await params;
  const code = (rawCode || '').trim().toLowerCase();
  if (!isValidQrSlug(code)) {
    return NextResponse.json({ error: 'Card not found' }, { status: 404 });
  }

  try {
    const qr = await prisma.qrCode.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        label: true,
        perkTitle: true,
        perkDescription: true,
        termsText: true,
        consentTextVersion: true,
        isActive: true,
        expiresAt: true,
        workspace: {
          select: {
            name: true,
            isActive: true,
            countryCode: true,
            googleReviewUrl: true,
            micrositeConfig: true,
          },
        },
      },
    });

    if (!qr || !isQrCodeAvailable(qr)) {
      return NextResponse.json({ error: 'This card is inactive or expired' }, { status: 404 });
    }

    // Best-effort scan counter increment (never block mobile page render)
    prisma.qrCode
      .update({ where: { id: qr.id }, data: { scanCount: { increment: 1 } } })
      .catch(() => {});

    return NextResponse.json({
      code: qr.code,
      label: qr.label,
      workspaceName: qr.workspace.name,
      countryCode: qr.workspace.countryCode,
      perkTitle: qr.perkTitle,
      perkDescription: qr.perkDescription,
      termsText: qr.termsText,
      consentTextVersion: qr.consentTextVersion,
      googleReviewUrl: getSafeHttpsUrl(qr.workspace.googleReviewUrl),
      microsite: normalizeStoredMicrosite(qr.workspace.micrositeConfig),
    });
  } catch (err) {
    console.error('Public QR lookup failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
