import express from 'express';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { computeLocalDayStartUtc, redactWhatsAppAccount } from '../../lib/whatsappHelpers.js';
import { recommendGapRange } from '../../lib/pacingHelpers.js';
import { findStaleCoexistenceAccounts, runSpacedDispatchTick } from '../../services/spacedDispatchWorker.js';
import { authenticate, requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';

export const adminRouter = express.Router();

// Every route under /api/admin requires authenticated ADMIN role.
adminRouter.use('/api/admin', authenticate, requireAdmin);

const createWorkspaceSchema = z.object({
    ownerId: z.string().min(1),
    name: z.string().min(1).max(120),
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'slug must be lowercase alphanumeric with hyphens'),
    industry: z.string().min(1).max(60).default('RESTAURANT'),
    timezone: z.string().min(1).max(64).default('Africa/Harare'),
    countryCode: z.string().length(2).default('ZW'),
    googleReviewUrl: z.string().url().refine((u) => u.startsWith('https://'), 'Must be HTTPS').optional().nullable(),
    defaultPerkTitle: z.string().max(160).optional().nullable(),
    defaultPerkTerms: z.string().max(1000).optional().nullable(),
    monthlyB2bTarget: z.number().int().min(0).max(10_000).default(200),
    dailyLeadLimit: z.number().int().min(0).max(500).default(20),
    leadsPerCycle: z.number().int().min(1).max(200).default(10),
    autoDiscoveryEnabled: z.boolean().default(false),
});

const updateWorkspaceLimitsSchema = z.object({
    isActive: z.boolean().optional(),
    monthlyB2bTarget: z.number().int().min(0).max(10_000).optional(),
    dailyLeadLimit: z.number().int().min(0).max(500).optional(),
    leadsPerCycle: z.number().int().min(1).max(200).optional(),
    autoDiscoveryEnabled: z.boolean().optional(),
    googleReviewUrl: z.string().url().refine((u) => u.startsWith('https://'), 'Must be HTTPS').optional().nullable(),
    defaultPerkTitle: z.string().max(160).optional().nullable(),
    defaultPerkTerms: z.string().max(1000).optional().nullable(),
});

const updatePacingSchema = z.object({
    dailySendCap: z.number().int().min(1).max(250).optional(),
    sendWindowStartHour: z.number().int().min(0).max(23).optional(),
    sendWindowEndHour: z.number().int().min(1).max(24).optional(),
    minGapMinutes: z.number().int().min(1).max(180).optional(),
    maxGapMinutes: z.number().int().min(1).max(240).optional(),
    autoSendEnabled: z.boolean().optional(),
    status: z.enum(['PENDING_SETUP', 'CONNECTED', 'RESTRICTED', 'DISCONNECTED']).optional(),
});

function isValidTimeZone(tz: string): boolean {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}

