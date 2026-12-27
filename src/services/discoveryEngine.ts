import prisma from '../lib/prisma.js';
import { Prisma } from '@prisma/client';
import { logger } from '../lib/logger.js';
import { queryGenerator, QueryData } from './queryGenerator.js';
import { scraper } from './scraper.js';
import { aiService } from './aiService.js';
import { messageGenerator } from './messageGenerator.js';
import { cleanupDatabase } from './databaseCleanup.js';
import { contactExtractor } from './contactExtractor.js';
import { buildContactBundle, hasUsableContactRoute } from './contactIntelligence.js';
import { withRetry, sleep } from '../lib/utils.js';
import { scorePooledBusinessMatch } from '../lib/businessPoolHelpers.js';
import {
    computeCycleDeadlineMs,
    DEFAULT_CYCLE_RUNTIME_MS,
    DEFAULT_ZERO_YIELD_ROUNDS,
    resolveCycleCompletionOutcome,
    shouldContinueCycleLoop,
    type CycleStopReason,
} from '../lib/cycleRuntimeHelpers.js';

function normalizeWebsite(url?: string | null) {
    if (!url) return null;
    try {
        const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
        parsed.hash = '';
        parsed.search = '';
        parsed.pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
        return parsed.toString().replace(/\/$/, '');
    } catch {
        return url.trim() || null;
    }
}

function uniqueStrings(values: unknown): string[] {
    if (!Array.isArray(values)) return [];
    return Array.from(new Set(values.filter((value): value is string => typeof value === 'string' && value.trim().length > 0).map(value => value.trim())));
}

