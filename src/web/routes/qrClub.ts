import express from 'express';
import type { ConsentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '../../lib/phone.js';
import {
    buildPublicOptInUrl,
    buildWelcomeMessagePreview,
    generateQrSlug,
    generateVoucherCode,
    getSafeHttpsUrl,
    isQrCodeAvailable,
    isValidQrSlug,
    normalizeVoucherCodeInput,
    sanitizeFirstName,
    SlidingWindowRateLimiter,
} from '../../lib/qrHelpers.js';
import { authenticate, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';

export const qrClubRouter = express.Router();

const publicReadLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 60 });
const publicOptInIpLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20 });
const publicOptInPhoneLimiter = new SlidingWindowRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 5 });

function getClientIp(req: express.Request): string {
    return req.ip || req.socket.remoteAddress || 'unknown';
}

function parsePageParam(value: unknown, fallback: number, max: number): number {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.min(max, parsed);
}

async function loadAuthorizedWorkspace(workspaceId: string, req: AuthenticatedRequest) {
    return prisma.clientWorkspace.findFirst({
        where: req.user!.role === 'ADMIN'
            ? { id: workspaceId }
            : { id: workspaceId, ownerId: req.user!.id },
        select: {
            id: true,
            name: true,
            slug: true,
            countryCode: true,
            googleReviewUrl: true,
            defaultPerkTitle: true,
            defaultPerkTerms: true,
            isActive: true,
        },
    });
}

const createQrCodeSchema = z.object({
    label: z.string().min(1).max(80),
    code: z.string().min(3).max(48).optional(),
    perkTitle: z.string().min(1).max(160),
    perkDescription: z.string().max(1000).optional().nullable(),
    termsText: z.string().max(1000).optional().nullable(),
    consentTextVersion: z.string().min(1).max(20).default('v1'),
    expiresAt: z.string().datetime().optional().nullable(),
});

const updateQrCodeSchema = z.object({
    label: z.string().min(1).max(80).optional(),
    perkTitle: z.string().min(1).max(160).optional(),
    perkDescription: z.string().max(1000).optional().nullable(),
    termsText: z.string().max(1000).optional().nullable(),
    consentTextVersion: z.string().min(1).max(20).optional(),
    isActive: z.boolean().optional(),
    expiresAt: z.string().datetime().optional().nullable(),
});

