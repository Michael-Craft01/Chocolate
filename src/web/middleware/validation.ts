import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';

// Campaign Creation Schema
export const campaignSchema = z.object({
    name: z.string().min(1).max(200),
    senderName: z.string().min(1).optional().nullable(),
    senderRole: z.string().min(1).optional().nullable(),
    companyName: z.string().min(1).optional().nullable(),
    productName: z.string().min(1),
    productDescription: z.string().min(1).optional().nullable(),
    targetPainPoints: z.string().min(1).optional().nullable(),
    targetCountry: z.string().length(2).default('ZW'),
    locations: z.array(z.string().min(1).max(120)).max(50).default(['Harare']),
    industries: z.array(z.string().min(1).max(120)).max(50).default(['Business']),
    outreachTone: z.enum(['PROFESSIONAL', 'DIRECT', 'FRIENDLY', 'EDUCATIONAL']).default('PROFESSIONAL'),
    ctaLink: z.string().url().or(z.literal('')).optional().nullable(),
    discordWebhook: z.string().url().or(z.literal('')).optional().nullable(),
    targetMarket: z.string().optional().nullable(),
    targetBusinessSize: z.enum(['SMALL', 'MEDIUM', 'LARGE', 'ANY']).default('ANY'),
    assignedSources: z.array(z.string().min(1)).max(10).optional(),
    workspaceId: z.string().min(1).optional().nullable(),
});

export const updateCampaignSchema = campaignSchema.partial();

// Lead Status Update Schema (matches Prisma LeadStatus enum)
export const leadStatusSchema = z.object({
    status: z.enum(['NEW', 'CONTACT_ROUTE_OPENED', 'CONTACTED', 'CONVERTED', 'REJECTED']),
});

export const campaignStatusSchema = z.object({
    status: z.enum(['ACTIVE', 'PAUSED', 'EXHAUSTED']),
});

export const settingsSchema = z.object({
    // Profile (Business Identity)
    companyName: z.string().min(1).max(200),
    website: z.string().url().or(z.literal('')).optional().nullable(),
    industry: z.string().max(120).optional().nullable(),
    defaultSenderName: z.string().min(1).max(120),
    defaultSenderRole: z.string().min(1).max(120),

    // Default Campaign (Targeting Intelligence) - Optional in global settings
    productName: z.string().min(1).max(200).optional(),
    productDescription: z.string().min(1).max(4000).optional(),
    targetPainPoints: z.string().min(1).max(4000).optional(),
    targetCountry: z.string().length(2).default('ZW'),
    locations: z.array(z.string().min(1).max(120)).max(50).default(['Harare']),
    industries: z.array(z.string().min(1).max(120)).max(50).default(['Business']),
    discordWebhook: z.string().url().or(z.literal('')).optional().nullable(),
    automationMode: z.enum(['MANUAL', 'AUTOMATIC', 'SMART']).optional(),
    autoRunFrequency: z.enum(['MANUAL', 'WEEKLY', 'EVERY_2_DAYS', 'DAILY']).optional(),
});

// Validation Middleware (replaces req.body with parsed/stripped output to prevent mass assignment)
export const validate = (schema: z.ZodSchema) => (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
        return res.status(400).json({
            error: 'Validation Failed',
            details: result.error.issues.map((issue) => ({ path: issue.path, message: issue.message })),
        });
    }
    req.body = result.data;
    next();
};
