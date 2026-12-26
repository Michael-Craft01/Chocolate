import express from 'express';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { encryptSecret, loadTokenKeyring } from '../../lib/crypto.js';
import { maskPhoneForLog, normalizePhoneToE164, PhoneValidationError } from '../../lib/phone.js';
import { buildTokenAad, redactWhatsAppAccount } from '../../lib/whatsappHelpers.js';
import {
    syncTemplatesForAccount,
    verifyPhoneNumberCredentials,
    WhatsAppSendError,
} from '../../services/whatsappCloudService.js';
import { authenticate, requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';

export const whatsappAccountsRouter = express.Router();

const createAccountSchema = z.object({
    purpose: z.enum(['MAIN_RESERVATION', 'OUTREACH_B2B', 'VIP_BROADCAST']).default('VIP_BROADCAST'),
    connectionType: z.enum(['CLOUD_API', 'COEXISTENCE']).default('CLOUD_API'),
    displayPhoneNumber: z.string().min(6).max(32),
    wabaId: z.string().regex(/^\d{5,32}$/, 'wabaId must be digits only'),
    phoneNumberId: z.string().regex(/^\d{5,32}$/, 'phoneNumberId must be digits only'),
    accessToken: z.string().min(20).max(2048),
    dailySendCap: z.number().int().min(1).max(250).default(30),
    sendWindowStartHour: z.number().int().min(0).max(23).default(9),
    sendWindowEndHour: z.number().int().min(1).max(24).default(18),
    minGapMinutes: z.number().int().min(1).max(180).default(12),
    maxGapMinutes: z.number().int().min(1).max(240).default(24),
    autoSendEnabled: z.boolean().default(false),
    verifyWithMeta: z.boolean().default(true),
}).refine((data) => data.sendWindowEndHour > data.sendWindowStartHour, {
    message: 'sendWindowEndHour must be greater than sendWindowStartHour',
    path: ['sendWindowEndHour'],
}).refine((data) => data.maxGapMinutes >= data.minGapMinutes, {
    message: 'maxGapMinutes must be greater than or equal to minGapMinutes',
    path: ['maxGapMinutes'],
});

const updateAccountSchema = z.object({
    purpose: z.enum(['MAIN_RESERVATION', 'OUTREACH_B2B', 'VIP_BROADCAST']).optional(),
    connectionType: z.enum(['CLOUD_API', 'COEXISTENCE']).optional(),
    status: z.enum(['PENDING_SETUP', 'CONNECTED', 'RESTRICTED', 'DISCONNECTED']).optional(),
    accessToken: z.string().min(20).max(2048).optional(),
    verifyWithMeta: z.boolean().default(true),
    dailySendCap: z.number().int().min(1).max(250).optional(),
    sendWindowStartHour: z.number().int().min(0).max(23).optional(),
    sendWindowEndHour: z.number().int().min(1).max(24).optional(),
    minGapMinutes: z.number().int().min(1).max(180).optional(),
    maxGapMinutes: z.number().int().min(1).max(240).optional(),
    autoSendEnabled: z.boolean().optional(),
});

const suppressionSchema = z.object({
    phone: z.string().min(6).max(32),
    reason: z.enum(['USER_STOP', 'SPAM_REPORT', 'INVALID_NUMBER', 'MANUAL_BLOCK', 'LEGAL_REQUEST']).default('MANUAL_BLOCK'),
});

async function loadAuthorizedWorkspace(workspaceId: string, req: AuthenticatedRequest) {
    return prisma.clientWorkspace.findFirst({
        where: req.user!.role === 'ADMIN'
            ? { id: workspaceId }
            : { id: workspaceId, ownerId: req.user!.id },
        select: { id: true, countryCode: true, isActive: true },
    });
}

// List WhatsApp accounts for a workspace (never exposes encryptedAccessToken)
whatsappAccountsRouter.get(
    '/api/workspaces/:workspaceId/whatsapp-accounts',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) {
                return res.status(404).json({ error: 'Workspace not found' });
            }

            const accounts = await prisma.whatsAppAccount.findMany({
                where: { workspaceId },
                orderBy: { createdAt: 'desc' },
            });

            return res.json(accounts.map((acc) => redactWhatsAppAccount(acc as unknown as Record<string, unknown>)));
        } catch (err) {
            logger.error({ err }, 'Failed to list WhatsApp accounts');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// Manual per-client WhatsApp Cloud API onboarding (Admin only)
whatsappAccountsRouter.post(
    '/api/workspaces/:workspaceId/whatsapp-accounts',
    authenticate,
    requireAdmin,
    validate(createAccountSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await prisma.clientWorkspace.findUnique({
                where: { id: workspaceId },
                select: { id: true, ownerId: true, countryCode: true },
            });
            if (!workspace) {
                return res.status(404).json({ error: 'Workspace not found' });
            }

            const body = req.body as z.infer<typeof createAccountSchema>;
            let displayPhoneNumber: string;
            try {
                displayPhoneNumber = normalizePhoneToE164(body.displayPhoneNumber, workspace.countryCode || 'ZW');
            } catch (err) {
                if (err instanceof PhoneValidationError) {
                    return res.status(400).json({ error: err.message });
                }
                throw err;
            }

            let verifiedName: string | null = null;
            let qualityRating: string | null = null;
            let initialStatus: 'PENDING_SETUP' | 'CONNECTED' = 'PENDING_SETUP';

            if (body.verifyWithMeta) {
                const verified = await verifyPhoneNumberCredentials({
                    phoneNumberId: body.phoneNumberId,
                    accessToken: body.accessToken,
                    defaultCountryCode: workspace.countryCode || 'ZW',
                });
                verifiedName = verified.verifiedName;
                qualityRating = verified.qualityRating;
                if (verified.displayPhoneNumber) {
                    displayPhoneNumber = verified.displayPhoneNumber;
                }
                initialStatus = 'CONNECTED';
            }

            const keyring = loadTokenKeyring(process.env);
            const aad = buildTokenAad(workspaceId, body.phoneNumberId);
            const encrypted = encryptSecret(body.accessToken, keyring, aad);

            const created = await prisma.$transaction(async (tx) => {
                const account = await tx.whatsAppAccount.create({
                    data: {
                        userId: workspace.ownerId,
                        workspaceId,
                        purpose: body.purpose,
                        connectionType: body.connectionType,
                        status: initialStatus,
                        displayPhoneNumber,
                        verifiedName,
                        wabaId: body.wabaId,
                        phoneNumberId: body.phoneNumberId,
                        encryptedAccessToken: encrypted.ciphertext,
                        tokenKeyVersion: encrypted.keyVersion,
                        qualityRating,
                        dailySendCap: body.dailySendCap,
                        sendWindowStartHour: body.sendWindowStartHour,
                        sendWindowEndHour: body.sendWindowEndHour,
                        minGapMinutes: body.minGapMinutes,
                        maxGapMinutes: body.maxGapMinutes,
                        autoSendEnabled: body.autoSendEnabled,
                    },
                });

                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: 'whatsapp.account_connected',
                        targetType: 'WhatsAppAccount',
                        targetId: account.id,
                        metadata: {
                            phoneMasked: maskPhoneForLog(displayPhoneNumber),
                            purpose: body.purpose,
                            connectionType: body.connectionType,
                            verifiedWithMeta: body.verifyWithMeta,
                        },
                    },
                });

                return account;
            });

            return res.status(201).json(redactWhatsAppAccount(created as unknown as Record<string, unknown>));
        } catch (err: unknown) {
            if (err instanceof WhatsAppSendError) {
                return res.status(400).json({ error: err.message });
            }
            const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
            if (code === 'P2002') {
                return res.status(409).json({ error: 'A WhatsApp account with this phone number or phoneNumberId already exists' });
            }
            logger.error({ err: err instanceof Error ? err.message : err }, 'Failed to onboard WhatsApp account');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// Update pacing/status or rotate access token (Admin only)
whatsappAccountsRouter.patch(
    '/api/workspaces/:workspaceId/whatsapp-accounts/:accountId',
    authenticate,
    requireAdmin,
    validate(updateAccountSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const accountId = String(req.params.accountId);

            const existing = await prisma.whatsAppAccount.findFirst({
                where: { id: accountId, workspaceId },
                include: { workspace: { select: { countryCode: true } } },
            });
            if (!existing) {
                return res.status(404).json({ error: 'WhatsApp account not found' });
            }

            const body = req.body as z.infer<typeof updateAccountSchema>;
            const nextStart = body.sendWindowStartHour ?? existing.sendWindowStartHour;
            const nextEnd = body.sendWindowEndHour ?? existing.sendWindowEndHour;
            if (nextEnd <= nextStart) {
                return res.status(400).json({ error: 'sendWindowEndHour must be greater than sendWindowStartHour' });
            }
            const nextMinGap = body.minGapMinutes ?? existing.minGapMinutes;
            const nextMaxGap = body.maxGapMinutes ?? existing.maxGapMinutes;
            if (nextMaxGap < nextMinGap) {
                return res.status(400).json({ error: 'maxGapMinutes must be greater than or equal to minGapMinutes' });
            }

            const updateData: Record<string, unknown> = {};
            if (body.purpose !== undefined) updateData.purpose = body.purpose;
            if (body.connectionType !== undefined) updateData.connectionType = body.connectionType;
            if (body.status !== undefined) updateData.status = body.status;
            if (body.dailySendCap !== undefined) updateData.dailySendCap = body.dailySendCap;
            if (body.sendWindowStartHour !== undefined) updateData.sendWindowStartHour = body.sendWindowStartHour;
            if (body.sendWindowEndHour !== undefined) updateData.sendWindowEndHour = body.sendWindowEndHour;
            if (body.minGapMinutes !== undefined) updateData.minGapMinutes = body.minGapMinutes;
            if (body.maxGapMinutes !== undefined) updateData.maxGapMinutes = body.maxGapMinutes;
            if (body.autoSendEnabled !== undefined) updateData.autoSendEnabled = body.autoSendEnabled;

            let tokenRotated = false;
            if (body.accessToken) {
                if (body.verifyWithMeta) {
                    const verified = await verifyPhoneNumberCredentials({
                        phoneNumberId: existing.phoneNumberId,
                        accessToken: body.accessToken,
                        defaultCountryCode: existing.workspace.countryCode || 'ZW',
                    });
                    if (verified.verifiedName) updateData.verifiedName = verified.verifiedName;
                    if (verified.qualityRating) updateData.qualityRating = verified.qualityRating;
                    if (body.status === undefined) updateData.status = 'CONNECTED';
                }

                const keyring = loadTokenKeyring(process.env);
                const aad = buildTokenAad(workspaceId, existing.phoneNumberId);
                const encrypted = encryptSecret(body.accessToken, keyring, aad);
                updateData.encryptedAccessToken = encrypted.ciphertext;
                updateData.tokenKeyVersion = encrypted.keyVersion;
                tokenRotated = true;
            }

            const updated = await prisma.$transaction(async (tx) => {
                const account = await tx.whatsAppAccount.update({
                    where: { id: accountId },
                    data: updateData,
                });

                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: tokenRotated ? 'whatsapp.token_rotated' : 'whatsapp.account_updated',
                        targetType: 'WhatsAppAccount',
                        targetId: accountId,
                        metadata: { updatedFields: Object.keys(updateData).filter((k) => k !== 'encryptedAccessToken') },
                    },
                });

                return account;
            });

            return res.json(redactWhatsAppAccount(updated as unknown as Record<string, unknown>));
        } catch (err) {
            if (err instanceof WhatsAppSendError) {
                return res.status(400).json({ error: err.message });
            }
            logger.error({ err: err instanceof Error ? err.message : err }, 'Failed to update WhatsApp account');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// Sync message templates from Meta Cloud API
whatsappAccountsRouter.post(
    '/api/workspaces/:workspaceId/whatsapp-accounts/:accountId/sync-templates',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const accountId = String(req.params.accountId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) {
                return res.status(404).json({ error: 'Workspace not found' });
            }

            const account = await prisma.whatsAppAccount.findFirst({
                where: { id: accountId, workspaceId },
                select: { id: true },
            });
            if (!account) {
                return res.status(404).json({ error: 'WhatsApp account not found' });
            }

            const result = await syncTemplatesForAccount(accountId);
            return res.json(result);
        } catch (err) {
            if (err instanceof WhatsAppSendError) {
                return res.status(400).json({ error: err.message });
            }
            logger.error({ err }, 'Failed to sync WhatsApp templates');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// List synced templates for a WhatsApp account
whatsappAccountsRouter.get(
    '/api/workspaces/:workspaceId/whatsapp-accounts/:accountId/templates',
    authenticate,
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const accountId = String(req.params.accountId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) {
                return res.status(404).json({ error: 'Workspace not found' });
            }

            const templates = await prisma.messageTemplate.findMany({
                where: { workspaceId, whatsappAccountId: accountId },
                orderBy: [{ status: 'asc' }, { name: 'asc' }],
            });

            return res.json(templates);
        } catch (err) {
            logger.error({ err }, 'Failed to list WhatsApp templates');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);

// Manual workspace suppression entry + cancel queued outbound messages for that phone
whatsappAccountsRouter.post(
    '/api/workspaces/:workspaceId/suppressions',
    authenticate,
    validate(suppressionSchema),
    async (req: AuthenticatedRequest, res) => {
        try {
            const workspaceId = String(req.params.workspaceId);
            const workspace = await loadAuthorizedWorkspace(workspaceId, req);
            if (!workspace) {
                return res.status(404).json({ error: 'Workspace not found' });
            }

            const body = req.body as z.infer<typeof suppressionSchema>;
            let phoneE164: string;
            try {
                phoneE164 = normalizePhoneToE164(body.phone, workspace.countryCode || 'ZW');
            } catch (err) {
                if (err instanceof PhoneValidationError) {
                    return res.status(400).json({ error: err.message });
                }
                throw err;
            }

            const result = await prisma.$transaction(async (tx) => {
                const entry = await tx.suppressionEntry.upsert({
                    where: { workspaceId_phoneE164: { workspaceId, phoneE164 } },
                    update: { reason: body.reason, source: 'admin:manual', userId: req.user!.id },
                    create: {
                        workspaceId,
                        userId: req.user!.id,
                        phoneE164,
                        reason: body.reason,
                        source: 'admin:manual',
                    },
                });

                const canceled = await tx.outboundMessage.updateMany({
                    where: {
                        workspaceId,
                        recipientPhoneE164: phoneE164,
                        status: { in: ['PENDING_APPROVAL', 'APPROVED', 'QUEUED'] },
                    },
                    data: { status: 'CANCELED', lastError: `Suppressed manually (${body.reason})` },
                });

                if (body.reason === 'USER_STOP' || body.reason === 'SPAM_REPORT' || body.reason === 'LEGAL_REQUEST') {
                    await tx.subscriber.updateMany({
                        where: { workspaceId, phoneE164, consentStatus: 'OPTED_IN' },
                        data: {
                            consentStatus: 'OPTED_OUT',
                            optedOutAt: new Date(),
                            optOutReason: `manual:${body.reason}`,
                        },
                    });
                }

                await tx.auditLog.create({
                    data: {
                        workspaceId,
                        actorUserId: req.user!.id,
                        action: 'compliance.manual_suppression',
                        targetType: 'SuppressionEntry',
                        targetId: entry.id,
                        metadata: {
                            phoneMasked: maskPhoneForLog(phoneE164),
                            reason: body.reason,
                            canceledQueuedCount: canceled.count,
                        },
                    },
                });

                return { entry, canceledQueuedCount: canceled.count };
            });

            return res.status(201).json(result);
        } catch (err) {
            logger.error({ err }, 'Failed to add suppression entry');
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
);