adminRouter.get('/api/admin/workspaces', async (_req: AuthenticatedRequest, res) => {
    try {
        const workspaces = await prisma.clientWorkspace.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                owner: { select: { id: true, email: true, role: true } },
                whatsappAccounts: { orderBy: { createdAt: 'desc' } },
                _count: {
                    select: {
                        campaigns: true,
                        qrCodes: true,
                        subscribers: true,
                        vouchers: true,
                    },
                },
            },
        });

        const now = new Date();
        const enriched = await Promise.all(
            workspaces.map(async (ws) => {
                const dayStartUtc = computeLocalDayStartUtc(ws.timezone || 'Africa/Harare', now);
                const accounts = await Promise.all(
                    ws.whatsappAccounts.map(async (acc) => {
                        const [sentToday, queuedCount] = await Promise.all([
                            prisma.outboundMessage.count({
                                where: {
                                    whatsappAccountId: acc.id,
                                    OR: [
                                        { status: 'SENDING' },
                                        { status: { in: ['SENT', 'DELIVERED', 'READ'] }, sentAt: { gte: dayStartUtc } },
                                    ],
                                },
                            }),
                            prisma.outboundMessage.count({
                                where: { whatsappAccountId: acc.id, status: 'QUEUED' },
                            }),
                        ]);
                        return {
                            ...redactWhatsAppAccount(acc as unknown as Record<string, unknown>),
                            sentToday,
                            queuedCount,
                            recommendedGap: recommendGapRange(
                                acc.dailySendCap,
                                acc.sendWindowStartHour,
                                acc.sendWindowEndHour
                            ),
                        };
                    })
                );

                return {
                    ...ws,
                    whatsappAccounts: accounts,
                };
            })
        );

        return res.json(enriched);
    } catch (err) {
        logger.error({ err }, 'Admin list workspaces failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

adminRouter.post('/api/admin/workspaces', validate(createWorkspaceSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const body = req.body as z.infer<typeof createWorkspaceSchema>;
        if (!isValidTimeZone(body.timezone)) {
            return res.status(400).json({ error: `Invalid IANA timezone: ${body.timezone}` });
        }

        const owner = await prisma.user.findUnique({ where: { id: body.ownerId }, select: { id: true } });
        if (!owner) {
            return res.status(404).json({ error: 'Owner user not found' });
        }

        const created = await prisma.$transaction(async (tx) => {
            const ws = await tx.clientWorkspace.create({
                data: {
                    ownerId: body.ownerId,
                    name: body.name.trim(),
                    slug: body.slug,
                    industry: body.industry.trim(),
                    timezone: body.timezone,
                    countryCode: body.countryCode.toUpperCase(),
                    googleReviewUrl: body.googleReviewUrl ?? null,
                    defaultPerkTitle: body.defaultPerkTitle?.trim() || null,
                    defaultPerkTerms: body.defaultPerkTerms?.trim() || null,
                    monthlyB2bTarget: body.monthlyB2bTarget,
                    dailyLeadLimit: body.dailyLeadLimit,
                    leadsPerCycle: body.leadsPerCycle,
                    autoDiscoveryEnabled: body.autoDiscoveryEnabled,
                },
            });

            await tx.auditLog.create({
                data: {
                    workspaceId: ws.id,
                    actorUserId: req.user!.id,
                    action: 'workspace.created',
                    targetType: 'ClientWorkspace',
                    targetId: ws.id,
                    metadata: {
                        slug: ws.slug,
                        monthlyB2bTarget: ws.monthlyB2bTarget,
                        dailyLeadLimit: ws.dailyLeadLimit,
                    },
                },
            });

            return ws;
        });

        return res.status(201).json(created);
    } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'P2002') {
            return res.status(409).json({ error: 'A workspace with this slug already exists' });
        }
        logger.error({ err }, 'Admin create workspace failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

adminRouter.patch(
    '/api/admin/workspaces/:workspaceId/limits',
    validate(updateWorkspaceLimitsSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const existing = await prisma.clientWorkspace.findUnique({ where: { id: workspaceId } });
            if (!existing) return res.status(404).json({ error: 'Workspace not found' });

            const body = req.body as z.infer<typeof updateWorkspaceLimitsSchema>;
            const updated = await prisma.$transaction(async (tx) => {
                const ws = await tx.clientWorkspace.update({
                    where: { id: workspaceId },
                    data: body,
                });

                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: 'workspace.limits_updated',
                        targetType: 'ClientWorkspace',
                        targetId: workspaceId,
                        metadata: { updatedFields: Object.keys(body), values: body },
                    },
                });

                return ws;
            });

            return res.json(updated);
        } catch (err) {
            logger.error({ err }, 'Admin update workspace limits failed');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

adminRouter.patch(
    '/api/admin/whatsapp-accounts/:accountId/pacing',
    validate(updatePacingSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const accountId = String(req.params.accountId);
            const existing = await prisma.whatsAppAccount.findUnique({ where: { id: accountId } });
            if (!existing) return res.status(404).json({ error: 'WhatsApp account not found' });

            const body = req.body as z.infer<typeof updatePacingSchema>;
            const nextStart = body.sendWindowStartHour ?? existing.sendWindowStartHour;
            const nextEnd = body.sendWindowEndHour ?? existing.sendWindowEndHour;
            if (nextEnd <= nextStart) {
                return res.status(400).json({ error: 'sendWindowEndHour must be greater than sendWindowStartHour' });
            }
            const nextMin = body.minGapMinutes ?? existing.minGapMinutes;
            const nextMax = body.maxGapMinutes ?? existing.maxGapMinutes;
            if (nextMax < nextMin) {
                return res.status(400).json({ error: 'maxGapMinutes must be greater than or equal to minGapMinutes' });
            }
            const nextCap = body.dailySendCap ?? existing.dailySendCap;

            const updated = await prisma.$transaction(async (tx) => {
                const account = await tx.whatsAppAccount.update({
                    where: { id: accountId },
                    data: body,
                });

                await tx.auditLog.create({
                    data: {
                        workspaceId: existing.workspaceId,
                        actorUserId: req.user!.id,
                        action: 'whatsapp.pacing_updated',
                        targetType: 'WhatsAppAccount',
                        targetId: accountId,
                        metadata: { updatedFields: Object.keys(body), values: body },
                    },
                });

                return account;
            });

            return res.json({
                ...redactWhatsAppAccount(updated as unknown as Record<string, unknown>),
                recommendedGap: recommendGapRange(nextCap, nextStart, nextEnd),
            });
        } catch (err) {
            logger.error({ err }, 'Admin update pacing failed');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

adminRouter.get('/api/admin/health', async (_req: AuthenticatedRequest, res) => {
    try {
        const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const [
            queuedCount,
            sendingCount,
            sentLast24h,
            failedLast24h,
            restrictedAccounts,
            staleCoexistence,
            recentAuditLogs,
        ] = await Promise.all([
            prisma.outboundMessage.count({ where: { status: 'QUEUED' } }),
            prisma.outboundMessage.count({ where: { status: 'SENDING' } }),
            prisma.outboundMessage.count({ where: { status: { in: ['SENT', 'DELIVERED', 'READ'] }, sentAt: { gte: last24h } } }),
            prisma.outboundMessage.count({ where: { status: 'FAILED', updatedAt: { gte: last24h } } }),
            prisma.whatsAppAccount.findMany({
                where: { status: 'RESTRICTED' },
                select: { id: true, workspaceId: true, displayPhoneNumber: true, workspace: { select: { name: true } } },
            }),
            findStaleCoexistenceAccounts(),
            prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
        ]);

        return res.json({
            queue: { queuedCount, sendingCount, sentLast24h, failedLast24h },
            restrictedAccounts,
            staleCoexistence,
            recentAuditLogs,
        });
    } catch (err) {
        logger.error({ err }, 'Admin health endpoint failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

adminRouter.post('/api/admin/dispatch/run-once', async (req: AuthenticatedRequest, res) => {
    try {
        const summary = await runSpacedDispatchTick();
        await prisma.auditLog.create({
            data: {
                actorUserId: req.user!.id,
                action: 'dispatch.manual_tick',
                targetType: 'System',
                targetId: 'spacedDispatchWorker',
                metadata: summary as unknown as object,
            },
        });
        return res.json(summary);
    } catch (err) {
        logger.error({ err }, 'Manual dispatch tick failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});
