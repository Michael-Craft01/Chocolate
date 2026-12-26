import express from 'express';
import cors from 'cors';
import prisma from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { config } from '../config.js';
import { timingSafeEqualString } from '../lib/crypto.js';
import { createAndRunCampaignCycle } from '../services/discoveryEngine.js';
import { aiService } from '../services/aiService.js';
import { dispatchService } from '../services/dispatchService.js';
import {
    campaignSchema,
    updateCampaignSchema,
    leadStatusSchema,
    campaignStatusSchema,
    settingsSchema,
    validate,
} from './middleware/validation.js';
import {
    authenticate,
    AuthenticatedRequest,
} from './middleware/auth.js';
import { whatsappWebhookRouter } from './routes/whatsappWebhook.js';
import { whatsappAccountsRouter } from './routes/whatsappAccounts.js';
import { qrClubRouter } from './routes/qrClub.js';
import { adminRouter } from './routes/admin.js';

export const app = express();
app.disable('x-powered-by');
if (config.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Basic hardening headers
app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});

// CORS configuration
const allowedOrigins = new Set([
    config.FRONTEND_URL,
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
]);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
}));

// Request Logger (avoid logging query strings that may contain sensitive tokens)
app.use((req, _res, next) => {
    logger.info({ method: req.method, path: req.path }, 'HTTP request');
    next();
});

app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Mount Meta WhatsApp webhook routes BEFORE express.json() so HMAC-SHA256 verification
// always receives the exact raw request body bytes.
app.use(whatsappWebhookRouter);

app.use(express.json({ limit: '1mb' }));

// Per-entity WhatsApp Cloud API onboarding, templates, and suppression routes
app.use(whatsappAccountsRouter);

// NFC/QR VIP Diner Club, voucher redemption, and public opt-in routes
app.use(qrClubRouter);

// Admin Panel routes (operational limits, pacing controls, system health)
app.use(adminRouter);

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.min(max, parsed);
}

function sanitizeCsvValue(value: unknown): string {
    const str = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
}

async function assertWorkspaceAccess(workspaceId: string, userId: string, role: string): Promise<boolean> {
    const ws = await prisma.clientWorkspace.findFirst({
        where: role === 'ADMIN' ? { id: workspaceId } : { id: workspaceId, ownerId: userId },
        select: { id: true },
    });
    return Boolean(ws);
}

async function withPrismaRetry<T>(fn: () => Promise<T>, maxRetries = 3, delay = 500): Promise<T> {
    let lastErr: unknown;
    for (let i = 0; i < maxRetries; i++) {
        try {
            return await fn();
        } catch (err: unknown) {
            lastErr = err;
            const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
            const message = err instanceof Error ? err.message : String(err);
            const isConflict =
                code === 'P2034' ||
                message.includes('deadlock') ||
                message.includes('conflict') ||
                message.includes('serialization');

            if (!isConflict) {
                throw err;
            }
            logger.warn({ attempt: i + 1, delayMs: delay }, '[PRISMA RETRY] Conflict/lock detected. Retrying...');
            await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * 200));
        }
    }
    throw lastErr;
}

// --- AUTHORITATIVE DECOMMISSIONING PROTOCOL ---
app.delete('/api/campaigns/:id', authenticate, async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const userId = req.user!.id;

    try {
        const campaign = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!campaign) return res.status(404).json({ error: 'Search Hub not found' });

        await prisma.$transaction([
            prisma.lead.deleteMany({ where: { campaignId: id } }),
            prisma.queryHistory.deleteMany({ where: { campaignId: id } }),
            prisma.campaign.delete({ where: { id } }),
        ]);

        logger.info({ campaignId: id, userId }, '[LIFECYCLE] Campaign decommissioned');
        res.json({ success: true, message: 'Hub decommissioned' });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        logger.error({ err: message, campaignId: id }, '[LIFECYCLE] Campaign drop failed');
        res.status(500).json({ error: 'Decommission failed' });
    }
});