function uniquePeople(values: unknown): Array<Record<string, unknown>> {
    if (!Array.isArray(values)) return [];
    const seen = new Set<string>();
    return values
        .filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && typeof (value as any).name === 'string')
        .filter(person => {
            const key = `${String(person.name).toLowerCase()}|${String(person.profileUrl || '')}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}

const COUNTRY_CALLING_CODES: Readonly<Record<string, string>> = {
    ZW: '263',
    ZA: '27',
    BW: '267',
    ZM: '260',
    KE: '254',
    NG: '234',
    GB: '44',
    UK: '44',
    US: '1',
    CA: '1',
    AE: '971',
    AU: '61',
};

function normalizeScrapedPhone(raw?: string | null, countryCode = 'ZW'): string | null {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;

    let cleaned = trimmed.replace(/[\s().-]/g, '');
    if (cleaned.startsWith('00')) {
        cleaned = `+${cleaned.slice(2)}`;
    }
    if (cleaned.startsWith('+')) {
        const digits = cleaned.slice(1).replace(/\D/g, '');
        if (digits.length >= 8 && digits.length <= 15) return `+${digits}`;
        return trimmed;
    }

    const digitsOnly = cleaned.replace(/\D/g, '');
    const dialCode = COUNTRY_CALLING_CODES[countryCode.trim().toUpperCase()] || '263';
    if (digitsOnly.startsWith('0') && digitsOnly.length >= 8 && digitsOnly.length <= 11) {
        const candidate = `${dialCode}${digitsOnly.slice(1)}`;
        if (candidate.length >= 8 && candidate.length <= 15) return `+${candidate}`;
    }
    if (digitsOnly.startsWith(dialCode) && digitsOnly.length >= 9 && digitsOnly.length <= 15) {
        return `+${digitsOnly}`;
    }
    return trimmed;
}

async function syncLeadToDb(business: any, enrichment: any, campaign: any, sweepId?: string, sweepDate?: Date, cycleRunId?: string) {
    const cleanName = enrichment.brandName;
    const painPoint = enrichment.painPoint || 'operational friction';
    const message = await messageGenerator.generate(campaign, cleanName, enrichment.industry || 'your industry', painPoint, campaign.productName);
    business.website = normalizeWebsite(business.website);
    if (business.phone) business.phone = normalizeScrapedPhone(business.phone, campaign.targetCountry || 'ZW');
    if (business.email) business.email = String(business.email).trim().toLowerCase();
    const contactBundle = buildContactBundle(business);
    const websiteVariants = [business.website, normalizeWebsite(business.website)].filter(Boolean) as string[];
    const identityMatches = [
        business.phone ? { phone: business.phone } : null,
        ...websiteVariants.map(website => ({ website })),
        business.email ? { email: business.email } : null,
    ].filter(Boolean) as Array<{ phone?: string; website?: string; email?: string }>;

    return await prisma.$transaction(async (tx: any) => {
        let dbBusiness = await tx.business.findFirst({
            where: identityMatches.length > 0
                ? { name: cleanName, OR: identityMatches }
                : { name: cleanName }
        });

        const businessData = {
            name: cleanName,
            website: contactBundle.website || business.website || null,
            phone: contactBundle.phone || business.phone || null,
            email: contactBundle.email || business.email || null,
            address: business.address || undefined,
            category: business.category || enrichment.industry || undefined,
            companySize: enrichment.companySize || business.companySize || undefined,
            contactStatus: contactBundle.contactStatus,
            contactPages: contactBundle.contactPages as any,
            socialProfiles: contactBundle.socialProfiles as any,
            decisionMakers: contactBundle.decisionMakers as any,
            bestContactChannel: contactBundle.bestContactChannel,
            contactConfidence: contactBundle.contactConfidence,
            contactEvidence: contactBundle.contactEvidence as any,
        };

        if (!dbBusiness) {
            dbBusiness = await tx.business.create({ data: businessData });
        } else {
            const mergedContactPages = uniqueStrings([...(uniqueStrings(dbBusiness.contactPages)), ...contactBundle.contactPages]);
            const mergedSocialProfiles = uniqueStrings([...(uniqueStrings(dbBusiness.socialProfiles)), ...contactBundle.socialProfiles]);
            const mergedDecisionMakers = uniquePeople([...(uniquePeople(dbBusiness.decisionMakers)), ...contactBundle.decisionMakers]);
            const mergedBundle = buildContactBundle({
                email: dbBusiness.email || businessData.email,
                phone: dbBusiness.phone || businessData.phone,
                website: dbBusiness.website || businessData.website,
                contactPages: mergedContactPages,
                socialProfiles: mergedSocialProfiles,
                decisionMakers: mergedDecisionMakers as any,
            });

            dbBusiness = await tx.business.update({
                where: { id: dbBusiness.id },
                data: {
                    website: dbBusiness.website || businessData.website,
                    phone: dbBusiness.phone || businessData.phone,
                    email: dbBusiness.email || businessData.email,
                    address: dbBusiness.address || businessData.address,
                    category: dbBusiness.category || businessData.category,
                    companySize: dbBusiness.companySize || businessData.companySize,
                    contactStatus: mergedBundle.contactStatus,
                    contactPages: mergedBundle.contactPages as any,
                    socialProfiles: mergedBundle.socialProfiles as any,
                    decisionMakers: mergedBundle.decisionMakers as any,
                    bestContactChannel: mergedBundle.bestContactChannel,
                    contactConfidence: Math.max(dbBusiness.contactConfidence || 0, mergedBundle.contactConfidence),
                    contactEvidence: mergedBundle.contactEvidence as any,
                }
            });
        }

        // Vital Check: Ensure campaign still exists (prevents Ghost Loop errors after Nuclear Purge)
        const campaignExists = await tx.campaign.findUnique({ where: { id: campaign.id } });
        if (!campaignExists) {
            logger.warn(`⚠️ [GHOST] Aborting sync. Campaign ${campaign.id} no longer exists.`);
            return null;
        }

        const existingLead = await tx.lead.findFirst({ where: { businessId: dbBusiness.id, campaignId: campaign.id } });
        if (existingLead) return null;

        const newLead = await tx.lead.create({
            data: {
                campaignId: campaign.id,
                businessId: dbBusiness.id,
                industry: enrichment.industry,
                painPoint: enrichment.painPoint,
                suggestedMessage: message,
                cycleRunId: cycleRunId || null,
                sweepId: sweepId || null,
                sweepDate: sweepDate || null
            }
        });

        logger.info(`✅ [SYNC] Lead saved successfully: ${cleanName} for Campaign: ${campaign.name}`);
        return newLead;
    });
}

// ── Scraper card limit per query — matches scroll capacity ──
const CARD_LIMIT = 40;

export async function resetExpiredDailyQuotas(): Promise<void> {
    try {
        const now = new Date();
        const threshold = new Date(now.getTime() - 23 * 60 * 60 * 1000);
        await prisma.user.updateMany({
            where: { lastQuotaReset: { lt: threshold } },
            data: { leadsFoundToday: 0, lastQuotaReset: now },
        });
    } catch (e: unknown) {
        logger.error({ err: e instanceof Error ? e.message : String(e) }, 'Quota reset failed');
    }
}

async function enrichAndSaveCandidate(
    business: any,
    campaign: any,
    user: { id: string; leadsFoundToday: number; dailyLimit: number },
    sweepId?: string,
    sweepDate?: Date,
    cycleRunId?: string,
    skipWebsiteExtraction = false
): Promise<boolean> {
    let visualIntel: Buffer | null = null;
    business.website = normalizeWebsite(business.website);
    if (business.email) business.email = String(business.email).trim().toLowerCase();

    if (!skipWebsiteExtraction && business.website) {
        try {
            const deepData = await withRetry(
                () => contactExtractor.extract(business.website!),
                { retries: 2, delay: 1000, factor: 1.5, taskName: `Extract: ${business.name}` }
            );
            business.email = business.email || deepData.email;
            business.phone = business.phone || deepData.phone;
            business.contactPages = Array.from(new Set([...(business.contactPages || []), ...(deepData.contactPages || [])]));
            business.socialProfiles = Array.from(new Set([...(business.socialProfiles || []), ...(deepData.socialProfiles || [])]));
            business.decisionMakers = [...(business.decisionMakers || []), ...(deepData.decisionMakers || [])].slice(0, 8);
            visualIntel = deepData.screenshot || null;
        } catch {
            logger.warn(`[EXTRACT] Contact extraction failed for ${business.name} after retries.`);
        }
    }

    const contactBundle = buildContactBundle(business);
    business.contactStatus = contactBundle.contactStatus;
    business.bestContactChannel = contactBundle.bestContactChannel;
    business.contactConfidence = contactBundle.contactConfidence;
    business.contactEvidence = contactBundle.contactEvidence;

    if (!hasUsableContactRoute(contactBundle)) {
        logger.warn(`[QUALITY CONTROL] Skipping ${business.name} - No usable contact route found.`);
        return false;
    }

    const telemetry = [
        business.address || '',
        business.website || 'No Site',
        `Contact status: ${contactBundle.contactStatus}`,
        `Best channel: ${contactBundle.bestContactChannel || 'unknown'}`,
        `Evidence: ${contactBundle.contactEvidence.join(', ')}`,
    ].join(' | ');

    let enrichment;
    try {
        enrichment = await withRetry(
            () => aiService.enrichLead(business.name, business.category ?? undefined, {
                productDescription: campaign.productDescription,
                targetPainPoints: campaign.targetPainPoints
            }, telemetry, visualIntel),
            { retries: 2, delay: 1000, factor: 2, taskName: `AI Enrich: ${business.name}` }
        );
    } catch {
        logger.warn(`[FALLBACK] AI Enrichment failed for ${business.name}. Using raw data.`);
        enrichment = {
            brandName: business.name,
            industry: business.category || 'General',
            painPoint: 'efficiency',
            companySize: 'Small'
        };
    }

    const targetSize = campaign.targetBusinessSize || 'ANY';
    const leadSize = String(enrichment.companySize || 'Small').toUpperCase();
    const isMatch =
        targetSize === 'ANY' ||
        (targetSize === 'SMALL' && leadSize === 'SMALL') ||
        (targetSize === 'MEDIUM' && (leadSize === 'SMALL' || leadSize === 'MEDIUM')) ||
        (targetSize === 'LARGE' && (leadSize === 'MEDIUM' || leadSize === 'LARGE'));

    if (!isMatch) {
        logger.info(`[SILENT DISCARD] Skipping lead ${business.name} - qualified size is ${leadSize} but campaign targets ${targetSize}.`);
        return false;
    }

    const result = await syncLeadToDb(business, enrichment, campaign, sweepId, sweepDate, cycleRunId);
    if (!result) return false;

    await prisma.user.update({ where: { id: user.id }, data: { leadsFoundToday: { increment: 1 } } });
    user.leadsFoundToday++;
    await sleep(4000);
    return true;
}

export async function processLeadsForQuery(campaign: any, queryData: QueryData, targetCount: number, sweepId?: string, sweepDate?: Date, cycleRunId?: string, cardLimit: number = CARD_LIMIT): Promise<number> {
    let leadsFound = 0;
    try {
        if (!campaign || campaign.status !== 'ACTIVE' || targetCount <= 0) return 0;

        const user = await prisma.user.findUnique({ where: { id: campaign.userId } });
        if (!user) return 0;

        const effectiveDailyLimit =
            typeof campaign.workspace?.dailyLeadLimit === 'number' && campaign.workspace.dailyLeadLimit > 0
                ? campaign.workspace.dailyLeadLimit
                : user.dailyLimit;

        // 1. Shared Business Directory Pool lookup (reuse already-scraped nearby businesses first)
        const poolLocation = (queryData.location || campaign.locations?.[0] || '').trim();
        const poolCandidates = await prisma.business.findMany({
            where: {
                leads: { none: { campaignId: campaign.id } },
                OR: [
                    { AND: [{ phone: { not: null } }, { phone: { not: '' } }] },
                    { AND: [{ email: { not: null } }, { email: { not: '' } }] },
                ],
                ...(poolLocation
                    ? { address: { contains: poolLocation, mode: 'insensitive' } }
                    : {}),
            },
            take: Math.max(targetCount * 3, 25),
            orderBy: { updatedAt: 'desc' },
        });

        const rankedPool = poolCandidates
            .map((biz) => ({
                biz,
                score: scorePooledBusinessMatch(
                    biz,
                    queryData.location ? [queryData.location] : campaign.locations || [],
                    queryData.industry ? [queryData.industry] : campaign.industries || []
                ),
            }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score);

        let reusedFromPool = 0;
        for (const { biz } of rankedPool) {
            if (leadsFound >= targetCount) break;
            if (user.leadsFoundToday >= effectiveDailyLimit && user.role !== 'ADMIN') break;

            const saved = await enrichAndSaveCandidate(
                { ...biz },
                campaign,
                user,
                sweepId,
                sweepDate,
                cycleRunId,
                true // reuse stored contact details without re-launching Chromium
            );
            if (saved) {
                leadsFound++;
                reusedFromPool++;
            }
        }

        if (reusedFromPool > 0) {
            logger.info(
                { campaignId: campaign.id, reusedFromPool, targetCount, location: poolLocation },
                '[POOL HIT] Reused businesses from shared directory pool'
            );
        }

        if (leadsFound >= targetCount) {
            logger.info(`[POOL HIT] Fulfilled target (${leadsFound}/${targetCount}) from shared directory — skipped browser scrape.`);
            return leadsFound;
        }

        // 2. Fall back to live Playwright scraping only for the remaining gap
        const remainingNeeded = targetCount - leadsFound;
        let businesses: any[] = [];
        let sources = campaign.assignedSources && campaign.assignedSources.length > 0 ? campaign.assignedSources : ['GOOGLE_MAPS'];
        if (sources.length === 1 && sources[0] === 'GOOGLE_MAPS') {
            sources = ['GOOGLE_MAPS', 'APPLE_MAPS', 'GOOGLE_SEARCH'];
        }
        for (const src of sources) {
            try {
                const scraped = await withRetry(
                    () => scraper.scrape(queryData.query, queryData.country, queryData.page, cardLimit, src),
                    { retries: 3, delay: 2000, factor: 2, taskName: `Scrape: ${queryData.query} on ${src}` }
                ).catch(() => []);
                if (scraped && scraped.length > 0) {
                    businesses = [...businesses, ...scraped];
                }
            } catch (err) {
                logger.error({ err, source: src }, 'Scrape query failed for source');
            }
        }

        if (!businesses || businesses.length === 0) return leadsFound;

        const seenBusinesses = new Set<string>();
        const uniqueBusinesses = businesses.filter((b) => {
            const key = `${b.name.toLowerCase()}|${normalizeWebsite(b.website) || ''}`;
            if (seenBusinesses.has(key)) return false;
            seenBusinesses.add(key);
            return true;
        });

        let scrapedSaved = 0;
        for (const business of uniqueBusinesses) {
            try {
                if (scrapedSaved >= remainingNeeded || leadsFound >= targetCount) {
                    logger.info(`[YIELD LIMIT] Reached target count of ${targetCount} leads. Stopping query batch.`);
                    break;
                }
                if (user.leadsFoundToday >= effectiveDailyLimit && user.role !== 'ADMIN') break;

                const saved = await enrichAndSaveCandidate(
                    business,
                    campaign,
                    user,
                    sweepId,
                    sweepDate,
                    cycleRunId,
                    false
                );
                if (saved) {
                    leadsFound++;
                    scrapedSaved++;
                }
            } catch (err) {
                logger.error({ err }, 'Individual lead processing failed. Continuing batch.');
            }
        }
        return leadsFound;
    } catch (error) {
        logger.error({ error }, 'Query processing cycle failed');
        return leadsFound;
    }
}

// ══════════════════════════════════════════════════════════════════════════
//  SINGLE PASS — processes every active campaign once toward its daily quota
// ══════════════════════════════════════════════════════════════════════════
export async function triggerEngineCycle() {
    logger.info('🚀 Cycle pass start');
    const cycleSummary: { campaign: string, count: number }[] = [];

    // ── QUOTA RESET PROTOCOL ──
    try {
        const now = new Date();
        const threshold = new Date(now.getTime() - 23 * 60 * 60 * 1000); // 23h tolerance
        await prisma.user.updateMany({
            where: { lastQuotaReset: { lt: threshold } },
            data: { leadsFoundToday: 0, lastQuotaReset: now }
        });
        logger.info('🔄 Daily quotas reset checked');
    } catch (e: any) {
        logger.error({ err: e.message }, 'Quota reset failed');
    }

    const sweepId = `sweep_${Date.now()}`;
    const sweepDate = new Date();
    const userResults: Record<string, { campaignName: string, count: number }[]> = {};

    try {
        const activeCampaigns = await prisma.campaign.findMany({
            where: { status: 'ACTIVE', audienceSource: { not: 'VIP_ONLY' } },
            include: { user: true, workspace: { select: { id: true, dailyLeadLimit: true, leadsPerCycle: true } } }
        });

        if (activeCampaigns.length === 0) return [];

        for (const campaign of activeCampaigns) {
            // ── PRE-FLIGHT IDENTITY CHECK ──
            const isIdentityComplete =
                campaign.productDescription?.length > 10 &&
                campaign.targetPainPoints?.length > 5 &&
                campaign.locations.length > 0 &&
                campaign.industries.length > 0;

            if (!isIdentityComplete) {
                logger.warn(`⚠️ [QUALITY GUARD] Campaign "${campaign.name}" skipped: identity incomplete.`);
                continue;
            }

            // Always re-fetch user so leadsFoundToday is fresh for each campaign
            const user = await prisma.user.findUnique({ where: { id: campaign.userId } });
            if (!user) continue;

            // ── FAIR SHARE QUOTA SPLITTING ──
            const userActiveCampaigns = activeCampaigns.filter((c: any) => c.userId === user.id);
            const dailyRemaining = user.dailyLimit - user.leadsFoundToday;

            // 80% per pass — aggressive to hit tier quotas faster
            const totalPassTarget = Math.ceil(user.dailyLimit * 0.8);
            const passTargetForUser = Math.min(totalPassTarget, dailyRemaining);
            const target = Math.max(1, Math.floor(passTargetForUser / userActiveCampaigns.length));

            if (target <= 0 || dailyRemaining <= 0) {
                logger.info(`⏹️ [QUOTA] "${campaign.name}" skipped: limit reached (${user.leadsFoundToday}/${user.dailyLimit}).`);
                continue;
            }

            let campaignTotal = 0;
            let round = 0;
            const MAX_ROUNDS = 25;

            logger.info(`🎯 "${campaign.name}" — Pass target: ${target} | Daily: ${user.leadsFoundToday}/${user.dailyLimit}`);

            while (campaignTotal < target && round < MAX_ROUNDS) {
                round++;
                logger.info(`🔄 Round ${round} — need ${target - campaignTotal} more for "${campaign.name}"`);

                const queries = await queryGenerator.generateBatchQueries(20, campaign);
                if (queries.length === 0) break;

                for (const query of queries) {
                    const stillNeeded = target - campaignTotal;
                    if (stillNeeded <= 0) break;

                    const count = await processLeadsForQuery(campaign, query, Math.min(CARD_LIMIT, stillNeeded), sweepId, sweepDate, undefined, CARD_LIMIT);
                    campaignTotal += count;
                    await sleep(1000);
                }
            }

            if (!userResults[campaign.userId]) userResults[campaign.userId] = [];
            userResults[campaign.userId]!.push({ campaignName: campaign.name, count: campaignTotal });
            cycleSummary.push({ campaign: campaign.name, count: campaignTotal });
        }

        await cleanupDatabase();
        return cycleSummary;
    } catch (error) {
        logger.error({ error }, 'Cycle pass failed');
        throw error;
    }
}

// ══════════════════════════════════════════════════════════════════════════
//  PERSISTENT QUOTA RUNNER — loops until every active user's daily limit
//  is filled OR the safety time-wall (MAX_RUN_HOURS) is reached.
//
//  This GUARANTEES tier-based lead delivery. Call this once per day.
// ══════════════════════════════════════════════════════════════════════════
export async function runCampaignCycle(cycleRunId: string) {
    const cycle = await prisma.cycleRun.findUnique({
        where: { id: cycleRunId },
        include: {
            campaign: {
                include: {
                    user: true,
                    workspace: { select: { id: true, dailyLeadLimit: true, leadsPerCycle: true } },
                },
            },
            user: true,
        },
    });

    if (!cycle) throw new Error(`CycleRun ${cycleRunId} not found`);
    if (cycle.status === 'RUNNING') {
        logger.warn({ cycleRunId }, '[CYCLE] Cycle is already running');
        return cycle;
    }
    if (cycle.status === 'COMPLETED') {
        logger.info({ cycleRunId }, '[CYCLE] Cycle already completed');
        return cycle;
    }

    const campaign = cycle.campaign;
    const user = cycle.user;

    if (campaign.status !== 'ACTIVE') {
        return prisma.cycleRun.update({
            where: { id: cycleRunId },
            data: { status: 'FAILED', failureReason: 'Campaign is not active', completedAt: new Date() }
        });
    }

    if (campaign.audienceSource === 'VIP_ONLY') {
        logger.info({ cycleRunId, campaignId: campaign.id }, '[CYCLE] VIP_ONLY campaign — skipping B2B discovery');
        return prisma.cycleRun.update({
            where: { id: cycleRunId },
            data: { status: 'COMPLETED', leadsFound: 0, completedAt: new Date() }
        });
    }

    const isIdentityComplete =
        campaign.productDescription?.length > 10 &&
        campaign.targetPainPoints?.length > 5 &&
        campaign.locations.length > 0 &&
        campaign.industries.length > 0;

    if (!isIdentityComplete) {
        return prisma.cycleRun.update({
            where: { id: cycleRunId },
            data: { status: 'FAILED', failureReason: 'Campaign identity is incomplete', completedAt: new Date() }
        });
    }

    const startedAt = new Date();
    const deadline = computeCycleDeadlineMs(startedAt.getTime(), cycle.maxRuntimeMs);
    const sweepId = cycle.id;
    let leadsFound = cycle.leadsFound;
    let zeroYieldRounds = 0;
    const MAX_ZERO_YIELD_ROUNDS = DEFAULT_ZERO_YIELD_ROUNDS;
    let abortedDueToPause = false;
    let stopReason: CycleStopReason | null = null;

    await resetExpiredDailyQuotas();

    await prisma.cycleRun.update({
        where: { id: cycleRunId },
        data: { status: 'RUNNING', startedAt, failureReason: null }
    });

    let heartbeatInterval: NodeJS.Timeout | undefined;

    try {
        // Start background heartbeat to prevent multi-instance / crash detection false positives
        heartbeatInterval = setInterval(async () => {
            try {
                await prisma.cycleRun.update({
                    where: { id: cycleRunId },
                    data: { updatedAt: new Date() }
                });
            } catch (err) {
                logger.debug({ err, cycleRunId }, '[CYCLE] Heartbeat update failed');
            }
        }, 30000);

        logger.info({
            cycleRunId,
            campaignId: campaign.id,
            maxLeads: cycle.maxLeads,
            runtimeBudgetMin: Math.round((deadline - startedAt.getTime()) / 60000),
        }, '[CYCLE] Starting bounded campaign cycle');

        while (true) {
            const loopDecision = shouldContinueCycleLoop({
                leadsFound,
                maxLeads: cycle.maxLeads,
                nowMs: Date.now(),
                deadlineMs: deadline,
                zeroYieldRounds,
                maxZeroYieldRounds: MAX_ZERO_YIELD_ROUNDS,
            });
            if (!loopDecision.shouldContinue) {
                stopReason = loopDecision.stopReason;
                logger.info({ cycleRunId, leadsFound, zeroYieldRounds, stopReason }, '[CYCLE] Exiting discovery loop');
                break;
            }

            // Check if campaign was paused or deactivated
            const currentCampaign = await prisma.campaign.findUnique({
                where: { id: campaign.id },
                select: { status: true }
            });
            if (!currentCampaign || currentCampaign.status !== 'ACTIVE') {
                logger.info({ cycleRunId }, '[CYCLE] Campaign was paused or deactivated. Aborting cycle.');
                abortedDueToPause = true;
                break;
            }

            const stillNeeded = cycle.maxLeads - leadsFound;
            const queries = await queryGenerator.generateBatchQueries(Math.min(10, Math.max(3, stillNeeded)), campaign);
            if (queries.length === 0) break;

            let roundFound = 0;
            for (const query of queries) {
                // Check if campaign was paused inside inner loop
                const innerCampaign = await prisma.campaign.findUnique({
                    where: { id: campaign.id },
                    select: { status: true }
                });
                if (leadsFound >= cycle.maxLeads) {
                    stopReason = 'TARGET_REACHED';
                    break;
                }
                if (!innerCampaign || innerCampaign.status !== 'ACTIVE') {
                    abortedDueToPause = true;
                    break;
                }
                if (Date.now() >= deadline) {
                    stopReason = 'DEADLINE_REACHED';
                    break;
                }

                const count = await processLeadsForQuery(
                    campaign,
                    query,
                    Math.min(CARD_LIMIT, cycle.maxLeads - leadsFound),
                    sweepId,
                    startedAt,
                    cycleRunId,
                    CARD_LIMIT
                );

                leadsFound += count;
                roundFound += count;

                await prisma.cycleRun.update({
                    where: { id: cycleRunId },
                    data: { leadsFound }
                });

                await sleep(1000);
            }

            if (abortedDueToPause || stopReason !== null) break;

            zeroYieldRounds = roundFound === 0 ? zeroYieldRounds + 1 : 0;
            if (roundFound === 0 && zeroYieldRounds < MAX_ZERO_YIELD_ROUNDS && Date.now() < deadline) {
                await sleep(30000);
            }
        }

        const outcome = resolveCycleCompletionOutcome({
            leadsFound,
            maxLeads: cycle.maxLeads,
            abortedDueToPause,
            stopReason,
        });

        const completed = await prisma.cycleRun.update({
            where: { id: cycleRunId },
            data: {
                status: outcome.status,
                leadsFound,
                failureReason: outcome.failureReason,
                completedAt: new Date(),
            },
        });

        logger.info({ cycleRunId, leadsFound, status: outcome.status, stopReason }, '[CYCLE] Bounded campaign cycle finished');
        return completed;
    } catch (error: any) {
        logger.error({ error, cycleRunId }, '[CYCLE] Bounded campaign cycle failed');
        return prisma.cycleRun.update({
            where: { id: cycleRunId },
            data: {
                status: 'FAILED',
                leadsFound,
                failureReason: error.message || 'Unknown cycle failure',
                completedAt: new Date()
            }
        });
    } finally {
        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
        }
    }
}

export async function createAndRunCampaignCycle(
    campaignId: string,
    userId: string,
    triggerType: 'AUTO' | 'MANUAL' | 'SYSTEM' = 'MANUAL',
    options: { awaitCompletion?: boolean } = {}
) {
    const awaitCompletion = options.awaitCompletion ?? true;
    const campaign = await prisma.campaign.findFirst({
        where: {
            id: campaignId,
            userId,
            status: 'ACTIVE',
        },
        include: {
            user: true,
            workspace: { select: { id: true, dailyLeadLimit: true, leadsPerCycle: true } },
        },
    });

    if (!campaign) {
        throw new Error('No active campaign found');
    }

    const isIdentityComplete =
        campaign.productDescription?.length > 10 &&
        campaign.targetPainPoints?.length > 5 &&
        campaign.locations.length > 0 &&
        campaign.industries.length > 0;

    if (!isIdentityComplete) {
        throw new Error('Campaign identity is incomplete. Add product details, pain points, industries, and locations before running a cycle.');
    }

    const activeCycle = await prisma.cycleRun.findFirst({
        where: {
            campaignId,
            userId,
            status: { in: ['QUEUED', 'RUNNING'] }
        },
        select: { id: true }
    });

    if (activeCycle) {
        throw new Error('A discovery cycle is already queued or running for this campaign');
    }

    const maxLeads = Math.max(
        10,
        campaign.workspace?.leadsPerCycle || campaign.user.leadsPerCycle || 20
    );
    const maxRuntimeMs = DEFAULT_CYCLE_RUNTIME_MS;

    logger.info({ campaignId, userId, maxLeads, maxRuntimeMs: `${maxRuntimeMs / 60000}min` }, '[CYCLE] Creating discovery cycle');

    const cycle = await prisma.cycleRun.create({
        data: {
            userId,
            campaignId,
            triggerType,
            maxLeads,
            maxRuntimeMs
        }
    });

    if (awaitCompletion) {
        return await runCampaignCycle(cycle.id);
    }

    runCampaignCycle(cycle.id).catch(err => logger.error({ err, cycleRunId: cycle.id }, '[CYCLE] Background cycle failed'));
    return cycle;
}

export async function runUntilQuotaFilled() {
    const MAX_RUN_HOURS = 8;       // Hard safety wall — never run longer than 8 hours
    const PASS_COOLDOWN_MS = 5000; // 5-second breath between passes
    const startTime = Date.now();
    const deadline = startTime + MAX_RUN_HOURS * 60 * 60 * 1000;

    let passNumber = 0;
    let totalLeadsAllPasses = 0;

    logger.info(`🏁 [QUOTA RUNNER] Starting. Will stop when all quotas filled or after ${MAX_RUN_HOURS}h.`);

    while (Date.now() < deadline) {
        passNumber++;
        logger.info(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
        logger.info(`📦 [QUOTA RUNNER] Pass #${passNumber} starting...`);
        logger.info(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

        // Check upfront if all active users have already filled their quota
        const usersWithActiveQuota = await prisma.user.findMany({
            where: {
                paymentStatus: 'active',
                campaigns: { some: { status: 'ACTIVE' } }
            },
            select: { id: true, email: true, dailyLimit: true, leadsFoundToday: true }
        });

        const unfilled = usersWithActiveQuota.filter((u: any) => u.leadsFoundToday < u.dailyLimit);

        if (unfilled.length === 0) {
            logger.info(`🎉 [QUOTA RUNNER] All users have hit their daily limits! Stopping after ${passNumber - 1} passes.`);
            break;
        }

        logger.info(`[QUOTA RUNNER] ${unfilled.length} user(s) still need leads:`);
        for (const u of unfilled) {
            logger.info(`  ➤ ${u.email}: ${u.leadsFoundToday}/${u.dailyLimit} (${u.dailyLimit - u.leadsFoundToday} remaining)`);
        }

        // Run a single pass of the engine
        const passResults = await triggerEngineCycle();
        const passTotal = passResults.reduce((sum, r) => sum + r.count, 0);
        totalLeadsAllPasses += passTotal;

        const elapsedMins = Math.round((Date.now() - startTime) / 60000);
        logger.info(`✅ [QUOTA RUNNER] Pass #${passNumber} done. +${passTotal} leads | Total: ${totalLeadsAllPasses} | Elapsed: ${elapsedMins}min`);

        if (passTotal === 0) {
            // Zero leads means scraper is hitting CAPTCHA/throttling — back off before retrying
            logger.warn(`⚠️ [QUOTA RUNNER] Zero leads this pass — backing off 2 minutes before retrying...`);
            await sleep(120000);
        } else {
            await sleep(PASS_COOLDOWN_MS);
        }
    }

    if (Date.now() >= deadline) {
        logger.warn(`⏰ [QUOTA RUNNER] Safety time-wall reached (${MAX_RUN_HOURS}h). Stopping to protect resources.`);
    }

    logger.info(`🏁 [QUOTA RUNNER] Done. Total: ${totalLeadsAllPasses} leads across ${passNumber} passes.`);
    return totalLeadsAllPasses;
}
