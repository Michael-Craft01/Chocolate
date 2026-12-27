import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/server/auth';
import { normalizePhoneToE164, PhoneValidationError, tryNormalizePhoneToE164 } from '@/lib/server/phone';
import { alignTemplateBodyVariables } from '@/lib/server/whatsappHelpers';
import { LeadStatus } from '@prisma/client';

export const dynamic = 'force-dynamic';

function cleanOutreachMessage(text: string) {
  let cleaned = (text || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/```[\w-]*\n?/g, '')
    .replace(/<\/?email>/gi, '')
    .replace(/\*\*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\*\*:?/gi, '')
    .replace(/^\s*[-*]\s+\*\*[^*\n]+:\*\*\s*/gm, '')
    .replace(/^\s*[-*]\s*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\s*/gim, '')
    .replace(/^\s*`+\s*/gm, '')
    .replace(/\s*`+\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const firstGreeting = cleaned.search(/\b(hi|hello|good day|hey|greetings)\b/i);
  if (firstGreeting > 0) cleaned = cleaned.slice(firstGreeting).trim();
  return cleaned;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id } = await params;

  try {
    const body = await req.json().catch(() => ({}));
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        business: true,
        campaign: {
          include: {
            workspace: {
              select: { id: true, countryCode: true, isActive: true },
            },
          },
        },
      },
    });

    if (!lead || (auth.ctx.role !== 'ADMIN' && lead.campaign.userId !== auth.ctx.id)) {
      return NextResponse.json({ error: 'Lead not found or access denied' }, { status: 404 });
    }

    const business = lead.business;
    const outreachMessage = cleanOutreachMessage(body.customMessage || lead.suggestedMessage);
    const displayBusinessName = (business.name || 'there').trim();
    let whatsappQueued = false;
    let whatsappQueueId: string | null = null;
    let whatsappQueueError: string | null = null;

    // 1. Optional: Queue into Meta WhatsApp Cloud API spaced dispatch engine
    if (body.queueWhatsApp === true) {
      const workspace = lead.campaign.workspace;
      if (!workspace || !workspace.isActive) {
        whatsappQueueError = 'Campaign is not linked to an active client workspace.';
      } else if (!business.phone) {
        whatsappQueueError = 'Lead does not have a phone number.';
      } else {
        try {
          const recipientPhoneE164 = normalizePhoneToE164(
            business.phone,
            workspace.countryCode || 'ZW'
          );

          const suppressed = await prisma.suppressionEntry.findFirst({
            where: {
              phoneE164: recipientPhoneE164,
              OR: [{ workspaceId: null }, { workspaceId: workspace.id }],
            },
            select: { reason: true },
          });

          if (suppressed) {
            whatsappQueueError = `Recipient is suppressed (${suppressed.reason}).`;
          } else {
            const requestedAccountId =
              typeof body.whatsappAccountId === 'string' ? body.whatsappAccountId.trim() : '';
            const account = requestedAccountId
              ? await prisma.whatsAppAccount.findFirst({
                  where: { id: requestedAccountId, workspaceId: workspace.id, status: 'CONNECTED' },
                  select: { id: true },
                })
              : await prisma.whatsAppAccount.findFirst({
                  where: { workspaceId: workspace.id, purpose: 'OUTREACH_B2B', status: 'CONNECTED' },
                  select: { id: true },
                });

            if (!account) {
              whatsappQueueError =
                'No CONNECTED WhatsApp OUTREACH_B2B account configured for this workspace.';
            } else {
              const requestedTemplateId =
                typeof body.templateId === 'string' ? body.templateId.trim() : '';
              const template = requestedTemplateId
                ? await prisma.messageTemplate.findFirst({
                    where: {
                      id: requestedTemplateId,
                      whatsappAccountId: account.id,
                      workspaceId: workspace.id,
                      status: 'APPROVED',
                    },
                    select: { id: true, name: true, bodyText: true },
                  })
                : await prisma.messageTemplate.findFirst({
                    where: {
                      whatsappAccountId: account.id,
                      workspaceId: workspace.id,
                      status: 'APPROVED',
                    },
                    orderBy: { lastSyncedAt: 'desc' },
                    select: { id: true, name: true, bodyText: true },
                  });

              if (!template) {
                whatsappQueueError =
                  'No APPROVED Meta message template synced for this WhatsApp account.';
              } else {
                const rawCandidates = Array.isArray(body.bodyVariables)
                  ? body.bodyVariables.slice(0, 10).map((v: unknown) => String(v ?? '').slice(0, 500))
                  : [displayBusinessName, outreachMessage.slice(0, 900)];
                const bodyVariables = alignTemplateBodyVariables(
                  template.bodyText,
                  rawCandidates,
                  displayBusinessName
                );
                const idempotencyKey = `lead_b2b:${workspace.id}:${lead.id}:${template.id}`;

                const queued = await prisma.outboundMessage.upsert({
                  where: { idempotencyKey },
                  update: {},
                  create: {
                    workspaceId: workspace.id,
                    whatsappAccountId: account.id,
                    campaignId: lead.campaignId,
                    leadId: lead.id,
                    templateId: template.id,
                    recipientPhoneE164,
                    channel: 'WHATSAPP_CLOUD_API',
                    messageKind: 'B2B_GROUP_INVITE',
                    bodyText: outreachMessage || template.bodyText,
                    templateParams: { bodyVariables },
                    status: 'QUEUED',
                    idempotencyKey,
                    scheduledAt: new Date(),
                  },
                  select: { id: true },
                });

                whatsappQueued = true;
                whatsappQueueId = queued.id;
              }
            }
          }
        } catch (err) {
          whatsappQueueError =
            err instanceof PhoneValidationError
              ? err.message
              : 'Failed to queue WhatsApp message.';
        }
      }
    }

    // 2. Manual outreach links (click-to-WhatsApp, mailto draft link, website contact page)
    let whatsappUrl = null;
    let mailtoUrl = null;
    let contactUrl = null;

    if (business.phone) {
      const normalized = tryNormalizePhoneToE164(
        business.phone,
        lead.campaign.workspace?.countryCode || lead.campaign.targetCountry || 'ZW'
      );
      const waDigits = normalized ? normalized.replace(/^\+/, '') : business.phone.replace(/\D/g, '');
      if (waDigits.length >= 7) {
        whatsappUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(outreachMessage)}`;
      }
    }

    if (business.email) {
      const subject = encodeURIComponent(`Quick idea for ${business.name}`);
      const mailBody = encodeURIComponent(outreachMessage);
      mailtoUrl = `mailto:${business.email}?subject=${subject}&body=${mailBody}`;
    }

    const contactPages = Array.isArray(business.contactPages)
      ? business.contactPages.filter(Boolean)
      : [];
    const socialProfiles = Array.isArray(business.socialProfiles)
      ? business.socialProfiles.filter(Boolean)
      : [];
    contactUrl = contactPages[0] || socialProfiles[0] || null;

    const hasDirectDispatch = Boolean(whatsappQueued || body.markContacted);
    const hasOpenedRoute = Boolean(whatsappUrl || mailtoUrl || contactUrl);
    const status = hasDirectDispatch
      ? LeadStatus.CONTACTED
      : hasOpenedRoute
        ? LeadStatus.CONTACT_ROUTE_OPENED
        : lead.status;
    const dispatchedAt = hasDirectDispatch ? new Date() : lead.dispatchedAt;

    await prisma.lead.update({
      where: { id },
      data: { status, dispatchedAt },
    });

    return NextResponse.json({
      emailSent: false,
      whatsappQueued,
      whatsappQueueId,
      whatsappQueueError,
      whatsappUrl,
      mailtoUrl,
      contactUrl,
      status,
      businessName: displayBusinessName,
    });
  } catch (error) {
    console.error('API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
