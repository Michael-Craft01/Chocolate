export interface WhatsAppAccountRow {
  id: string;
  purpose: "MAIN_RESERVATION" | "OUTREACH_B2B" | "VIP_BROADCAST" | string;
  connectionType: "CLOUD_API" | "COEXISTENCE" | string;
  status: "PENDING_SETUP" | "CONNECTED" | "RESTRICTED" | "DISCONNECTED" | string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  wabaId: string;
  phoneNumberId: string;
  qualityRating: string | null;
  dailySendCap: number;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  minGapMinutes: number;
  maxGapMinutes: number;
  autoSendEnabled: boolean;
  lastSentAt: string | null;
  lastWebhookAt: string | null;
  sentToday: number;
  queuedCount: number;
  recommendedGap: { avgGapMinutes: number; minGapMinutes: number; maxGapMinutes: number };
}

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  industry: string;
  timezone: string;
  countryCode: string;
  googleReviewUrl: string | null;
  defaultPerkTitle: string | null;
  defaultPerkTerms: string | null;
  isActive: boolean;
  monthlyB2bTarget: number;
  dailyLeadLimit: number;
  leadsPerCycle: number;
  autoDiscoveryEnabled: boolean;
  owner: { id: string; email: string | null; role: string };
  whatsappAccounts: WhatsAppAccountRow[];
  primaryQr?: {
    id: string;
    code: string;
    label: string;
    perkTitle: string;
    publicUrl: string;
  } | null;
  _count: {
    campaigns: number;
    qrCodes: number;
    subscribers: number;
    vouchers: number;
  };
}

export interface AuditLogRow {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminHealth {
  queue: {
    queuedCount: number;
    sendingCount: number;
    pendingApprovalCount?: number;
    sentLast24h: number;
    failedLast24h: number;
  };
  cycles?: {
    runningCount: number;
    stuckRunningCount: number;
    failedLast24h: number;
  };
  sequences?: {
    activeCount: number;
    failedCount: number;
  };
  restrictedAccounts: Array<{ id: string; displayPhoneNumber: string; workspace: { name: string } }>;
  expiringTokens?: Array<{
    id: string;
    workspaceId: string;
    displayPhoneNumber: string;
    tokenExpiresAt: string | null;
    workspace: { name: string };
  }>;
  staleCoexistence: Array<{ id: string; displayPhoneNumber: string; workspace: { name: string } }>;
  recentAuditLogs?: AuditLogRow[];
}

export interface MessageTemplateRow {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  bodyText: string;
  rejectionReason: string | null;
  lastSyncedAt: string | null;
}

export interface QrCodeRow {
  id: string;
  label: string;
  code: string;
  perkTitle: string;
  perkDescription: string | null;
  termsText: string | null;
  scanCount: number;
  isActive: boolean;
  expiresAt: string | null;
  publicUrl: string;
  _count: { subscribers: number; vouchers: number };
}

export interface CurrentUserInfo {
  id: string;
  email: string | null;
  role: string;
}