const publicOptInSchema = z.object({
    firstName: z.string().min(1).max(80),
    phone: z.string().min(6).max(32),
    birthdayMonth: z.preprocess(
        (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
        z.number().int().min(1).max(12).nullable()
    ).optional(),
    consentAccepted: z.literal(true, {
        message: 'Please accept WhatsApp messaging consent to join.',
    }),
});

// -----------------------------------------------------------------------------
// Authenticated Workspace Management Endpoints (QR / NFC Cards, Subscribers, Vouchers)
// -----------------------------------------------------------------------------

qrClubRouter.get(
    '/api/workspaces/:workspaceId/qr-codes',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const qrCodes = await prisma.qrCode.findMany({
                where: { workspaceId },
                orderBy: { createdAt: 'desc' },
                include: {
                    _count: { select: { subscribers: true, vouchers: true } },
                },
            });

            return res.json(
                qrCodes.map((qr) => ({
                    ...qr,
                    publicUrl: buildPublicOptInUrl(config.FRONTEND_URL, qr.code),
                }))
            );
        } catch (err) {
            logger.error({ err }, 'Failed to list QR codes');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

qrClubRouter.post(
    '/api/workspaces/:workspaceId/qr-codes',
    authenticate,
    validate(createQrCodeSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const body = req.body as z.infer<typeof createQrCodeSchema>;
            let code: string;
            if (body.code) {
                const candidate = body.code.trim().toLowerCase();
                if (!isValidQrSlug(candidate)) {
                    return res.status(400).json({
                        error: 'Invalid code format. Use 3-48 lowercase letters, digits, hyphens, or underscores.',
                    });
                }
                code = candidate;
            } else {
                code = generateQrSlug(`${workspace.slug}-${body.label}`);
            }

            const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

            const created = await prisma.$transaction(async (tx) => {
                const qr = await tx.qrCode.create({
                    data: {
                        workspaceId,
                        label: body.label.trim(),
                        code,
                        perkTitle: body.perkTitle.trim(),
                        perkDescription: body.perkDescription?.trim() || null,
                        termsText: body.termsText?.trim() || null,
                        consentTextVersion: body.consentTextVersion,
                        expiresAt,
                    },
                });

                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: 'qr_code.created',
                        targetType: 'QrCode',
                        targetId: qr.id,
                        metadata: { code: qr.code, label: qr.label },
                    },
                });

                return qr;
            });

            return res.status(201).json({
                ...created,
                publicUrl: buildPublicOptInUrl(config.FRONTEND_URL, created.code),
            });
        } catch (err: unknown) {
            const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
            if (code === 'P2002') {
                return res.status(409).json({ error: 'A QR/NFC card with this code already exists' });
            }
            logger.error({ err }, 'Failed to create QR code');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

qrClubRouter.patch(
    '/api/workspaces/:workspaceId/qr-codes/:qrCodeId',
    authenticate,
    validate(updateQrCodeSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const qrCodeId = String(req.params.qrCodeId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const existing = await prisma.qrCode.findFirst({ where: { id: qrCodeId, workspaceId } });
            if (!existing) return res.status(404).json({ error: 'QR/NFC card not found' });

            const body = req.body as z.infer<typeof updateQrCodeSchema>;
            const updateData: Record<string, unknown> = {};
            if (body.label !== undefined) updateData.label = body.label.trim();
            if (body.perkTitle !== undefined) updateData.perkTitle = body.perkTitle.trim();
            if (body.perkDescription !== undefined) updateData.perkDescription = body.perkDescription?.trim() || null;
            if (body.termsText !== undefined) updateData.termsText = body.termsText?.trim() || null;
            if (body.consentTextVersion !== undefined) updateData.consentTextVersion = body.consentTextVersion;
            if (body.isActive !== undefined) updateData.isActive = body.isActive;
            if (body.expiresAt !== undefined) updateData.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

            const updated = await prisma.$transaction(async (tx) => {
                const qr = await tx.qrCode.update({
                    where: { id: qrCodeId },
                    data: updateData,
                });
                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: 'qr_code.updated',
                        targetType: 'QrCode',
                        targetId: qr.id,
                        metadata: { updatedFields: Object.keys(updateData) },
                    },
                });
                return qr;
            });

            return res.json({
                ...updated,
                publicUrl: buildPublicOptInUrl(config.FRONTEND_URL, updated.code),
            });
        } catch (err) {
            logger.error({ err }, 'Failed to update QR code');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

qrClubRouter.get(
    '/api/workspaces/:workspaceId/subscribers',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const page = parsePageParam(req.query.page, 1, 10_000);
            const limit = parsePageParam(req.query.limit, 50, 100);
            const consentStatus: ConsentStatus | undefined =
                req.query.consentStatus === 'OPTED_IN' || req.query.consentStatus === 'OPTED_OUT'
                    ? req.query.consentStatus
                    : undefined;
            const birthdayMonthRaw = req.query.birthdayMonth ? Number.parseInt(String(req.query.birthdayMonth), 10) : NaN;
            const birthdayMonth = Number.isInteger(birthdayMonthRaw) && birthdayMonthRaw >= 1 && birthdayMonthRaw <= 12
                ? birthdayMonthRaw
                : undefined;
            const tag = typeof req.query.tag === 'string' && req.query.tag.trim() ? req.query.tag.trim().slice(0, 40) : undefined;

            const where: Prisma.SubscriberWhereInput = {
                workspaceId,
                ...(consentStatus ? { consentStatus } : {}),
                ...(birthdayMonth ? { birthdayMonth } : {}),
                ...(tag ? { tags: { has: tag } } : {}),
            };

            const [subscribers, total] = await Promise.all([
                prisma.subscriber.findMany({
                    where,
                    orderBy: { createdAt: 'desc' },
                    skip: (page - 1) * limit,
                    take: limit,
                    include: {
                        qrCode: { select: { id: true, label: true, code: true } },
                        _count: { select: { vouchers: true } },
                    },
                }),
                prisma.subscriber.count({ where }),
            ]);

            return res.json({
                subscribers,
                pagination: { page, limit, totalPages: Math.ceil(total / limit), total },
            });
        } catch (err) {
            logger.error({ err }, 'Failed to list subscribers');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

qrClubRouter.get(
    '/api/workspaces/:workspaceId/vouchers',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const page = parsePageParam(req.query.page, 1, 10_000);
            const limit = parsePageParam(req.query.limit, 50, 100);
            const status = ['ISSUED', 'REDEEMED', 'EXPIRED', 'VOID'].includes(String(req.query.status || ''))
                ? (String(req.query.status) as 'ISSUED' | 'REDEEMED' | 'EXPIRED' | 'VOID')
                : undefined;

            const where = {
                workspaceId,
                ...(status ? { status } : {}),
            };

            const [vouchers, total, issuedCount, redeemedCount] = await Promise.all([
                prisma.voucher.findMany({
                    where,
                    orderBy: { createdAt: 'desc' },
                    skip: (page - 1) * limit,
                    take: limit,
                    include: {
                        subscriber: { select: { id: true, firstName: true, phoneE164: true } },
                        qrCode: { select: { id: true, label: true, code: true } },
                    },
                }),
                prisma.voucher.count({ where }),
                prisma.voucher.count({ where: { workspaceId, status: 'ISSUED' } }),
                prisma.voucher.count({ where: { workspaceId, status: 'REDEEMED' } }),
            ]);

            return res.json({
                vouchers,
                stats: { issuedCount, redeemedCount },
                pagination: { page, limit, totalPages: Math.ceil(total / limit), total },
            });
        } catch (err) {
            logger.error({ err }, 'Failed to list vouchers');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// Atomic single-use voucher redemption (prevents concurrent double-redemption)
qrClubRouter.post(
    '/api/workspaces/:workspaceId/vouchers/:code/redeem',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

            const code = normalizeVoucherCodeInput(req.params.code);
            if (!code) {
                return res.status(400).json({ error: 'Invalid voucher code format' });
            }

            const now = new Date();
            const result = await prisma.$transaction(async (tx) => {
                const updated = await tx.voucher.updateMany({
                    where: {
                        workspaceId,
                        code,
                        status: 'ISSUED',
                        OR: [
                            { expiresAt: null },
                            { expiresAt: { gt: now } },
                        ],
                    },
                    data: {
                        status: 'REDEEMED',
                        redeemedAt: now,
                        redeemedByUserId: req.user!.id,
                    },
                });

                if (updated.count === 1) {
                    const voucher = await tx.voucher.findUnique({
                        where: { code },
                        include: { subscriber: { select: { firstName: true } } },
                    });
                    await tx.auditLog.create({
                        data: {
                            workspaceId,
                            actorUserId: req.user!.id,
                            action: 'voucher.redeemed',
                            targetType: 'Voucher',
                            targetId: voucher?.id ?? code,
                            metadata: { code },
                        },
                    });
                    return { redeemed: true as const, voucher };
                }

                const existing = await tx.voucher.findFirst({
                    where: { workspaceId, code },
                    select: { status: true, expiresAt: true, redeemedAt: true },
                });
                return { redeemed: false as const, existing };
            });

            if (result.redeemed) {
                return res.json({ success: true, voucher: result.voucher });
            }

            if (!result.existing) {
                return res.status(404).json({ error: 'Voucher not found' });
            }
            if (result.existing.status === 'REDEEMED') {
                return res.status(409).json({
                    error: 'Voucher has already been redeemed',
                    redeemedAt: result.existing.redeemedAt,
                });
            }
            if (result.existing.expiresAt && result.existing.expiresAt.getTime() <= now.getTime()) {
                return res.status(410).json({ error: 'Voucher has expired' });
            }
            return res.status(409).json({ error: `Voucher cannot be redeemed (status: ${result.existing.status})` });
        } catch (err) {
            logger.error({ err }, 'Failed to redeem voucher');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// -----------------------------------------------------------------------------
// Public NFC / QR Diner Endpoints (Strictly Rate-Limited, Zero Internal Leaks)
// -----------------------------------------------------------------------------

qrClubRouter.get('/api/public/qr/:code', async (req, res) => {
    const ip = getClientIp(req);
    const limitCheck = publicReadLimiter.check(`qr_read:${ip}`);
    if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    }

    const code = String(req.params.code || '').trim().toLowerCase();
    if (!isValidQrSlug(code)) {
        return res.status(404).json({ error: 'Card not found' });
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
                    },
                },
            },
        });

        if (!qr || !isQrCodeAvailable(qr)) {
            return res.status(404).json({ error: 'This card is inactive or expired' });
        }

        // Fire-and-forget scan counter increment so slow writes don't delay mobile page render
        prisma.qrCode.update({
            where: { id: qr.id },
            data: { scanCount: { increment: 1 } },
        }).catch((err) => logger.warn({ err, qrCodeId: qr.id }, 'Failed to increment QR scanCount'));

        return res.json({
            code: qr.code,
            label: qr.label,
            workspaceName: qr.workspace.name,
            countryCode: qr.workspace.countryCode,
            perkTitle: qr.perkTitle,
            perkDescription: qr.perkDescription,
            termsText: qr.termsText,
            consentTextVersion: qr.consentTextVersion,
            googleReviewUrl: getSafeHttpsUrl(qr.workspace.googleReviewUrl),
        });
    } catch (err) {
        logger.error({ err }, 'Public QR lookup failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

qrClubRouter.post(
    '/api/public/qr/:code/opt-in',
    validate(publicOptInSchema),
    async (req, res) => {
        const ip = getClientIp(req);
        const ipLimit = publicOptInIpLimiter.check(`qr_optin_ip:${ip}`);
        if (!ipLimit.allowed) {
            res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
            return res.status(429).json({ error: 'Too many submissions. Please try again in a few minutes.' });
        }

        const code = String(req.params.code || '').trim().toLowerCase();
        if (!isValidQrSlug(code)) {
            return res.status(404).json({ error: 'Card not found' });
        }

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
                return res.status(404).json({ error: 'This card is inactive or expired' });
            }

            const body = req.body as z.infer<typeof publicOptInSchema>;
            const firstName = sanitizeFirstName(body.firstName);
            if (!firstName) {
                return res.status(400).json({ error: 'Please enter a valid first name.' });
            }

            let phoneE164: string;
            try {
                phoneE164 = normalizePhoneToE164(body.phone, qr.workspace.countryCode || 'ZW');
            } catch (err) {
                if (err instanceof PhoneValidationError) {
                    return res.status(400).json({ error: err.message });
                }
                throw err;
            }

            const phoneLimit = publicOptInPhoneLimiter.check(`qr_optin_phone:${code}:${phoneE164}`);
            if (!phoneLimit.allowed) {
                res.setHeader('Retry-After', String(phoneLimit.retryAfterSeconds));
                return res.status(429).json({ error: 'You already submitted recently. Please check your confirmation above.' });
            }

            // Enforce hard suppression blocks (global, SPAM_REPORT, LEGAL_REQUEST, MANUAL_BLOCK).
            // Only workspace-level USER_STOP may be reversed by an explicit fresh opt-in form submission.
            const suppressions = await prisma.suppressionEntry.findMany({
                where: {
                    phoneE164,
                    OR: [
                        { workspaceId: null },
                        { workspaceId: qr.workspace.id },
                    ],
                },
                select: { id: true, workspaceId: true, reason: true },
            });

            const hasHardBlock = suppressions.some(
                (s) => s.workspaceId === null || s.reason !== 'USER_STOP'
            );
            if (hasHardBlock) {
                return res.status(403).json({
                    error: 'This phone number cannot be enrolled. Please speak with staff for assistance.',
                });
            }

            const hasWorkspaceStop = suppressions.some(
                (s) => s.workspaceId === qr.workspace.id && s.reason === 'USER_STOP'
            );

            const now = new Date();
            const safeReviewUrl = getSafeHttpsUrl(qr.workspace.googleReviewUrl);

            // Look up optional connected VIP_BROADCAST WhatsApp account for queuing welcome message
            const vipAccount = await prisma.whatsAppAccount.findFirst({
                where: {
                    workspaceId: qr.workspace.id,
                    purpose: 'VIP_BROADCAST',
                    status: 'CONNECTED',
                },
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

            // Retry the whole transaction on rare P2002 voucher-code collisions so PostgreSQL
            // never attempts subsequent queries inside an aborted transaction (25P02).
            for (let attempt = 0; attempt < 5; attempt++) {
                try {
                    txResult = await prisma.$transaction(async (tx) => {
                        if (hasWorkspaceStop) {
                            await tx.suppressionEntry.deleteMany({
                                where: {
                                    workspaceId: qr.workspace.id,
                                    phoneE164,
                                    reason: 'USER_STOP',
                                },
                            });
                        }

                        const subscriber = await tx.subscriber.upsert({
                            where: {
                                workspaceId_phoneE164: {
                                    workspaceId: qr.workspace.id,
                                    phoneE164,
                                },
                            },
                            update: {
                                firstName,
                                ...(body.birthdayMonth !== undefined ? { birthdayMonth: body.birthdayMonth } : {}),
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
                                phoneE164,
                                birthdayMonth: body.birthdayMonth ?? null,
                                consentStatus: 'OPTED_IN',
                                consentTimestamp: now,
                                consentSource: `qr:${qr.code}`,
                                consentTextVersion: qr.consentTextVersion,
                            },
                        });

                        // Prevent duplicate voucher farming from the same QR/NFC card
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
                                    templateParams: {
                                        bodyVariables: [firstName, voucher.code, qr.perkTitle],
                                    },
                                    // Auto-queue ONLY when a CONNECTED VIP_BROADCAST account + APPROVED template exist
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
                    const errCode = typeof err === 'object' && err !== null && 'code' in err
                        ? String((err as { code?: unknown }).code)
                        : '';
                    if (errCode !== 'P2002' || attempt === 4) {
                        throw err;
                    }
                }
            }

            if (!txResult) {
                throw new Error('Failed to issue voucher after retries');
            }

            return res.status(txResult.alreadyIssued ? 200 : 201).json({
                workspaceName: qr.workspace.name,
                firstName,
                perkTitle: qr.perkTitle,
                termsText: qr.termsText,
                voucherCode: txResult.voucher.code,
                alreadyIssued: txResult.alreadyIssued,
                welcomeQueued: txResult.welcomeQueued,
                googleReviewUrl: safeReviewUrl,
            });
        } catch (err) {
            logger.error({ err }, 'Public QR opt-in failed');
            return res.status(500).json({ error: 'Unable to complete sign-up right now. Please try again.' });
        }
    }
);
