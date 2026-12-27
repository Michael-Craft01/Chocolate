export type PipelineAudienceTrack = "B2B_BUSINESS" | "VIP_NFC_DINER";

export type PipelineStage =
  | "NEW_INBOUND"
  | "ENGAGED"
  | "QUALIFYING"
  | "PROPOSAL_SENT"
  | "BOOKING_INTENT"
  | "WON"
  | "LOST"
  | "HUMAN_HANDOFF"
  | "OPTED_OUT";

export type ConversationReplyMode = "DRAFT_ONLY" | "AUTO_SEND_UNFLAGGED" | "MANUAL_ONLY";

export type ConversationStatus =
  | "OPEN"
  | "NEEDS_ATTENTION"
  | "WAITING_CLIENT"
  | "RESOLVED"
  | "ARCHIVED";

export type FlagSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type FlagStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "DISMISSED";

export interface WorkspacePipelineSummary {
  id: string;
  name: string;
  slug: string;
  industry: string;
  isActive: boolean;
  timezone: string;
  countryCode: string;
  openConversationCount: number;
  openFlagCount: number;
  criticalFlagCount: number;
  pendingDraftCount: number;
  unreadCount: number;
}

export interface CareWindowState {
  isOpen: boolean;
  expiresAt: string | null;
  remainingMinutes: number;
}

export interface ConversationFlagRow {
  id: string;
  code: string;
  label: string;
  severity: FlagSeverity;
  status: FlagStatus;
  source: string;
  confidence: number | null;
  reason: string;
  evidenceQuote: string | null;
  pausedAutomation: boolean;
  resolutionNote: string | null;
  createdAt: string;
}

