import { after, NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp, getPrismaErrorCode, readJsonObject } from '@/lib/server/http';
import { computeRetryBackoffMs } from '@/lib/server/pacingHelpers';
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
import { sendTemplateMessage, WhatsAppSendError } from '@/lib/server/whatsappCloudService';
import { alignTemplateBodyVariables } from '@/lib/server/whatsappHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Shared restaurant guest Wi-Fi NAT needs headroom for peak Friday dinner service,
// while per-phone throttling still prevents duplicate spam from any single device.
const publicOptInIpLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 120 });
const publicOptInPhoneLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 5 });

async function dispatchWelcomeImmediately(params: {
  outboundMessageId: string;
  whatsappAccountId: string;
  templateId: string;
  recipientPhoneE164: string;
  subscriberId: string;
  bodyVariables: string[];
}): Promise<void> {
  const now = new Date();
  const claimed = await prisma.outboundMessage.updateMany({
    where: {
      id: params.outboundMessageId,
      status: 'QUEUED',
    },
    data: {
      status: 'SENDING',
      attempts: { increment: 1 },
      updatedAt: now,
    },
  });

  if (claimed.count !== 1) return;

  try {
    const sendResult = await sendTemplateMessage({
      whatsappAccountId: params.whatsappAccountId,
      templateId: params.templateId,
      recipientPhone: params.recipientPhoneE164,
      messageKind: 'VIP_WELCOME',
      subscriberId: params.subscriberId,
      bodyVariables: params.bodyVariables,
      enforceDailyCap: false,
    });

    await prisma.$transaction([
      prisma.outboundMessage.update({
        where: { id: params.outboundMessageId },
        data: {
          status: 'SENT',
          metaMessageId: sendResult.metaMessageId,
          sentAt: now,
          nextRetryAt: null,
          lastError: null,
        },
      }),
      prisma.whatsAppAccount.update({
        where: { id: params.whatsappAccountId },
        data: { lastSentAt: now },
      }),
    ]);
  } catch (err) {
    const isSendErr = err instanceof WhatsAppSendError;
    const message = err instanceof Error ? err.message : 'Immediate welcome dispatch failed';
    if (isSendErr && err.suppressed) {
      await prisma.outboundMessage.update({
        where: { id: params.outboundMessageId },
        data: { status: 'SUPPRESSED', lastError: message.slice(0, 500) },
      });
    } else if (isSendErr && err.retryable) {
      await prisma.outboundMessage.update({
        where: { id: params.outboundMessageId },
        data: {
          status: 'QUEUED',
          nextRetryAt: new Date(Date.now() + computeRetryBackoffMs(1)),
          lastError: message.slice(0, 500),
        },
      });
    } else {
      await prisma.outboundMessage.update({
        where: { id: params.outboundMessageId },
        data: { status: 'FAILED', lastError: message.slice(0, 500) },
      });
    }
  }
}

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

    // Never allow an unauthenticated public form to erase an existing suppression or USER_STOP opt-out.
    if (suppressions.length > 0) {
      const onlyUserStop = suppressions.every(
        (s) => s.workspaceId === qr.workspace.id && s.reason === 'USER_STOP'
      );
      return NextResponse.json(
        {
          error: onlyUserStop
            ? 'This phone number previously opted out of WhatsApp messages. Please speak with restaurant staff to re-enable your VIP pass.'
            : 'This phone number cannot be enrolled. Please speak with staff for assistance.',
        },
        { status: 403 }
      );
    }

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
          select: { id: true, bodyText: true },
        })
      : null;

    let txResult: {
      subscriberId: string;
      voucher: { id: string; code: string; status: string };
      alreadyIssued: boolean;
      alreadyRedeemed: boolean;
      welcomeQueued: boolean;
      outboundMessageId: string | null;
      alignedBodyVariables: string[];
    } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        txResult = await prisma.$transaction(async (tx) => {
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

          // Prevent post-redemption infinite voucher farming: check both ISSUED and REDEEMED for this card.
          let voucher = await tx.voucher.findFirst({
            where: {
              workspaceId: qr.workspace.id,
              subscriberId: subscriber.id,
              qrCodeId: qr.id,
              status: { in: ['ISSUED', 'REDEEMED'] },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, code: true, status: true },
          });

          const alreadyIssued = Boolean(voucher);
          const alreadyRedeemed = voucher?.status === 'REDEEMED';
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
              select: { id: true, code: true, status: true },
            });
          }

          let welcomeQueued = false;
          let outboundMessageId: string | null = null;
          let alignedBodyVariables: string[] = [];

          if (!alreadyIssued) {
            const idempotencyKey = `vip_welcome:${qr.workspace.id}:${subscriber.id}:${voucher.id}`;
            const bodyText = buildWelcomeMessagePreview({
              firstName,
              workspaceName: qr.workspace.name,
              perkTitle: qr.perkTitle,
              voucherCode: voucher.code,
              googleReviewUrl: safeReviewUrl,
            });

            alignedBodyVariables = welcomeTemplate
              ? alignTemplateBodyVariables(
                  welcomeTemplate.bodyText,
                  [firstName, voucher.code, qr.perkTitle],
                  firstName
                )
              : [firstName, voucher.code, qr.perkTitle];

            const outbound = await tx.outboundMessage.upsert({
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
                templateParams: { bodyVariables: alignedBodyVariables },
                status: vipAccount && welcomeTemplate ? 'QUEUED' : 'PENDING_APPROVAL',
                idempotencyKey,
                scheduledAt: now,
              },
              select: { id: true },
            });
            outboundMessageId = outbound.id;
            welcomeQueued = Boolean(vipAccount && welcomeTemplate);
          }

          await tx.auditLog.create({
            data: {
              workspaceId: qr.workspace.id,
              action: 'subscriber.qr_opted_in',
              targetType: 'Subscriber',
              targetId: subscriber.id,
              metadata: {
                qrCode: qr.code,
                phoneMasked: maskPhoneForLog(phoneE164),
                alreadyIssued,
                alreadyRedeemed,
                welcomeQueued,
              },
            },
          });

          return {
            subscriberId: subscriber.id,
            voucher,
            alreadyIssued,
            alreadyRedeemed,
            welcomeQueued,
            outboundMessageId,
            alignedBodyVariables,
          };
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

    // Send transactional dinner-table VIP_WELCOME immediately after response (falls back to QUEUED on transient error).
    if (txResult.welcomeQueued && txResult.outboundMessageId && vipAccount && welcomeTemplate) {
      const dispatchPayload = {
        outboundMessageId: txResult.outboundMessageId,
        whatsappAccountId: vipAccount.id,
        templateId: welcomeTemplate.id,
        recipientPhoneE164: phoneE164,
        subscriberId: txResult.subscriberId,
        bodyVariables: txResult.alignedBodyVariables,
      };
      after(async () => {
        try {
          await dispatchWelcomeImmediately(dispatchPayload);
        } catch (err) {
          console.warn(
            JSON.stringify({
              event: 'qr.welcome_immediate_dispatch_error',
              outboundMessageId: dispatchPayload.outboundMessageId,
              error: err instanceof Error ? err.message.slice(0, 200) : 'Unknown error',
            })
          );
        }
      });
    }

    return NextResponse.json(
      {
        workspaceName: qr.workspace.name,
        firstName,
        perkTitle: qr.perkTitle,
        termsText: qr.termsText,
        voucherCode: txResult.voucher.code,
        alreadyIssued: txResult.alreadyIssued,
        alreadyRedeemed: txResult.alreadyRedeemed,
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