// API: Current User Context
app.get('/api/me', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                profile: true,
                campaigns: { where: { name: 'Main Engine' }, take: 1 },
            },
        });

        if (!user) return res.status(404).json({ error: 'User not found' });

        res.json({
            id: user.id,
            email: user.email,
            role: user.role,
            paymentStatus: user.paymentStatus,
            tier: user.tier,
            onboardingComplete: user.profile?.onboardingComplete || false,
            createdAt: user.createdAt,
        });
    } catch (err) {
        logger.error({ err }, 'GET /api/me failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// API: Dashboard Stats
app.get('/api/stats', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const totalBusinesses = await prisma.business.count();
        const totalLeads = await prisma.lead.count({ where: { campaign: { userId } } });

        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const leadsToday = await prisma.lead.count({
            where: { createdAt: { gte: startOfToday }, campaign: { userId } },
        });

        const totalCampaigns = await prisma.campaign.count({ where: { userId } });
        const activeCampaigns = await prisma.campaign.count({ where: { userId, status: 'ACTIVE' } });

        const [user, latestCycle] = await Promise.all([
            prisma.user.findUnique({ where: { id: userId } }),
            prisma.cycleRun.findFirst({
                where: { userId },
                orderBy: { createdAt: 'desc' },
                include: { campaign: { select: { id: true, name: true, status: true } } },
            }),
        ]);

        // Calculate the last 7 days daily trend of leads
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
        sevenDaysAgo.setHours(0, 0, 0, 0);

        const leadsList = await prisma.lead.findMany({
            where: {
                campaign: { userId },
                createdAt: { gte: sevenDaysAgo },
            },
            select: { createdAt: true },
        });

        const dailyCounts: Record<string, number> = {};
        for (let i = 0; i < 7; i++) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const key = d.toISOString().split('T')[0] || '';
            dailyCounts[key] = 0;
        }

        leadsList.forEach((l) => {
            const key = l.createdAt.toISOString().split('T')[0] || '';
            if (dailyCounts[key] !== undefined) {
                dailyCounts[key] = (dailyCounts[key] || 0) + 1;
            }
        });

        const dailyTrend = Object.keys(dailyCounts)
            .sort()
            .map((key) => dailyCounts[key]);

        res.json({
            totalBusinesses,
            totalLeads,
            leadsToday,
            totalCampaigns,
            activeCampaigns,
            dailyTrend,
            role: user?.role || req.user!.role,
            tier: user?.tier || 'FREE',
            quota: {
                used: user?.leadsFoundToday ?? 0,
                limit: user?.dailyLimit ?? 0,
                credits: user?.creditBalance ?? 0,
            },
            cycles: {
                remaining: user?.cyclesRemaining ?? 0,
                monthlyLimit: user?.monthlyCycleLimit ?? 0,
                usedThisPeriod: Math.max(0, (user?.monthlyCycleLimit ?? 0) - (user?.cyclesRemaining ?? 0)),
                leadsPerCycle: user?.leadsPerCycle ?? 10,
                automationMode: user?.automationMode || 'MANUAL',
                autoRunFrequency: user?.autoRunFrequency || 'MANUAL',
                currentPeriodStart: user?.currentPeriodStart,
                currentPeriodEnd: user?.currentPeriodEnd,
            },
            latestCycle,
        });
    } catch (err) {
        logger.error({ err }, 'GET /api/stats failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.get('/api/cycles', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const limit = parsePositiveInt(req.query.limit, 20, 100);
        const cycles = await prisma.cycleRun.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: limit,
            include: { campaign: { select: { id: true, name: true, status: true } } },
        });
        res.json(cycles);
    } catch (err) {
        logger.error({ err }, 'GET /api/cycles failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.get('/api/campaigns/:id/cycles', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const id = String(req.params.id);
        const limit = parsePositiveInt(req.query.limit, 10, 100);
        const campaign = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

        const cycles = await prisma.cycleRun.findMany({
            where: { userId, campaignId: id },
            orderBy: { createdAt: 'desc' },
            take: limit,
            include: { campaign: { select: { id: true, name: true, status: true } } },
        });
        res.json(cycles);
    } catch (err) {
        logger.error({ err }, 'GET /api/campaigns/:id/cycles failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.post('/api/campaigns/:id/cycles', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const id = String(req.params.id);
        const campaign = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

        const cycle = await createAndRunCampaignCycle(id, userId, 'MANUAL');
        res.status(202).json({ message: 'Discovery cycle queued successfully.', cycle });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to queue discovery cycle';
        res.status(400).json({ error: message });
    }
});