export interface DraftReplyRow {
  id: string;
  suggestedStage: PipelineStage | null;
  bodyText: string;
  status: "PENDING_APPROVAL" | "SENT" | "DISMISSED" | "FAILED" | "EXPIRED";
  generationSource: string;
  autoSent: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface ConversationListRow {
  id: string;
  workspaceId: string;
  audienceTrack: PipelineAudienceTrack;
  campaignId: string | null;
  contactPhoneE164: string;
  contactName: string | null;
  contactType: string;
  stage: PipelineStage;
  status: ConversationStatus;
  automationPaused: boolean;
  automationPausedReason: string | null;
  autoReplyCount: number;
  unreadCount: number;
  openFlagCount: number;
  highestFlagSeverity: FlagSeverity | null;
  lastMessagePreview: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  updatedAt: string;
  careWindow: CareWindowState;
  activeFlags: Array<{
    id: string;
    code: string;
    label: string;
    severity: FlagSeverity;
    status: FlagStatus;
  }>;
  pendingDraft: {
    id: string;
    suggestedStage: PipelineStage | null;
    bodyText: string;
    createdAt: string;
  } | null;
}

export interface ConversationDetailResponse {
  conversation: {
    id: string;
    workspaceId: string;
    audienceTrack: PipelineAudienceTrack;
    campaignId: string | null;
    contactPhoneE164: string;
    contactName: string | null;
    contactType: string;
    stage: PipelineStage;
    status: ConversationStatus;
    automationPaused: boolean;
    automationPausedReason: string | null;
    autoReplyCount: number;
    automatedMessageCount: number;
    unreadCount: number;
    openFlagCount: number;
    highestFlagSeverity: FlagSeverity | null;
    lastInboundAt: string | null;
    lastOutboundAt: string | null;
    notes: string | null;
    whatsappAccount: {
      id: string;
      displayPhoneNumber: string;
      verifiedName: string | null;
      status: string;
    } | null;
    subscriber: {
      id: string;
      firstName: string;
      fullName: string | null;
      consentStatus: string;
      tags: string[];
      reviewRating: number | null;
    } | null;
    lead: {
      id: string;
      status: string;
      industry: string;
      painPoint: string;
      business: {
        id: string;
        name: string;
        category: string | null;
        address: string | null;
        website: string | null;
        phone: string | null;
      };
    } | null;
    careWindow: CareWindowState;
  };
  flags: ConversationFlagRow[];
  draftReplies: DraftReplyRow[];
  timeline: Array<{
    id: string;
    direction: "INBOUND" | "OUTBOUND";
    bodyText: string;
    messageType: string;
    isOptOutKeyword: boolean;
    status: string;
    timestamp: string;
    error: string | null;
  }>;
}

export interface PipelineStageDefinition {
  stage: PipelineStage;
  label: string;
  goal: string;
  guidance: string;
}

export interface PipelineFlagRule {
  code: string;
  label: string;
  description: string;
  severity: FlagSeverity;
  keywords: string[];
  pauseAutomation: boolean;
  notifyAdmin: boolean;
  targetStage: PipelineStage | null;
  enabled: boolean;
}

export interface PipelineTemplateConfig {
  id: string | null;
  workspaceId: string;
  audienceTrack: PipelineAudienceTrack;
  name: string;
  isActive: boolean;
  ignoreUnknownSenders: boolean;
  endEmoji: string;
  replyMode: ConversationReplyMode;
  systemInstructions: string;
  templateBody: string;
  stageDefinitions: PipelineStageDefinition[];
  flagRules: PipelineFlagRule[];
  maxAutoRepliesPerThread: number;
  autoReplyCooldownSeconds: number;
  alertWebhookUrl: string | null;
  alertWhatsAppPhoneE164: string | null;
}

export interface MergeVariableDoc {
  key: string;
  description: string;
  tracks?: PipelineAudienceTrack[];
}

export interface SimulationResult {
  audienceTrack: PipelineAudienceTrack;
  optOutDetected: boolean;
  flags: Array<{
    code: string;
    label: string;
    severity: FlagSeverity;
    source: string;
    confidence: number;
    reason: string;
    evidenceQuote: string | null;
    pauseAutomation: boolean;
    notifyAdmin: boolean;
    targetStage: PipelineStage | null;
  }>;
  highestSeverity: FlagSeverity | null;
  shouldPauseAutomation: boolean;
  shouldNotifyAdmin: boolean;
  suggestedStage: PipelineStage;
  replyText: string;
  generationSource: string;
  summary: string | null;
  aiUsed: boolean;
  aiError: string | null;
  styleChecks: {
    hasAiDashes: boolean;
    midTextEmojiCount: number;
    endsWithSingleEmoji: boolean;
  } | null;
  autoSendDecision: {
    allowed: boolean;
    reasons: string[];
  };
}

export const TRACK_LABELS: Record<PipelineAudienceTrack, string> = {
  B2B_BUSINESS: "B2B Businesses",
  VIP_NFC_DINER: "NFC Card Diners",
};

export const TRACK_SHORT_LABELS: Record<PipelineAudienceTrack, string> = {
  B2B_BUSINESS: "B2B",
  VIP_NFC_DINER: "NFC Diner",
};

export const STAGE_LABELS: Record<PipelineStage, string> = {
  NEW_INBOUND: "New Inbound",
  ENGAGED: "Engaged",
  QUALIFYING: "Qualifying",
  PROPOSAL_SENT: "Proposal Sent",
  BOOKING_INTENT: "Booking Intent",
  WON: "Won / Booked",
  LOST: "Lost",
  HUMAN_HANDOFF: "Human Handoff",
  OPTED_OUT: "Opted Out",
};

export const SEVERITY_BADGE_CLASSES: Record<FlagSeverity, string> = {
  CRITICAL: "border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300",
  HIGH: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
  MEDIUM: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  LOW: "border-border bg-muted text-muted-foreground",
};

export const CONVERSATION_STATUS_LABELS: Record<ConversationStatus, string> = {
  OPEN: "Open",
  NEEDS_ATTENTION: "Needs Attention",
  WAITING_CLIENT: "Waiting Client",
  RESOLVED: "Resolved",
  ARCHIVED: "Archived",
};
