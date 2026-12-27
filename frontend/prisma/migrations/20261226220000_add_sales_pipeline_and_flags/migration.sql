-- CreateEnum
CREATE TYPE "PipelineAudienceTrack" AS ENUM ('B2B_BUSINESS', 'VIP_NFC_DINER');

-- CreateEnum
CREATE TYPE "PipelineStage" AS ENUM ('NEW_INBOUND', 'ENGAGED', 'QUALIFYING', 'PROPOSAL_SENT', 'BOOKING_INTENT', 'WON', 'LOST', 'HUMAN_HANDOFF', 'OPTED_OUT');

-- CreateEnum
CREATE TYPE "ConversationReplyMode" AS ENUM ('DRAFT_ONLY', 'AUTO_SEND_UNFLAGGED', 'MANUAL_ONLY');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'NEEDS_ATTENTION', 'WAITING_CLIENT', 'RESOLVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "FlagSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "FlagStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DraftReplyStatus" AS ENUM ('PENDING_APPROVAL', 'SENT', 'DISMISSED', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "OutboundMessage" ADD COLUMN "conversationId" TEXT;

-- AlterTable
ALTER TABLE "InboundMessage" ADD COLUMN "conversationId" TEXT;

-- CreateTable
CREATE TABLE "SalesPipelineTemplate" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "audienceTrack" "PipelineAudienceTrack" NOT NULL DEFAULT 'B2B_BUSINESS',
    "name" TEXT NOT NULL DEFAULT 'Default Sales Pipeline',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "ignoreUnknownSenders" BOOLEAN NOT NULL DEFAULT true,
    "endEmoji" TEXT NOT NULL DEFAULT '🔥',
    "replyMode" "ConversationReplyMode" NOT NULL DEFAULT 'DRAFT_ONLY',
    "systemInstructions" TEXT NOT NULL,
    "templateBody" TEXT NOT NULL,
    "stageDefinitions" JSONB NOT NULL,
    "flagRules" JSONB NOT NULL,
    "maxAutoRepliesPerThread" INTEGER NOT NULL DEFAULT 3,
    "autoReplyCooldownSeconds" INTEGER NOT NULL DEFAULT 15,
    "alertWebhookUrl" TEXT,
    "alertWhatsAppPhoneE164" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesPipelineTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesConversation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "audienceTrack" "PipelineAudienceTrack" NOT NULL DEFAULT 'B2B_BUSINESS',
    "campaignId" TEXT,
    "whatsappAccountId" TEXT,
    "subscriberId" TEXT,
    "leadId" TEXT,
    "contactPhoneE164" TEXT NOT NULL,
    "contactName" TEXT,
    "contactType" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "stage" "PipelineStage" NOT NULL DEFAULT 'NEW_INBOUND',
    "status" "ConversationStatus" NOT NULL DEFAULT 'OPEN',
    "automationPaused" BOOLEAN NOT NULL DEFAULT false,
    "automationPausedReason" TEXT,
    "autoReplyCount" INTEGER NOT NULL DEFAULT 0,
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "openFlagCount" INTEGER NOT NULL DEFAULT 0,
    "highestFlagSeverity" "FlagSeverity",
    "lastMessagePreview" TEXT,
    "lastInboundAt" TIMESTAMP(3),
    "lastOutboundAt" TIMESTAMP(3),
    "lastAutoReplyAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationFlag" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "inboundMessageId" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "severity" "FlagSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "FlagStatus" NOT NULL DEFAULT 'OPEN',
    "source" TEXT NOT NULL DEFAULT 'HYBRID',
    "confidence" DOUBLE PRECISION,
    "reason" TEXT NOT NULL,
    "evidenceQuote" TEXT,
    "pausedAutomation" BOOLEAN NOT NULL DEFAULT false,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationDraftReply" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "inboundMessageId" TEXT,
    "templateId" TEXT,
    "suggestedStage" "PipelineStage",
    "bodyText" TEXT NOT NULL,
    "status" "DraftReplyStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "generationSource" TEXT NOT NULL DEFAULT 'TEMPLATE_AI',
    "autoSent" BOOLEAN NOT NULL DEFAULT false,
    "sentOutboundMessageId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationDraftReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboundMessage_conversationId_createdAt_idx" ON "OutboundMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "InboundMessage_conversationId_receivedAt_idx" ON "InboundMessage"("conversationId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalesPipelineTemplate_workspaceId_audienceTrack_key" ON "SalesPipelineTemplate"("workspaceId", "audienceTrack");

-- CreateIndex
CREATE INDEX "SalesPipelineTemplate_workspaceId_isActive_idx" ON "SalesPipelineTemplate"("workspaceId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "SalesConversation_workspaceId_contactPhoneE164_key" ON "SalesConversation"("workspaceId", "contactPhoneE164");

-- CreateIndex
CREATE INDEX "SalesConversation_workspaceId_audienceTrack_updatedAt_idx" ON "SalesConversation"("workspaceId", "audienceTrack", "updatedAt");

-- CreateIndex
CREATE INDEX "SalesConversation_workspaceId_status_updatedAt_idx" ON "SalesConversation"("workspaceId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "SalesConversation_workspaceId_stage_updatedAt_idx" ON "SalesConversation"("workspaceId", "stage", "updatedAt");

-- CreateIndex
CREATE INDEX "SalesConversation_workspaceId_openFlagCount_updatedAt_idx" ON "SalesConversation"("workspaceId", "openFlagCount", "updatedAt");

-- CreateIndex
CREATE INDEX "ConversationFlag_workspaceId_status_severity_createdAt_idx" ON "ConversationFlag"("workspaceId", "status", "severity", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationFlag_conversationId_status_idx" ON "ConversationFlag"("conversationId", "status");

-- CreateIndex
CREATE INDEX "ConversationDraftReply_conversationId_status_createdAt_idx" ON "ConversationDraftReply"("conversationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationDraftReply_workspaceId_status_createdAt_idx" ON "ConversationDraftReply"("workspaceId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SalesConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboundMessage" ADD CONSTRAINT "InboundMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SalesConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPipelineTemplate" ADD CONSTRAINT "SalesPipelineTemplate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ClientWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesConversation" ADD CONSTRAINT "SalesConversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ClientWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesConversation" ADD CONSTRAINT "SalesConversation_whatsappAccountId_fkey" FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesConversation" ADD CONSTRAINT "SalesConversation_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "Subscriber"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesConversation" ADD CONSTRAINT "SalesConversation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationFlag" ADD CONSTRAINT "ConversationFlag_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ClientWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationFlag" ADD CONSTRAINT "ConversationFlag_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SalesConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationFlag" ADD CONSTRAINT "ConversationFlag_inboundMessageId_fkey" FOREIGN KEY ("inboundMessageId") REFERENCES "InboundMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationDraftReply" ADD CONSTRAINT "ConversationDraftReply_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ClientWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationDraftReply" ADD CONSTRAINT "ConversationDraftReply_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SalesConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationDraftReply" ADD CONSTRAINT "ConversationDraftReply_inboundMessageId_fkey" FOREIGN KEY ("inboundMessageId") REFERENCES "InboundMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationDraftReply" ADD CONSTRAINT "ConversationDraftReply_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "SalesPipelineTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
