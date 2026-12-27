import prisma from './lib/prisma.js';
import { logger } from './lib/logger.js';
import { createAndRunCampaignCycle, resetExpiredDailyQuotas, runCampaignCycle } from './services/discoveryEngine.js';
import { cleanupStaleCycles } from './services/databaseCleanup.js';
import { scraper } from './services/scraper.js';

// Headless lead discovery runner (invoked by GitHub Actions or manual CLI run).
// CAMPAIGN_ID=id   -> run only a specific campaign (used by repository_dispatch)
// CYCLE_RUN_ID=id  -> pre-created cycle record to update (from Vercel dispatch)
const TARGET_CAMPAIGN_ID = process.env.CAMPAIGN_ID?.trim() || '';
const CYCLE_RUN_ID = process.env.CYCLE_RUN_ID?.trim() || '';

async function runTargetedCampaign(campaignId: string, existingCycleRunId?: string) {
    logger.info(`[Engine] Targeted run for campaign: ${campaignId}`);

    const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { id: true, userId: true, status: true, name: true, audienceSource: true },
    });

    if (!campaign) {
        logger.error(`[Engine] Campaign ${campaignId} not found.`);
        process.exit(1);
    }

    if (campaign.status !== 'ACTIVE') {
        logger.warn(`[Engine] Campaign "${campaign.name}" is ${campaign.status} — skipping.`);
        process.exit(0);
    }

    if (campaign.audienceSource === 'VIP_ONLY') {
        logger.info(`[Engine] Campaign "${campaign.name}" is VIP_ONLY — skipping B2B discovery.`);
        process.exit(0);
    }

    await resetExpiredDailyQuotas();

    if (existingCycleRunId) {
        await runCampaignCycle(existingCycleRunId);
    } else {
        await createAndRunCampaignCycle(campaign.id, campaign.userId, 'MANUAL', { awaitCompletion: true });
    }

    logger.info(`[Engine] Targeted run for campaign ${campaignId} complete.`);
}

async function runSweep() {
    logger.info('Engine started in headless sweep mode.');

    await resetExpiredDailyQuotas();

    await cleanupStaleCycles(false).catch((err: unknown) =>
        logger.error({ err }, 'Stale cycle cleanup failed in sweep run')
    );

    // 1. Process all QUEUED cycles waiting in the database (from UI triggers)
    const queuedRuns = await prisma.cycleRun.findMany({
        where: { status: 'QUEUED' },
        orderBy: { createdAt: 'asc' },
    });

    if (queuedRuns.length > 0) {
        logger.info(`Found ${queuedRuns.length} QUEUED cycle run(s). Executing sweeps...`);
        for (const run of queuedRuns) {
            try {
                logger.info(`Executing queued cycle: ${run.id} for campaign: ${run.campaignId}`);
                await runCampaignCycle(run.id);
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : String(err);
                logger.error({ err: message, cycleId: run.id }, 'Failed to execute queued cycle');
            }
        }
    }

    // 2. Process active campaigns due for a discovery sweep
    const activeCampaigns = await prisma.campaign.findMany({
        where: { status: 'ACTIVE', audienceSource: { not: 'VIP_ONLY' } },
        select: { id: true, userId: true, name: true },
    });

    if (activeCampaigns.length > 0) {
        logger.info(`Found ${activeCampaigns.length} active campaign(s). Checking discovery sweeps...`);
        for (const campaign of activeCampaigns) {
            const activeOrRecent = await prisma.cycleRun.findFirst({
                where: {
                    campaignId: campaign.id,
                    status: { in: ['RUNNING', 'QUEUED'] },
                },
            });

            if (activeOrRecent) {
                logger.info(`Campaign "${campaign.name}" already has an active/queued cycle. Skipping.`);
                continue;
            }

            const lastCompleted = await prisma.cycleRun.findFirst({
                where: { campaignId: campaign.id, status: 'COMPLETED' },
                orderBy: { createdAt: 'desc' },
            });

            const shouldSweep =
                !lastCompleted || Date.now() - lastCompleted.createdAt.getTime() > 6 * 60 * 60 * 1000;
            if (shouldSweep) {
                try {
                    logger.info(`Triggering discovery sweep for campaign: "${campaign.name}" (${campaign.id})`);
                    await createAndRunCampaignCycle(campaign.id, campaign.userId, 'SYSTEM', { awaitCompletion: true });
                } catch (err: unknown) {
                    const message = err instanceof Error ? err.message : String(err);
                    logger.warn({ err: message, campaignId: campaign.id }, 'Campaign sweep skipped');
                }
            }
        }
    } else {
        logger.info('Standby: No active campaigns found in database.');
    }

    logger.info('All scheduled sweeps and queued cycles finished.');
}

async function startEngine() {
    try {
        if (TARGET_CAMPAIGN_ID) {
            logger.info(`Engine started in TARGETED mode. Campaign: ${TARGET_CAMPAIGN_ID}`);
            await runTargetedCampaign(TARGET_CAMPAIGN_ID, CYCLE_RUN_ID);
        } else {
            await runSweep();
        }
    } finally {
        await scraper.close().catch(() => undefined);
        await prisma.$disconnect().catch(() => undefined);
    }

    process.exit(0);
}

process.on('unhandledRejection', (reason, promise) => {
    logger.error({ reason, promise }, 'Unhandled Rejection at Promise');
});

startEngine().catch(async (err: unknown) => {
    logger.error({ err }, 'Engine failed to start');
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
});
