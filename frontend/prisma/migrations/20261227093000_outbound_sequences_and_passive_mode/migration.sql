-- Add PASSIVE_FLAG_ONLY to ConversationReplyMode (safe incremental enum value;
-- column default is kept unchanged so PostgreSQL does not raise 55P04).
ALTER TYPE "ConversationReplyMode" ADD VALUE IF NOT EXISTS 'PASSIVE_FLAG_ONLY';

-- CreateEnum
CREATE TYPE "OutboundSequenceStatus" AS ENUM (
  'ACTIVE',
  'PAUSED',
  'REPLIED_HANDED_OFF',
  'COMPLETED',
  'STOPPED_MANUAL',
  'OPTED_OUT',
  'FAILED'
);

-- AlterTable SalesPipelineTemplate: add 3-touch outbound script & delay fields
ALTER TABLE "SalesPipelineTemplate"
  ADD COLUMN IF NOT EXISTS "touch2TemplateBody" TEXT,
  ADD COLUMN IF NOT EXISTS "touch3TemplateBody" TEXT,
  ADD COLUMN IF NOT EXISTS "touch2DelayDays" INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS "touch3DelayDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable OutboundMessage: link to OutboundSequence and touch number
ALTER TABLE "OutboundMessage"
  ADD COLUMN IF NOT EXISTS "sequenceId" TEXT,
  ADD COLUMN IF NOT EXISTS "sequenceTouchNumber" INTEGER;

-- CreateTable OutboundSequence
CREATE TABLE IF NOT EXISTS "OutboundSequence" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "whatsappAccountId" TEXT,
    "metaTemplateId" TEXT,
    "audienceTrack" "PipelineAudienceTrack" NOT NULL DEFAULT 'B2B_BUSINESS',
    "leadId" TEXT,
    "subscriberId" TEXT,
    "conversationId" TEXT,
    "contactPhoneE164" TEXT NOT NULL,
    "contactName" TEXT,
    "status" "OutboundSequenceStatus" NOT NULL DEFAULT 'ACTIVE',
    "maxTouches" INTEGER NOT NULL DEFAULT 3,
    "touchesSent" INTEGER NOT NULL DEFAULT 0,
    "nextTouchNumber" INTEGER NOT NULL DEFAULT 1,
    "nextTouchDueAt" TIMESTAMP(3),
    "lastTouchSentAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "stopReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboundSequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutboundMessage_sequenceId_sequenceTouchNumber_idx"
  ON "OutboundMessage"("sequenceId", "sequenceTouchNumber");

CREATE UNIQUE INDEX IF NOT EXISTS "OutboundSequence_workspaceId_campaignId_contactPhoneE164_key"
  ON "OutboundSequence"("workspaceId", "campaignId", "contactPhoneE164");

CREATE INDEX IF NOT EXISTS "OutboundSequence_workspaceId_status_nextTouchDueAt_idx"
  ON "OutboundSequence"("workspaceId", "status", "nextTouchDueAt");

CREATE INDEX IF NOT EXISTS "OutboundSequence_status_nextTouchDueAt_idx"
  ON "OutboundSequence"("status", "nextTouchDueAt");

CREATE INDEX IF NOT EXISTS "OutboundSequence_workspaceId_contactPhoneE164_status_idx"
  ON "OutboundSequence"("workspaceId", "contactPhoneE164", "status");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_sequenceId_fkey"
    FOREIGN KEY ("sequenceId") REFERENCES "OutboundSequence"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "ClientWorkspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_whatsappAccountId_fkey"
    FOREIGN KEY ("whatsappAccountId") REFERENCES "WhatsAppAccount"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_metaTemplateId_fkey"
    FOREIGN KEY ("metaTemplateId") REFERENCES "MessageTemplate"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_subscriberId_fkey"
    FOREIGN KEY ("subscriberId") REFERENCES "Subscriber"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OutboundSequence"
    ADD CONSTRAINT "OutboundSequence_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "SalesConversation"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
