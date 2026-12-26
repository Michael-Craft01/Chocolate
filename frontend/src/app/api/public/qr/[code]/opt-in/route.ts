import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp, getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '@/lib/server/phone';
import {
  buildWelcomeMessagePreview,
  generateVoucherCode,
  getSafeHttpsUrl,
  isQrCodeAvailable,
  isValidQrSlug,
  sanitizeFirstName,
  SlidingWindowRateLimiter,
} from '@/lib/server/qrHelpers';
import { validatePublicOptIn } from '@/lib/server/validators';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const publicOptInIpLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20 });
const publicOptInPhoneLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 5 });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const ip = getClientIp(req);
  const ipLimit = publicOptInIpLimiter.check(`qr_optin_ip:${ip}`);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many submissions. Please try again in a few minutes.' },
      { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSeconds) } }
    );
  }

  const { code: rawCode } = await params;
  const code = (rawCode || '').trim().toLowerCase();
  if (!isValidQrSlug(code)) {
    return NextResponse.json({ error: 'Card not found' }, { status: 404 });
  }

  const bodyRes = await readJsonObject(req, 16 * 1024);
  if (bodyRes.error !== null) return NextResponse.json({ error: bodyRes.error }, { status: 400 });

  const parsed = validatePublicOptIn(bodyRes.data);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const qr = await prisma.qrCode.findUnique({
      where: { code },
      include: {
        workspace: {
          select: {
            id: true,
            name: true,
            slug: true,
            countryCode: true,
            googleReviewUrl: true,
            isActive: true,
          },
        },
      },
    });

    if (!qr || !isQrCodeAvailable(qr)) {
      return NextResponse.json({ error: 'This card is inactive or expired' }, { status: 404 });
    }

    const firstName = sanitizeFirstName(parsed.data.firstName);
    if (!firstName) {
      return NextResponse.json({ error: 'Please enter a valid first name.' }, { status: 400 });
    }

    let phoneE164: string;
    try {
      phoneE164 = normalizePhoneToE164(parsed.data.phone, qr.workspace.countryCode || 'ZW');
    } catch (err) {
      if (err instanceof PhoneValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }

    const phoneLimit = publicOptInPhoneLimiter.check(`qr_optin_phone:${code}:${phoneE164}`);
    if (!phoneLimit.allowed) {
      return NextResponse.json(
        { error: 'You already submitted recently. Please check your confirmation above.' },
        { status: 429, headers: { 'Retry-After': String(phoneLimit.retryAfterSeconds) } }
      );
    }

    const suppressions = await prisma.suppressionEntry.findMany({
      where: {
        phoneE164,
        OR: [{ workspaceId: null }, { workspaceId: qr.workspace.id }],
      },
      select: { id: true, workspaceId: true, reason: true },
    });

    const hasHardBlock = suppressions.some((s) => s.workspaceId === null || s.reason !== 'USER_STOP');
    if (hasHardBlock) {
      return NextResponse.json(
        { error: 'This phone number cannot be enrolled. Please speak with staff for assistance.' },
        { status: 403 }
      );
    }

    const hasWorkspaceStop = suppressions.some(
      (s) => s.workspaceId === qr.workspace.id && s.reason === 'USER_STOP'
    );

    const now = new Date();
    const safeReviewUrl = getSafeHttpsUrl(qr.workspace.googleReviewUrl);

    const vipAccount = await prisma.whatsAppAccount.findFirst({
      where: { workspaceId: qr.workspace.id, purpose: 'VIP_BROADCAST', status: 'CONNECTED' },
      select: { id: true },
    });

    const welcomeTemplate = vipAccount
      ? await prisma.messageTemplate.findFirst({
          where: {
            workspaceId: qr.workspace.id,
            whatsappAccountId: vipAccount.id,
            status: 'APPROVED',
            name: { startsWith: 'vip_welcome' },
          },
          select: { id: true },
        })
      : null;

    let txResult: { voucher: { id: string; code: string }; alreadyIssued: boolean; welcomeQueued: boolean } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        txResult = await prisma.$transaction(async (tx) => {
          if (hasWorkspaceStop) {
            await tx.suppressionEntry.deleteMany({
              where: { workspaceId: qr.workspace.id, phoneE164, reason: 'USER_STOP' },
            });
          }

          const hasDishes =
            parsed.data.favoriteDishes !== undefined && parsed.data.favoriteDishes.length > 0;
          const hasReviewNote =
            parsed.data.reviewNote !== undefined && parsed.data.reviewNote !== null;

          const subscriber = await tx.subscriber.upsert({
            where: { workspaceId_phoneE164: { workspaceId: qr.workspace.id, phoneE164 } },
            update: {
              firstName,
              ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
              ...(parsed.data.birthdayMonth !== undefined ? { birthdayMonth: parsed.data.birthdayMonth } : {}),
              ...(hasDishes ? { favoriteDishes: parsed.data.favoriteDishes } : {}),
              ...(parsed.data.reviewRating !== undefined ? { reviewRating: parsed.data.reviewRating } : {}),
              ...(hasReviewNote ? { reviewNote: parsed.data.reviewNote } : {}),
              consentStatus: 'OPTED_IN',
              consentTimestamp: now,
              consentSource: `qr:${qr.code}`,
              consentTextVersion: qr.consentTextVersion,
              optedOutAt: null,
              optOutReason: null,
            },
            create: {
              workspaceId: qr.workspace.id,
              qrCodeId: qr.id,
              firstName,
              fullName: parsed.data.fullName ?? firstName,
              phoneE164,
              birthdayMonth: parsed.data.birthdayMonth ?? null,
              favoriteDishes: parsed.data.favoriteDishes ?? [],
              reviewRating: parsed.data.reviewRating ?? null,
              reviewNote: parsed.data.reviewNote ?? null,
              consentStatus: 'OPTED_IN',
              consentTimestamp: now,
              consentSource: `qr:${qr.code}`,
              consentTextVersion: qr.consentTextVersion,
            },
          });

          let voucher = await tx.voucher.findFirst({
            where: {
              workspaceId: qr.workspace.id,
              subscriberId: subscriber.id,
              qrCodeId: qr.id,
              status: 'ISSUED',
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, code: true },
          });

          const alreadyIssued = Boolean(voucher);
          if (!voucher) {
            voucher = await tx.voucher.create({
              data: {
                workspaceId: qr.workspace.id,
                subscriberId: subscriber.id,
                qrCodeId: qr.id,
                code: generateVoucherCode(qr.workspace.slug),
                title: qr.perkTitle,
                status: 'ISSUED',
                expiresAt: qr.expiresAt,
              },
              select: { id: true, code: true },
            });
          }

          let welcomeQueued = false;
          if (!alreadyIssued) {
            const idempotencyKey = `vip_welcome:${qr.workspace.id}:${subscriber.id}:${voucher.id}`;
            const bodyText = buildWelcomeMessagePreview({
              firstName,
              workspaceName: qr.workspace.name,
              perkTitle: qr.perkTitle,
              voucherCode: voucher.code,
              googleReviewUrl: safeReviewUrl,
            });

            await tx.outboundMessage.upsert({
              where: { idempotencyKey },
              update: {},
              create: {
                workspaceId: qr.workspace.id,
                whatsappAccountId: vipAccount?.id ?? null,
                subscriberId: subscriber.id,
                templateId: welcomeTemplate?.id ?? null,
                recipientPhoneE164: phoneE164,
                channel: 'WHATSAPP_CLOUD_API',
                messageKind: 'VIP_WELCOME',
                bodyText,
                templateParams: { bodyVariables: [firstName, voucher.code, qr.perkTitle] },
                status: vipAccount && welcomeTemplate ? 'QUEUED' : 'PENDING_APPROVAL',
                idempotencyKey,
                scheduledAt: now,
              },
            });
            welcomeQueued = Boolean(vipAccount && welcomeTemplate);
          }

          await tx.auditLog.create({
            data: {
              workspaceId: qr.workspace.id,
              action: hasWorkspaceStop ? 'subscriber.qr_re_opted_in' : 'subscriber.qr_opted_in',
              targetType: 'Subscriber',
              targetId: subscriber.id,
              metadata: {
                qrCode: qr.code,
                phoneMasked: maskPhoneForLog(phoneE164),
                alreadyIssued,
                welcomeQueued,
              },
            },
          });

          return { voucher, alreadyIssued, welcomeQueued };
        });
        break;
      } catch (err: unknown) {
        if (getPrismaErrorCode(err) !== 'P2002' || attempt === 4) {
          throw err;
        }
      }
    }

    if (!txResult) {
      throw new Error('Failed to issue voucher after retries');
    }

    return NextResponse.json(
      {
        workspaceName: qr.workspace.name,
        firstName,
        perkTitle: qr.perkTitle,
        termsText: qr.termsText,
        voucherCode: txResult.voucher.code,
        alreadyIssued: txResult.alreadyIssued,
        welcomeQueued: txResult.welcomeQueued,
        googleReviewUrl: safeReviewUrl,
      },
      { status: txResult.alreadyIssued ? 200 : 201 }
    );
  } catch (err) {
    console.error('Public QR opt-in failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Unable to complete sign-up right now. Please try again.' },
      { status: 500 }
    );
  }
}
