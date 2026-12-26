import type { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { extractBearerToken } from '../../lib/crypto.js';
import prisma from '../../lib/prisma.js';

export type UserRole = 'ADMIN' | 'CLIENT';

export interface AuthenticatedRequest extends Request {
    user?: {
        id: string;
        email?: string;
        role: UserRole;
        paymentStatus: string;
        tier: string;
    };
}

// Guard: createClient throws if URL is empty (e.g. unset CI secret).
// In RUN_ONCE/CI mode the web server never starts, so auth middleware is never called.
const supabaseUrl = config.SUPABASE_URL && config.SUPABASE_URL.startsWith('http')
    ? config.SUPABASE_URL
    : 'http://localhost:54321';
const supabaseKey = config.SUPABASE_ANON_KEY || 'placeholder-anon-key';
const supabase = createClient(supabaseUrl, supabaseKey);

const AUTH_TIMEOUT_MS = 8000;
const AUTH_MAX_ATTEMPTS = 3;

export const authenticate = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    // Strictly require Authorization: Bearer <token>. Never accept tokens via query string.
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Bearer authentication token required' });
    }

    try {
        let authUser: { id: string; email?: string; email_confirmed_at?: string | null } | null = null;
        let authError: { message?: string; status?: number } | null = null;

        for (let attempt = 0; attempt < AUTH_MAX_ATTEMPTS; attempt++) {
            try {
                const authPromise = supabase.auth.getUser(token);
                const timeoutPromise = new Promise<never>((_, reject) =>
                    setTimeout(() => reject(new Error('Auth Timeout')), AUTH_TIMEOUT_MS)
                );

                const { data, error } = (await Promise.race([authPromise, timeoutPromise])) as {
                    data?: { user?: { id: string; email?: string; email_confirmed_at?: string | null } | null };
                    error?: { message?: string; status?: number } | null;
                };

                authUser = data?.user ?? null;
                authError = error ?? null;
                if (authUser || (authError && authError.status !== 500)) break;
            } catch (err) {
                const message = err instanceof Error ? err.message : 'Unknown auth error';
                logger.error({ attempt: attempt + 1, err: message }, 'Supabase auth verification attempt failed');
            }
            if (attempt < AUTH_MAX_ATTEMPTS - 1) {
                await new Promise((resolve) => setTimeout(resolve, 1000));
            }
        }

        if (authError || !authUser) {
            logger.warn({ status: authError?.status }, 'Supabase token verification failed');
            return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired authentication token' });
        }

        const isEmailVerified = Boolean(authUser.email && authUser.email_confirmed_at);

        // Synchronize authenticated identity with PostgreSQL (fail closed if DB sync fails).
        let dbUser = await prisma.user.findUnique({ where: { id: authUser.id } });

        if (!dbUser && authUser.email) {
            const existingByEmail = await prisma.user.findUnique({ where: { email: authUser.email } });

            if (existingByEmail && existingByEmail.id !== authUser.id) {
                // Prevent account takeover via unverified email collision.
                if (!isEmailVerified) {
                    logger.warn(
                        { existingUserId: existingByEmail.id, incomingUserId: authUser.id },
                        'Blocked unverified email identity collision'
                    );
                    return res.status(409).json({
                        error: 'Conflict',
                        message: 'An account with this email already exists and email ownership is not verified.',
                    });
                }

                // Verified email collision (e.g. Supabase user recreated): migrate all relations atomically
                // while preserving the existing role/limits and recording an AuditLog entry.
                dbUser = await prisma.$transaction(async (tx) => {
                    await tx.user.update({
                        where: { id: existingByEmail.id },
                        data: { email: null },
                    });

                    const migratedUser = await tx.user.create({
                        data: {
                            id: authUser.id,
                            email: authUser.email,
                            role: existingByEmail.role,
                            tier: existingByEmail.tier,
                            dailyLimit: existingByEmail.dailyLimit,
                            maxCampaigns: existingByEmail.maxCampaigns,
                            leadsFoundToday: existingByEmail.leadsFoundToday,
                            creditBalance: existingByEmail.creditBalance,
                            monthlyCycleLimit: existingByEmail.monthlyCycleLimit,
                            cyclesRemaining: existingByEmail.cyclesRemaining,
                            leadsPerCycle: existingByEmail.leadsPerCycle,
                            automationMode: existingByEmail.automationMode,
                            autoRunFrequency: existingByEmail.autoRunFrequency,
                            paymentStatus: existingByEmail.paymentStatus,
                        },
                    });

                    await Promise.all([
                        tx.campaign.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                        tx.cycleRun.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                        tx.transaction.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                        tx.profile.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                        tx.clientWorkspace.updateMany({ where: { ownerId: existingByEmail.id }, data: { ownerId: authUser.id } }),
                        tx.whatsAppAccount.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                        tx.suppressionEntry.updateMany({ where: { userId: existingByEmail.id }, data: { userId: authUser.id } }),
                    ]);

                    await tx.auditLog.create({
                        data: {
                            actorUserId: authUser.id,
                            action: 'user.identity_migrated',
                            targetType: 'User',
                            targetId: authUser.id,
                            metadata: { previousUserId: existingByEmail.id },
                        },
                    });

                    await tx.user.delete({ where: { id: existingByEmail.id } });
                    return migratedUser;
                });

                logger.info(
                    { previousUserId: existingByEmail.id, newUserId: authUser.id },
                    'Verified email identity migration completed'
                );
            }
        }

        if (!dbUser) {
            // Least-privilege defaults for new accounts — Admin explicitly promotes roles & sets limits.
            dbUser = await prisma.user.upsert({
                where: { id: authUser.id },
                update: authUser.email ? { email: authUser.email } : {},
                create: {
                    id: authUser.id,
                    email: authUser.email ?? null,
                    role: 'CLIENT',
                    paymentStatus: 'free',
                    tier: 'FREE',
                    cyclesRemaining: 0,
                    monthlyCycleLimit: 0,
                    dailyLimit: 0,
                    maxCampaigns: 0,
                    leadsPerCycle: 10,
                    automationMode: 'MANUAL',
                    autoRunFrequency: 'MANUAL',
                },
            });
        } else if (authUser.email && dbUser.email !== authUser.email) {
            dbUser = await prisma.user.update({
                where: { id: dbUser.id },
                data: { email: authUser.email },
            });
        }

        req.user = {
            id: dbUser.id,
            email: dbUser.email ?? authUser.email ?? undefined,
            role: dbUser.role,
            paymentStatus: dbUser.paymentStatus,
            tier: dbUser.tier,
        };

        next();
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        logger.error({ err: message }, 'Auth middleware database/verification failure');
        return res.status(503).json({ error: 'Service Unavailable', message: 'Authentication service temporarily unavailable' });
    }
};

/**
 * Enforces agency administrator privileges (User.role === 'ADMIN').
 * Must always be mounted after `authenticate`.
 */
export const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Authentication required' });
    }
    if (req.user.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Forbidden', message: 'Administrator privileges required' });
    }
    next();
};
