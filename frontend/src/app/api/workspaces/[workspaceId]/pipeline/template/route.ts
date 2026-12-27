import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';
import { getWorkspaceTemplates } from '@/lib/server/pipelineAgentService';
import {
  DEFAULT_B2B_FLAG_RULES,
  DEFAULT_B2B_STAGE_DEFINITIONS,
  DEFAULT_VIP_FLAG_RULES,
  DEFAULT_VIP_STAGE_DEFINITIONS,
  PIPELINE_MERGE_VARIABLES,
  validatePipelineTemplateInput,
} from '@/lib/server/pipelineHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const templates = await getWorkspaceTemplates(authorized.id);
    return NextResponse.json({
      templates,
      mergeVariables: PIPELINE_MERGE_VARIABLES,
      defaultsByTrack: {
        B2B_BUSINESS: {
          stageDefinitions: DEFAULT_B2B_STAGE_DEFINITIONS,
          flagRules: DEFAULT_B2B_FLAG_RULES,
        },
        VIP_NFC_DINER: {
          stageDefinitions: DEFAULT_VIP_STAGE_DEFINITIONS,
          flagRules: DEFAULT_VIP_FLAG_RULES,
        },
      },
    });
  } catch (err) {
    console.error('GET pipeline template failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load pipeline templates' }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;
  try {
    const authorized = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!authorized) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const parsedBody = await readJsonObject(req, 128 * 1024);
    if (parsedBody.error !== null) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }

    const validated = validatePipelineTemplateInput(parsedBody.data, authorized.countryCode || 'ZW');
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const saved = await prisma.$transaction(async (tx) => {
      const payload = {
        name: validated.data.name,
        isActive: validated.data.isActive,
        ignoreUnknownSenders: validated.data.ignoreUnknownSenders,
        endEmoji: validated.data.endEmoji,
        replyMode: validated.data.replyMode,
        systemInstructions: validated.data.systemInstructions,
        templateBody: validated.data.templateBody,
        touch2TemplateBody: validated.data.touch2TemplateBody,
        touch3TemplateBody: validated.data.touch3TemplateBody,
        touch2DelayDays: validated.data.touch2DelayDays,
        touch3DelayDays: validated.data.touch3DelayDays,
        stageDefinitions: validated.data.stageDefinitions as unknown as object,
        flagRules: validated.data.flagRules as unknown as object,
        maxAutoRepliesPerThread: validated.data.maxAutoRepliesPerThread,
        autoReplyCooldownSeconds: validated.data.autoReplyCooldownSeconds,
        alertWebhookUrl: validated.data.alertWebhookUrl,
        alertWhatsAppPhoneE164: validated.data.alertWhatsAppPhoneE164,
      };

      const row = await tx.salesPipelineTemplate.upsert({
        where: {
          workspaceId_audienceTrack: {
            workspaceId: authorized.id,
            audienceTrack: validated.data.audienceTrack,
          },
        },
        update: payload,
        create: {
          workspaceId: authorized.id,
          audienceTrack: validated.data.audienceTrack,
          ...payload,
        },
      });

      // Keep workspace-level unknown-sender guard consistent across both tracks.
      await tx.salesPipelineTemplate.updateMany({
        where: { workspaceId: authorized.id },
        data: { ignoreUnknownSenders: validated.data.ignoreUnknownSenders },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: authorized.id,
          actorUserId: auth.ctx.id,
          action: 'pipeline.template_saved',
          targetType: 'SalesPipelineTemplate',
          targetId: row.id,
          metadata: {
            audienceTrack: row.audienceTrack,
            replyMode: row.replyMode,
            ignoreUnknownSenders: row.ignoreUnknownSenders,
            maxAutoRepliesPerThread: row.maxAutoRepliesPerThread,
            flagRuleCount: validated.data.flagRules.length,
            hasAlertWebhook: Boolean(row.alertWebhookUrl),
          },
        },
      });

      return row;
    });

    return NextResponse.json({
      template: {
        ...saved,
        stageDefinitions: validated.data.stageDefinitions,
        flagRules: validated.data.flagRules,
      },
    });
  } catch (err) {
    console.error('PUT pipeline template failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to save pipeline template' }, { status: 500 });
  }
}