app.get('/api/campaigns/hub/:id', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const userId = req.user!.id;
        const campaign = await prisma.campaign.findFirst({
            where: { id, userId },
            include: {
                _count: { select: { leads: true } },
                cycleRuns: { orderBy: { createdAt: 'desc' }, take: 10 },
            },
        });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
        res.json(campaign);
    } catch (err) {
        logger.error({ err }, 'GET /api/campaigns/hub/:id failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// API: AI Assistant Refinement
app.post('/api/ai/refine', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const { field, value, context } = req.body ?? {};
        if (typeof field !== 'string' || !field.trim() || field.length > 64) {
            return res.status(400).json({ error: 'Valid field name is required' });
        }
        if (value !== undefined && (typeof value !== 'string' || value.length > 4000)) {
            return res.status(400).json({ error: 'Value must be a string up to 4000 characters' });
        }
        const refined = await aiService.refineInput(field.trim(), value ?? '', context);
        res.json({ refined });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Internal Server Error';
        logger.error({ err: message }, 'AI input refinement failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// API: Settings
app.get('/api/settings', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        let profile = await prisma.profile.findUnique({ where: { userId } });
        let mainCampaign = await prisma.campaign.findFirst({ where: { userId, name: 'Main Engine' } });
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { automationMode: true, autoRunFrequency: true },
        });

        if (!profile) {
            profile = await prisma.profile.create({
                data: {
                    userId,
                    companyName: '',
                    industry: '',
                    website: '',
                    defaultSenderName: '',
                    defaultSenderRole: '',
                    onboardingComplete: false,
                },
            });
        }

        if (!mainCampaign) {
            mainCampaign = await prisma.campaign.create({
                data: {
                    userId,
                    name: 'Main Engine',
                    status: 'PAUSED',
                    senderName: profile.defaultSenderName || '',
                    senderRole: profile.defaultSenderRole || '',
                    companyName: profile.companyName || '',
                    targetCountry: 'ZW',
                    locations: [],
                    industries: [],
                    productName: '',
                    productDescription: '',
                    targetPainPoints: '',
                    outreachTone: 'PROFESSIONAL',
                },
            });
        }

        res.json({ profile, campaign: mainCampaign, user });
    } catch (err) {
        logger.error({ err }, 'GET /api/settings failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.post('/api/settings', authenticate, validate(settingsSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const data = req.body;

        const existingProfile = await prisma.profile.findUnique({ where: { userId } });
        const isFirstTimeOnboarding = !existingProfile || !existingProfile.onboardingComplete;

        const profileData = {
            companyName: data.companyName,
            website: data.website || '',
            industry: data.industry || '',
            defaultSenderName: data.defaultSenderName,
            defaultSenderRole: data.defaultSenderRole,
            onboardingComplete: true,
        };

        const campaignData = {
            senderName: data.defaultSenderName,
            senderRole: data.defaultSenderRole,
            companyName: data.companyName,
            targetCountry: data.targetCountry || 'ZW',
            locations: data.locations || ['Harare'],
            industries: data.industries || [data.industry || 'Business'],
            discordWebhook: data.discordWebhook || null,
            productName: data.productName || undefined,
            productDescription: data.productDescription || undefined,
            targetPainPoints: data.targetPainPoints || undefined,
        };

        const userAutomationData = {
            automationMode: data.automationMode || undefined,
            autoRunFrequency: data.autoRunFrequency || undefined,
        };

        const profile = await prisma.profile.upsert({
            where: { userId },
            create: { ...profileData, userId },
            update: profileData,
        });

        let mainCampaign = await prisma.campaign.findFirst({ where: { userId, name: 'Main Engine' } });

        if (mainCampaign) {
            mainCampaign = await prisma.campaign.update({
                where: { id: mainCampaign.id },
                data: campaignData,
            });
        } else {
            mainCampaign = await prisma.campaign.create({
                data: {
                    ...campaignData,
                    userId,
                    name: 'Main Engine',
                    status: 'PAUSED',
                    productName: data.productName || data.companyName || '',
                    productDescription: data.productDescription || '',
                    targetPainPoints: data.targetPainPoints || '',
                    outreachTone: 'PROFESSIONAL',
                },
            });
        }

        if (userAutomationData.automationMode || userAutomationData.autoRunFrequency) {
            await prisma.user.update({
                where: { id: userId },
                data: userAutomationData,
            });
        }

        if (isFirstTimeOnboarding) {
            dispatchService.sendUserWelcomeEmail(userId).catch((e) => {
                logger.error({ err: e instanceof Error ? e.message : e }, 'Failed to send onboarding welcome email');
            });
        }

        res.json({ profile, campaign: mainCampaign });
    } catch (err) {
        logger.error({ err }, 'POST /api/settings failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// API: Campaigns
app.get('/api/campaigns', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const campaigns = await prisma.campaign.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            include: {
                _count: { select: { leads: true } },
                cycleRuns: { orderBy: { createdAt: 'desc' }, take: 5 },
            },
        });
        res.json(campaigns);
    } catch (err) {
        logger.error({ err }, 'GET /api/campaigns failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.get('/api/campaigns/:id', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const userId = req.user!.id;
        const campaign = await prisma.campaign.findFirst({
            where: { id, userId },
            include: {
                _count: { select: { leads: true } },
                cycleRuns: { orderBy: { createdAt: 'desc' }, take: 10 },
            },
        });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
        res.json(campaign);
    } catch (err) {
        logger.error({ err }, 'GET /api/campaigns/:id failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.post('/api/campaigns', authenticate, validate(campaignSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const profile = await prisma.profile.findUnique({ where: { userId } });
        if (!profile || !profile.onboardingComplete) {
            return res.status(400).json({
                error: 'Setup Required',
                details: 'Please configure your Business Identity Profile in settings before creating a campaign.',
            });
        }

        const payload = { ...req.body };
        if (payload.workspaceId) {
            const allowed = await assertWorkspaceAccess(payload.workspaceId, userId, req.user!.role);
            if (!allowed) {
                return res.status(403).json({ error: 'Forbidden', message: 'Workspace not found or access denied' });
            }
        }

        if (payload.targetMarket) {
            try {
                payload.assignedSources = await aiService.classifyCampaignSources(payload.targetMarket, payload.productDescription);
            } catch (err) {
                logger.error({ err }, 'Failed to classify campaign sources on create, using default');
            }
        }

        const campaign = await prisma.campaign.create({
            data: { ...payload, userId },
        });
        res.status(201).json(campaign);
    } catch (err) {
        logger.error({ err }, 'POST /api/campaigns failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.patch('/api/campaigns/:id', authenticate, validate(updateCampaignSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const userId = req.user!.id;
        const payload = { ...req.body };

        const existing = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!existing) {
            return res.status(404).json({ error: 'Campaign not found' });
        }

        if (payload.workspaceId) {
            const allowed = await assertWorkspaceAccess(payload.workspaceId, userId, req.user!.role);
            if (!allowed) {
                return res.status(403).json({ error: 'Forbidden', message: 'Workspace not found or access denied' });
            }
        }

        if (payload.targetMarket !== undefined || payload.productDescription !== undefined) {
            const targetMarket = payload.targetMarket !== undefined ? payload.targetMarket : existing.targetMarket;
            const productDescription = payload.productDescription !== undefined ? payload.productDescription : existing.productDescription;
            if (targetMarket) {
                try {
                    payload.assignedSources = await aiService.classifyCampaignSources(targetMarket, productDescription);
                } catch (err) {
                    logger.error({ err }, 'Failed to classify campaign sources on update, using default');
                }
            }
        }

        const updated = await withPrismaRetry(() =>
            prisma.campaign.updateMany({
                where: { id, userId },
                data: payload,
            })
        );

        if (updated.count === 0) {
            return res.status(404).json({ error: 'Campaign not found' });
        }

        res.json(updated);
    } catch (error) {
        logger.error({ err: error }, 'Failed to update campaign');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.post('/api/campaigns/:id/trigger', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const userId = req.user!.id;
        const id = String(req.params.id);
        const campaign = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
        const cycle = await createAndRunCampaignCycle(id, userId, 'MANUAL');
        res.status(202).json({ message: 'Discovery cycle queued successfully.', cycle });
    } catch (error) {
        logger.error({ err: error }, 'POST /api/campaigns/:id/trigger failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.patch('/api/campaigns/:id/status', authenticate, validate(campaignStatusSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const userId = req.user!.id;
        const { status } = req.body;

        const campaign = await prisma.campaign.findFirst({ where: { id, userId } });
        if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

        const updated = await prisma.campaign.update({
            where: { id },
            data: { status },
        });

        if (status === 'PAUSED') {
            await prisma.cycleRun.updateMany({
                where: { campaignId: id, status: { in: ['QUEUED', 'RUNNING'] } },
                data: { status: 'FAILED', failureReason: 'Campaign paused by user', completedAt: new Date() },
            });
        }

        res.json(updated);
    } catch (err) {
        logger.error({ err }, 'PATCH /api/campaigns/:id/status failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// API: Leads
app.get('/api/leads', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const campaignId = req.query.campaignId ? String(req.query.campaignId) : undefined;
        const page = parsePositiveInt(req.query.page, 1, 10000);
        const limit = parsePositiveInt(req.query.limit, 50, 100);

        const where = {
            campaign: {
                userId: req.user!.id,
                ...(campaignId ? { id: campaignId } : {}),
            },
        };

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
                            ctaLink: true,
                        },
                    },
                    cycleRun: true,
                },
            }),
            prisma.lead.count({ where }),
        ]);

        res.json({
            leads,
            pagination: { page, limit, totalPages: Math.ceil(totalLeads / limit), totalLeads },
        });
    } catch (err) {
        logger.error({ err }, 'GET /api/leads failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

function fallbackLeadAnalysis(lead: any, campaign: any) {
    const hasDirectContact = Boolean(lead.business.email || lead.business.phone);
    const product = campaign.productName || 'your offer';
    const painPoint = lead.painPoint || campaign.targetPainPoints || 'operational friction';
    const channel = lead.business.email ? 'email' : lead.business.phone ? 'WhatsApp or phone' : 'website-first outreach';

    return {
        summary: `${lead.business.name} is a ${lead.industry || 'target'} prospect matched to this campaign because its detected friction overlaps with ${product}'s value proposition. The strongest sales path is to connect the pain signal to a measurable outcome, then move quickly toward a short diagnostic conversation.`,
        opportunityScore: hasDirectContact ? 8 : 6,
        whyThisLead: `This lead matches the campaign because it sits in ${lead.industry || 'the selected industry'} and shows signs of ${painPoint}. ${hasDirectContact ? 'A direct contact channel is available, so outreach can start immediately.' : 'Contact data is thinner, so qualify through the website before pushing for a meeting.'}`,
        salesApproach: `${campaign.outreachTone === 'DIRECT' ? 'DIRECT' : 'CONSULTATIVE'} - lead with the specific pain signal, then position ${product} as the practical fix.`,
        talkingPoints: [
            `Open with the detected pain point: ${painPoint}.`,
            `Tie the issue to ${campaign.productDescription || product}.`,
            `Reference their ${lead.industry || 'industry'} context instead of sending a generic pitch.`,
            `End with one low-friction next step, such as a short review or demo.`,
        ],
        likelyObjection: 'We already have a process for this.',
        objectionResponse: `Acknowledge that, then frame ${product} as a way to improve the current process without forcing a full workflow change upfront.`,
        nextBestAction: `Send a ${channel} message that mentions ${painPoint} and asks for a 10-minute fit check.`,
        urgencySignal: `This lead was found by a live campaign targeting ${campaign.locations?.join(', ') || campaign.targetCountry || 'the selected market'}, so the context is fresh enough for immediate outreach.`,
    };
}

app.post('/api/leads/:id/analyze', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const lead = await prisma.lead.findFirst({
            where: { id, campaign: { userId: req.user!.id } },
            include: {
                business: true,
                cycleRun: true,
                campaign: {
                    include: {
                        user: {
                            select: {
                                tier: true,
                                automationMode: true,
                                autoRunFrequency: true,
                                profile: true,
                            },
                        },
                    },
                },
            },
        });

        if (!lead) {
            return res.status(404).json({ error: 'Lead not found or access denied' });
        }

        try {
            const analysis = await aiService.analyzeLead(
                {
                    businessName: lead.business.name,
                    industry: lead.industry,
                    painPoint: lead.painPoint,
                    website: lead.business.website,
                    phone: lead.business.phone,
                    email: lead.business.email,
                },
                {
                    productName: lead.campaign.productName,
                    productDescription: lead.campaign.productDescription,
                    targetPainPoints: lead.campaign.targetPainPoints,
                    companyName: lead.campaign.companyName || lead.campaign.user.profile?.companyName || 'your company',
                    senderName: lead.campaign.senderName || lead.campaign.user.profile?.defaultSenderName || 'the team',
                }
            );

            return res.json({
                ...analysis,
                opportunityScore: Math.min(10, Math.max(1, Number(analysis.opportunityScore) || 7)),
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            logger.warn({ err: message, leadId: id }, 'AI lead analysis failed, returning deterministic fallback');
            return res.json(fallbackLeadAnalysis(lead, lead.campaign));
        }
    } catch (error) {
        logger.error({ err: error }, 'Lead analysis endpoint failed');
        return res.status(500).json({ error: 'Analysis failed' });
    }
});

app.get('/api/leads/export', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const campaignId = req.query.campaignId ? String(req.query.campaignId) : undefined;
        const leads = await prisma.lead.findMany({
            where: {
                campaign: {
                    userId: req.user!.id,
                    ...(campaignId ? { id: campaignId } : {}),
                },
            },
            include: { business: true },
        });

        const safeRows = leads.map((lead) => ({
            businessName: sanitizeCsvValue(lead.business.name),
            industry: sanitizeCsvValue(lead.industry),
            phone: sanitizeCsvValue(lead.business.phone),
            email: sanitizeCsvValue(lead.business.email),
            website: sanitizeCsvValue(lead.business.website),
            painPoint: sanitizeCsvValue(lead.painPoint),
        }));

        // @ts-ignore json2csv lacks bundled types
        const { Parser } = await import('json2csv');
        const fields = [
            { label: 'business.name', value: 'businessName' },
            { label: 'industry', value: 'industry' },
            { label: 'business.phone', value: 'phone' },
            { label: 'business.email', value: 'email' },
            { label: 'business.website', value: 'website' },
            { label: 'painPoint', value: 'painPoint' },
        ];
        const json2csvParser = new Parser({ fields } as any);
        const csv = json2csvParser.parse(safeRows);

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename=leads.csv');
        res.send(csv);
    } catch (err) {
        logger.error({ err }, 'GET /api/leads/export failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.post('/api/leads/:id/dispatch', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const result = await dispatchService.dispatchLead(id, req.user!.id);
        res.json(result);
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Dispatch failed';
        res.status(400).json({ error: message });
    }
});

app.patch('/api/leads/:id', authenticate, validate(leadStatusSchema), async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const { status } = req.body;
        const updated = await prisma.lead.updateMany({
            where: { id, campaign: { userId: req.user!.id } },
            data: { status },
        });
        if (updated.count === 0) {
            return res.status(404).json({ error: 'Lead not found' });
        }
        res.json(updated);
    } catch (err) {
        logger.error({ err }, 'PATCH /api/leads/:id failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

app.delete('/api/leads/:id', authenticate, async (req: AuthenticatedRequest, res) => {
    try {
        const id = String(req.params.id);
        const deleted = await prisma.lead.deleteMany({
            where: { id, campaign: { userId: req.user!.id } },
        });
        if (deleted.count === 0) {
            return res.status(404).json({ error: 'Lead not found' });
        }
        res.json({ success: true });
    } catch (err) {
        logger.error({ err }, 'DELETE /api/leads/:id failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Engine Trigger — header-only constant-time secret verification (fail closed if unconfigured)
app.post('/api/engine/trigger', async (req, res) => {
    try {
        if (!config.ENGINE_TRIGGER_SECRET) {
            logger.warn('Engine trigger rejected because ENGINE_TRIGGER_SECRET is not configured');
            return res.status(503).json({ error: 'Engine trigger is disabled' });
        }

        const providedKey = req.headers['x-engine-key'];
        if (!timingSafeEqualString(providedKey, config.ENGINE_TRIGGER_SECRET)) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const campaigns = await prisma.campaign.findMany({
            where: {
                status: 'ACTIVE',
                OR: [
                    { workspaceId: null },
                    { workspace: { isActive: true } },
                ],
            },
            select: { id: true, userId: true },
            take: config.MAX_CAMPAIGNS_PER_SWEEP,
        });

        const cycles = [];
        for (const campaign of campaigns) {
            try {
                cycles.push(await createAndRunCampaignCycle(campaign.id, campaign.userId, 'SYSTEM'));
            } catch (err) {
                logger.warn({ err, campaignId: campaign.id }, 'Failed to queue system cycle');
            }
        }

        res.status(202).json({ success: true, queued: cycles.length, cycles });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        logger.error({ err: message }, 'Engine trigger failed');
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

export const startServer = () => {
    const port = config.PORT;
    return app.listen(port, () => {
        logger.info(`Mission Control Backend live at http://localhost:${port}`);
    });
};
