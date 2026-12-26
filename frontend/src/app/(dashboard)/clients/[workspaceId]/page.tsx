"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Loader2,
  Check,
  Users,
  Ticket,
  UtensilsCrossed,
  Compass,
  Plus,
  Upload,
} from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import { uploadVenueImage } from "@/lib/imageUpload";
import type { VenueMicrositeConfig } from "@/lib/server/microsite";
import {
  VenueMicrositeModal,
  type VenueMicrositeTab,
} from "@/components/admin/VenueMicrositeModal";
import { ConnectWhatsAppModal } from "@/components/admin/ConnectWhatsAppModal";
import { TestSendModal } from "@/components/admin/TestSendModal";
import type { QrCodeRow, WhatsAppAccountRow, WorkspaceRow } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type TabKey = "microsite" | "cards" | "vip" | "whatsapp" | "campaigns";

interface ClientCampaignRow {
  id: string;
  name: string;
  status: "ACTIVE" | "PAUSED" | "EXHAUSTED" | string;
  audienceSource: "DISCOVERY_ONLY" | "VIP_ONLY" | "BOTH" | string;
  locations: string[];
  industries: string[];
  _count?: { leads: number; outboundMessages?: number };
}

interface WorkspaceDetail extends WorkspaceRow {
  qrCodes: QrCodeRow[];
  micrositeSummary: {
    themePreset: string;
    logoUrl?: string | null;
    tagline: string | null;
    heroImageCount: number;
    menuSectionCount: number;
    menuItemCount: number;
    menuPhotoCount: number;
    eventCount: number;
    hasHours: boolean;
    hasAddress: boolean;
    hasPhone: boolean;
  };
  optedInSubscriberCount: number;
  redeemedVoucherCount: number;
  viewerRole: "ADMIN" | "CLIENT";
}

interface SubscriberRow {
  id: string;
  firstName: string | null;
  phoneE164: string;
  consentStatus: "OPTED_IN" | "OPTED_OUT";
  birthdayMonth: number | null;
  tags: string[];
  createdAt: string;
  qrCode: { id: string; label: string; code: string } | null;
  _count: { vouchers: number };
}

interface VoucherRow {
  id: string;
  code: string;
  perkTitle: string;
  status: "ISSUED" | "REDEEMED" | "EXPIRED" | "VOID";
  createdAt: string;
  redeemedAt: string | null;
  expiresAt: string | null;
  subscriber: { id: string; firstName: string | null; phoneE164: string } | null;
  qrCode: { id: string; label: string; code: string } | null;
}

const STATUS_PILL_CLASSES: Record<string, string> = {
  CONNECTED: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  PENDING_SETUP: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  RESTRICTED: "border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300",
  DISCONNECTED: "border-border bg-muted text-muted-foreground",
  ISSUED: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  REDEEMED: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  EXPIRED: "border-border bg-muted text-muted-foreground",
  VOID: "border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300",
  OPTED_IN: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  OPTED_OUT: "border-border bg-muted text-muted-foreground",
};

const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

function safeLogoSrc(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (MEDIA_PATH_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function ClientWorkspaceHubPage() {
  const params = useParams<{ workspaceId: string }>();
  const workspaceId = params?.workspaceId;

  const [tab, setTab] = useState<TabKey>("microsite");
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [vipLoading, setVipLoading] = useState(false);
  const [consentFilter, setConsentFilter] = useState<"ALL" | "OPTED_IN" | "OPTED_OUT">("ALL");
  const [subscriberQuery, setSubscriberQuery] = useState("");
  const [manualVoucherCode, setManualVoucherCode] = useState("");
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);

  const [clientCampaigns, setClientCampaigns] = useState<ClientCampaignRow[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);

  const [micrositeTab, setMicrositeTab] = useState<VenueMicrositeTab | null>(null);
  const [connectWaOpen, setConnectWaOpen] = useState(false);
  const [testSendAccount, setTestSendAccount] = useState<WhatsAppAccountRow | null>(null);
  const [savingLimits, setSavingLimits] = useState(false);
  const [savingAccountId, setSavingAccountId] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!workspaceId) return;
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const data = await sameOriginJson<WorkspaceDetail>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}`
        );
        setWorkspace(data);
      } catch (err) {
        if (!silent) {
          if (err instanceof ApiRequestError && err.status === 404) {
            setError("Workspace not found.");
          } else {
            setError(err instanceof Error ? err.message : "Failed to load workspace.");
          }
          setWorkspace(null);
        } else {
          setNotice(err instanceof Error ? err.message : "Failed to refresh workspace.");
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [workspaceId]
  );

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file || !workspace) return;
    setUploadingLogo(true);
    setNotice(null);
    try {
      const [uploaded, current] = await Promise.all([
        uploadVenueImage(workspace.id, file),
        sameOriginJson<{
          googleReviewUrl: string | null;
          microsite: VenueMicrositeConfig;
        }>(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`),
      ]);
      await sameOriginJson(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`, {
        method: "PATCH",
        body: JSON.stringify({
          googleReviewUrl: current.googleReviewUrl,
          microsite: {
            ...current.microsite,
            logoUrl: uploaded.url,
          },
        }),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              micrositeSummary: {
                ...prev.micrositeSummary,
                logoUrl: uploaded.url,
              },
            }
          : prev
      );
      setNotice(`Logo updated for "${workspace.name}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to upload logo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const noopClose = useCallback(() => {}, []);

  const loadVipData = useCallback(async () => {
    if (!workspaceId) return;
    setVipLoading(true);
    try {
      const qs = consentFilter !== "ALL" ? `?consentStatus=${consentFilter}&limit=100` : "?limit=100";
      const [subRes, vouRes] = await Promise.all([
        sameOriginJson<{ subscribers: SubscriberRow[] }>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/subscribers${qs}`
        ),
        sameOriginJson<{ vouchers: VoucherRow[] }>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/vouchers?limit=100`
        ),
      ]);
      setSubscribers(subRes.subscribers || []);
      setVouchers(vouRes.vouchers || []);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load VIP Club data.");
    } finally {
      setVipLoading(false);
    }
  }, [workspaceId, consentFilter]);

  const loadClientCampaigns = useCallback(async () => {
    if (!workspaceId) return;
    setCampaignsLoading(true);
    try {
      const rows = await sameOriginJson<ClientCampaignRow[]>(
        `/api/campaigns?workspaceId=${encodeURIComponent(workspaceId)}`
      );
      setClientCampaigns(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load campaigns.");
    } finally {
      setCampaignsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (tab === "vip" && workspace) loadVipData();
    else if (tab === "campaigns" && workspace) loadClientCampaigns();
  }, [tab, workspace, loadVipData, loadClientCampaigns]);

  const toggleCampaignStatus = async (campaign: ClientCampaignRow) => {
    const nextStatus = campaign.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    try {
      await sameOriginJson(`/api/campaigns/${encodeURIComponent(campaign.id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadClientCampaigns();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to update campaign status.");
    }
  };

  const redeemVoucher = async (code: string) => {
    if (!workspaceId || !code.trim()) return;
    const normalized = code.trim().toUpperCase();
    setRedeemingCode(normalized);
    setError(null);
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/vouchers/${encodeURIComponent(normalized)}/redeem`,
        { method: "POST" }
      );
      setNotice(`Redeemed ${normalized}.`);
      setManualVoucherCode("");
      await Promise.all([loadVipData(), loadWorkspace()]);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : `Failed to redeem ${normalized}.`);
    } finally {
      setRedeemingCode(null);
    }
  };

  const saveWorkspaceLimits = async () => {
    if (!workspace) return;
    setSavingLimits(true);
    try {
      await sameOriginJson(`/api/admin/workspaces/${encodeURIComponent(workspace.id)}/limits`, {
        method: "PATCH",
        body: JSON.stringify({
          isActive: workspace.isActive,
          monthlyB2bTarget: Number(workspace.monthlyB2bTarget),
          dailyLeadLimit: Number(workspace.dailyLeadLimit),
          leadsPerCycle: Number(workspace.leadsPerCycle),
          autoDiscoveryEnabled: workspace.autoDiscoveryEnabled,
        }),
      });
      setNotice(`Saved limits for "${workspace.name}".`);
      await loadWorkspace();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save limits.");
    } finally {
      setSavingLimits(false);
    }
  };

  const saveAccountPacing = async (acc: WhatsAppAccountRow) => {
    setSavingAccountId(acc.id);
    try {
      await sameOriginJson(
        `/api/admin/whatsapp-accounts/${encodeURIComponent(acc.id)}/pacing`,
        {
          method: "PATCH",
          body: JSON.stringify({
            dailySendCap: Number(acc.dailySendCap),
            sendWindowStartHour: Number(acc.sendWindowStartHour),
            sendWindowEndHour: Number(acc.sendWindowEndHour),
            minGapMinutes: Number(acc.minGapMinutes),
            maxGapMinutes: Number(acc.maxGapMinutes),
            autoSendEnabled: acc.autoSendEnabled,
          }),
        }
      );
      setNotice(`Saved pacing for ${acc.displayPhoneNumber}.`);
      await loadWorkspace();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to save pacing.");
    } finally {
      setSavingAccountId(null);
    }
  };

  const patchLocalAccount = (accountId: string, patch: Partial<WhatsAppAccountRow>) => {
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            whatsappAccounts: prev.whatsappAccounts.map((a) =>
              a.id === accountId ? { ...a, ...patch } : a
            ),
          }
        : prev
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-64 rounded-full" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" size="sm" className="w-fit rounded-full text-muted-foreground">
          <Link href="/clients">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Clients</span>
          </Link>
        </Button>
        <div className="surface-card py-14 text-center space-y-1">
          <p className="text-sm font-semibold text-foreground">Workspace unavailable</p>
          <p className="text-xs text-muted-foreground">{error || "Could not load workspace."}</p>
        </div>
      </div>
    );
  }

  const isAdmin = workspace.viewerRole === "ADMIN";
  const normalizedSubQuery = subscriberQuery.trim().toLowerCase();
  const filteredSubscribers = normalizedSubQuery
    ? subscribers.filter(
        (s) =>
          (s.firstName?.toLowerCase().includes(normalizedSubQuery) ?? false) ||
          s.phoneE164.includes(normalizedSubQuery) ||
          (s.qrCode?.label.toLowerCase().includes(normalizedSubQuery) ?? false)
      )
    : subscribers;

  const hasMenu = workspace.micrositeSummary.menuItemCount > 0;
  const hasWhatsApp = workspace.whatsappAccounts.some((a) => a.status === "CONNECTED");
  const hasCampaign = workspace._count.campaigns > 0;
  const setupDoneCount = [hasMenu, hasWhatsApp, hasCampaign].filter(Boolean).length;

  return (
    <div className="flex flex-col gap-6 font-sans">
      {/* Breadcrumb Header (Leadfree / EquipFlow pattern) */}
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Link href="/clients" className="hover:text-foreground inline-flex items-center gap-1 transition-colors">
            <ArrowLeft className="h-3 w-3" />
            <span>Clients</span>
          </Link>
          <span>/</span>
          <span className="font-mono">{workspace.slug}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <label
              className={`group relative flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-foreground/30 ${
                uploadingLogo ? "opacity-60 pointer-events-none" : ""
              }`}
              title="Upload client logo"
            >
              {safeLogoSrc(workspace.micrositeSummary.logoUrl) ? (
                <img
                  src={safeLogoSrc(workspace.micrositeSummary.logoUrl)!}
                  alt={`${workspace.name} logo`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-foreground text-background text-sm font-bold">
                  {workspace.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
                {uploadingLogo ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                aria-label="Upload client logo"
                disabled={uploadingLogo}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  handleLogoUpload(file);
                }}
              />
            </label>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-[26px] font-bold tracking-[-0.03em] text-foreground truncate">
                  {workspace.name}
                </h1>
                <Badge
                  variant="outline"
                  className={
                    workspace.isActive
                      ? "rounded-full border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10.5px]"
                      : "rounded-full text-muted-foreground text-[10.5px]"
                  }
                >
                  {workspace.isActive ? "Active" : "Paused"}
                </Badge>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs text-muted-foreground">
                  {workspace.industry} · {workspace.timezone}
                </p>
                <label className="cursor-pointer text-[11px] font-medium text-foreground/75 hover:text-foreground underline underline-offset-2">
                  <span>{uploadingLogo ? "Uploading..." : workspace.micrositeSummary.logoUrl ? "Change logo" : "Upload logo"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingLogo}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      handleLogoUpload(file);
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
            >
              <Link href={`/pipeline?workspaceId=${encodeURIComponent(workspace.id)}`}>
                Pipeline
              </Link>
            </Button>
            {workspace.primaryQr && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
              >
                <a href={workspace.primaryQr.publicUrl} target="_blank" rel="noreferrer">
                  <span>Live Site</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => {
                loadWorkspace();
                if (tab === "vip") loadVipData();
              }}
              aria-label="Refresh workspace"
              className="h-9 w-9 rounded-full bg-card shadow-none"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {notice && (
        <div className="surface-card px-4 py-2.5 text-xs text-foreground flex items-center justify-between gap-3 border-emerald-500/30">
          <span>{notice}</span>
          <Button type="button" variant="link" size="xs" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Auto-hiding Setup Strip */}
      {setupDoneCount < 3 && (
        <div className="surface-card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Badge variant="secondary" className="rounded-full tabular-nums text-[10.5px]">
              {setupDoneCount}/3 ready
            </Badge>
            <span className="text-xs font-medium text-foreground">Complete venue setup</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setTab("microsite")}
              className={`rounded-full px-3 shadow-none ${
                hasMenu
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }`}
            >
              {hasMenu && <Check className="h-3 w-3" />}
              <span>Menu</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setTab("whatsapp")}
              className={`rounded-full px-3 shadow-none ${
                hasWhatsApp
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }`}
            >
              {hasWhatsApp && <Check className="h-3 w-3" />}
              <span>WhatsApp</span>
            </Button>
            <Button
              asChild
              variant="outline"
              size="xs"
              className={`rounded-full px-3 shadow-none ${
                hasCampaign
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }`}
            >
              <Link href={`/campaigns/new?workspaceId=${workspace.id}`}>
                {hasCampaign && <Check className="h-3 w-3" />}
                <span>Campaign</span>
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* 4-Card KPI Row (Obsidian Hero + 3 Crisp White Cards) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-obsidian p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-white/70">Opted-In VIPs</span>
            <Users className="h-4 w-4 text-amber-400" />
          </div>
          <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-white">
            {workspace.optedInSubscriberCount}
          </p>
        </div>
        <div className="surface-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Redeemed</span>
            <Ticket className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
            {workspace.redeemedVoucherCount}
            <span className="text-sm font-normal text-muted-foreground ml-1">
              /{workspace._count.vouchers}
            </span>
          </p>
        </div>
        <div className="surface-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Menu Items</span>
            <UtensilsCrossed className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
            {workspace.micrositeSummary.menuItemCount}
          </p>
        </div>
        <div className="surface-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Campaigns</span>
            <Compass className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
            {workspace._count.campaigns}
          </p>
        </div>
      </section>

      {/* EquipFlow-style Pill Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="gap-5">
        <TabsList className="w-fit max-w-full overflow-x-auto no-scrollbar h-10 rounded-full bg-card border border-border/70 p-1">
          <TabsTrigger value="microsite" className="rounded-full px-4 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
            Microsite &amp; Menu
          </TabsTrigger>
          <TabsTrigger value="cards" className="rounded-full px-4 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
            QR / NFC ({workspace.qrCodes.length})
          </TabsTrigger>
          <TabsTrigger value="vip" className="rounded-full px-4 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
            VIP Club ({workspace.optedInSubscriberCount})
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="rounded-full px-4 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
            Campaigns ({workspace._count.campaigns})
          </TabsTrigger>
          <TabsTrigger value="whatsapp" className="rounded-full px-4 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
            WhatsApp ({workspace.whatsappAccounts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="microsite">
          <VenueMicrositeModal
            workspace={workspace}
            initialTab="profile"
            inline
            onClose={noopClose}
            onSaved={async (name) => {
              setNotice(`Updated microsite for "${name}".`);
              await loadWorkspace(true);
            }}
          />
        </TabsContent>

        <TabsContent value="cards">
          <VenueMicrositeModal
            workspace={workspace}
            initialTab="vip_qr"
            inline
            onClose={noopClose}
            onSaved={async (name) => {
              setNotice(`Updated QR & VIP pass for "${name}".`);
              await loadWorkspace(true);
            }}
          />
        </TabsContent>

        <TabsContent value="vip" className="flex flex-col gap-5">
          <div className="surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-foreground">Redeem Voucher</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                redeemVoucher(manualVoucherCode);
              }}
              className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[320px]"
            >
              <Input
                type="text"
                value={manualVoucherCode}
                onChange={(e) => setManualVoucherCode(e.target.value)}
                placeholder="VIP-8K3P"
                className="h-9 flex-1 rounded-full px-4 text-xs font-mono uppercase bg-background/60 shadow-none"
              />
              <Button
                type="submit"
                size="sm"
                disabled={!manualVoucherCode.trim() || redeemingCode !== null}
                className="h-9 rounded-full px-5 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
              >
                {redeemingCode ? "Redeeming..." : "Redeem"}
              </Button>
            </form>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60">
              <h2 className="text-sm font-semibold text-foreground">Subscribers</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="search"
                  value={subscriberQuery}
                  onChange={(e) => setSubscriberQuery(e.target.value)}
                  placeholder="Filter name or phone..."
                  className="h-8 w-48 rounded-full px-3.5 text-xs bg-background/60 shadow-none"
                />
                <Select
                  value={consentFilter}
                  onValueChange={(v) => setConsentFilter(v as "ALL" | "OPTED_IN" | "OPTED_OUT")}
                >
                  <SelectTrigger className="h-8 w-36 rounded-full text-xs bg-background/60 shadow-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    <SelectItem value="OPTED_IN">Opted In</SelectItem>
                    <SelectItem value="OPTED_OUT">Opted Out</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="px-2 py-1">
              {vipLoading ? (
                <div className="py-12 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : filteredSubscribers.length === 0 ? (
                <p className="text-xs text-muted-foreground py-10 text-center">No subscribers yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Name</TableHead>
                      <TableHead>WhatsApp</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Birthday</TableHead>
                      <TableHead className="text-right">Joined</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSubscribers.map((sub) => (
                      <TableRow key={sub.id}>
                        <TableCell className="font-medium text-foreground">
                          {sub.firstName || "Guest"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {sub.phoneE164}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={`rounded-full text-[10px] ${STATUS_PILL_CLASSES[sub.consentStatus] || ""}`}
                          >
                            {sub.consentStatus === "OPTED_IN" ? "Opted In" : "Opted Out"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {sub.birthdayMonth ? MONTHS[sub.birthdayMonth] || sub.birthdayMonth : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                          {new Date(sub.createdAt).toLocaleDateString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="p-5 border-b border-border/60">
              <h2 className="text-sm font-semibold text-foreground">Vouchers</h2>
            </div>
            <div className="px-2 py-1">
              {vipLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : vouchers.length === 0 ? (
                <p className="text-xs text-muted-foreground py-10 text-center">No vouchers issued.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Code</TableHead>
                      <TableHead>Perk</TableHead>
                      <TableHead>Guest</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {vouchers.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="font-mono font-semibold">{v.code}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{v.perkTitle}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {v.subscriber?.firstName || "Guest"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={`rounded-full text-[10px] ${STATUS_PILL_CLASSES[v.status] || ""}`}
                          >
                            {v.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {v.status === "ISSUED" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={redeemingCode === v.code}
                              onClick={() => redeemVoucher(v.code)}
                              className="rounded-full px-3 shadow-none"
                            >
                              {redeemingCode === v.code ? "..." : "Redeem"}
                            </Button>
                          ) : v.redeemedAt ? (
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {new Date(v.redeemedAt).toLocaleDateString()}
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="campaigns">
          <div className="surface-card p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-[15px] font-semibold">Campaigns</h2>
              <Button
                asChild
                size="sm"
                className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
              >
                <Link href={`/campaigns/new?workspaceId=${workspace.id}`}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Launch Campaign</span>
                </Link>
              </Button>
            </div>
            {campaignsLoading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : clientCampaigns.length === 0 ? (
              <div className="surface-subtle py-10 text-center text-xs text-muted-foreground">
                No campaigns yet.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {clientCampaigns.map((c) => (
                  <div
                    key={c.id}
                    className="surface-subtle p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {c.name}
                        </span>
                        <Badge variant="secondary" className="rounded-full text-[10px]">
                          {c.status}
                        </Badge>
                        <Badge variant="outline" className="rounded-full text-[10px] text-muted-foreground">
                          {c.audienceSource === "VIP_ONLY"
                            ? "VIP Club"
                            : c.audienceSource === "BOTH"
                            ? "B2B + VIP"
                            : "B2B Discovery"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {c._count?.leads ?? 0} leads · {c._count?.outboundMessages ?? 0} outbound
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleCampaignStatus(c)}
                        className="rounded-full px-3.5 bg-card shadow-none text-xs"
                      >
                        {c.status === "ACTIVE" ? "Pause" : "Resume"}
                      </Button>
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="rounded-full px-3.5 bg-card shadow-none text-xs"
                      >
                        <Link href={`/campaigns/${c.id}/edit`}>Edit</Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="whatsapp" className="flex flex-col gap-5">
          <div className="surface-card p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-[15px] font-semibold">WhatsApp Numbers</h2>
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setConnectWaOpen(true)}
                  className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Connect Number</span>
                </Button>
              )}
            </div>

            {workspace.whatsappAccounts.length === 0 ? (
              <div className="surface-subtle py-10 text-center text-xs text-muted-foreground">
                No WhatsApp numbers connected.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {workspace.whatsappAccounts.map((acc) => {
                  const pct =
                    acc.dailySendCap > 0
                      ? Math.min(100, Math.round((acc.sentToday / acc.dailySendCap) * 100))
                      : 0;
                  return (
                    <div key={acc.id} className="surface-subtle p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              {acc.displayPhoneNumber}
                            </span>
                            <Badge
                              variant="outline"
                              className={`rounded-full text-[10px] ${
                                STATUS_PILL_CLASSES[acc.status] || STATUS_PILL_CLASSES.DISCONNECTED
                              }`}
                            >
                              {acc.status}
                            </Badge>
                            <Badge variant="secondary" className="rounded-full text-[10px]">
                              {acc.purpose}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-3 max-w-xs">
                            <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#EA580C] transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                              {acc.sentToday}/{acc.dailySendCap} · {acc.queuedCount}q
                            </span>
                          </div>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setTestSendAccount(acc)}
                              className="rounded-full px-3.5 bg-card shadow-none text-xs"
                            >
                              Test Send
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              disabled={savingAccountId === acc.id}
                              onClick={() => saveAccountPacing(acc)}
                              className="h-8 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
                            >
                              {savingAccountId === acc.id ? "Saving..." : "Save"}
                            </Button>
                          </div>
                        )}
                      </div>

                      {isAdmin && (
                        <>
                          <Separator />
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
                            <div className="flex flex-col gap-1">
                              <Label className="text-[11px] text-muted-foreground">Daily Cap</Label>
                              <Input
                                type="number"
                                min={1}
                                max={1000}
                                value={acc.dailySendCap}
                                onChange={(e) =>
                                  patchLocalAccount(acc.id, { dailySendCap: Number(e.target.value) })
                                }
                                className="h-8 rounded-lg bg-card text-xs tabular-nums shadow-none"
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label className="text-[11px] text-muted-foreground">Start Hr</Label>
                              <Input
                                type="number"
                                min={0}
                                max={23}
                                value={acc.sendWindowStartHour}
                                onChange={(e) =>
                                  patchLocalAccount(acc.id, {
                                    sendWindowStartHour: Number(e.target.value),
                                  })
                                }
                                className="h-8 rounded-lg bg-card text-xs tabular-nums shadow-none"
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label className="text-[11px] text-muted-foreground">End Hr</Label>
                              <Input
                                type="number"
                                min={1}
                                max={24}
                                value={acc.sendWindowEndHour}
                                onChange={(e) =>
                                  patchLocalAccount(acc.id, {
                                    sendWindowEndHour: Number(e.target.value),
                                  })
                                }
                                className="h-8 rounded-lg bg-card text-xs tabular-nums shadow-none"
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label className="text-[11px] text-muted-foreground">Min Gap</Label>
                              <Input
                                type="number"
                                min={1}
                                max={240}
                                value={acc.minGapMinutes}
                                onChange={(e) =>
                                  patchLocalAccount(acc.id, { minGapMinutes: Number(e.target.value) })
                                }
                                className="h-8 rounded-lg bg-card text-xs tabular-nums shadow-none"
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label className="text-[11px] text-muted-foreground">Max Gap</Label>
                              <Input
                                type="number"
                                min={1}
                                max={240}
                                value={acc.maxGapMinutes}
                                onChange={(e) =>
                                  patchLocalAccount(acc.id, { maxGapMinutes: Number(e.target.value) })
                                }
                                className="h-8 rounded-lg bg-card text-xs tabular-nums shadow-none"
                              />
                            </div>
                            <div className="flex items-center gap-2 h-8">
                              <Switch
                                id={`auto-${acc.id}`}
                                checked={acc.autoSendEnabled}
                                onCheckedChange={(checked) =>
                                  patchLocalAccount(acc.id, { autoSendEnabled: checked })
                                }
                              />
                              <Label htmlFor={`auto-${acc.id}`} className="text-xs cursor-pointer">
                                Auto
                              </Label>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="surface-card p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">Workspace Limits</h3>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingLimits}
                  onClick={saveWorkspaceLimits}
                  className="h-8 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
                >
                  {savingLimits ? "Saving..." : "Save"}
                </Button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 items-end">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Monthly Target</Label>
                  <Input
                    type="number"
                    min={0}
                    max={10000}
                    value={workspace.monthlyB2bTarget}
                    onChange={(e) =>
                      setWorkspace((prev) =>
                        prev ? { ...prev, monthlyB2bTarget: Number(e.target.value) } : prev
                      )
                    }
                    className="h-9 rounded-xl text-xs tabular-nums bg-background/60 shadow-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Daily Limit</Label>
                  <Input
                    type="number"
                    min={0}
                    max={500}
                    value={workspace.dailyLeadLimit}
                    onChange={(e) =>
                      setWorkspace((prev) =>
                        prev ? { ...prev, dailyLeadLimit: Number(e.target.value) } : prev
                      )
                    }
                    className="h-9 rounded-xl text-xs tabular-nums bg-background/60 shadow-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Leads / Cycle</Label>
                  <Input
                    type="number"
                    min={1}
                    max={200}
                    value={workspace.leadsPerCycle}
                    onChange={(e) =>
                      setWorkspace((prev) =>
                        prev ? { ...prev, leadsPerCycle: Number(e.target.value) } : prev
                      )
                    }
                    className="h-9 rounded-xl text-xs tabular-nums bg-background/60 shadow-none"
                  />
                </div>
                <div className="flex items-center gap-2 h-9">
                  <Switch
                    id="ws-active"
                    checked={workspace.isActive}
                    onCheckedChange={(checked) =>
                      setWorkspace((prev) => (prev ? { ...prev, isActive: checked } : prev))
                    }
                  />
                  <Label htmlFor="ws-active" className="text-xs cursor-pointer">
                    Active
                  </Label>
                </div>
                <div className="flex items-center gap-2 h-9">
                  <Switch
                    id="ws-autodiscovery"
                    checked={workspace.autoDiscoveryEnabled}
                    onCheckedChange={(checked) =>
                      setWorkspace((prev) =>
                        prev ? { ...prev, autoDiscoveryEnabled: checked } : prev
                      )
                    }
                  />
                  <Label htmlFor="ws-autodiscovery" className="text-xs cursor-pointer">
                    Auto-discover
                  </Label>
                </div>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <VenueMicrositeModal
        workspace={micrositeTab ? workspace : null}
        initialTab={micrositeTab ?? "profile"}
        onClose={() => setMicrositeTab(null)}
        onSaved={async (name) => {
          setMicrositeTab(null);
          setNotice(`Updated microsite for "${name}".`);
          await loadWorkspace();
        }}
      />

      {isAdmin && (
        <>
          <ConnectWhatsAppModal
            workspace={connectWaOpen ? workspace : null}
            onClose={() => setConnectWaOpen(false)}
            onConnected={async (displayPhone) => {
              setConnectWaOpen(false);
              setNotice(`Connected ${displayPhone}.`);
              await loadWorkspace();
            }}
          />

          <TestSendModal
            workspaceId={testSendAccount ? workspace.id : null}
            account={testSendAccount}
            onClose={() => setTestSendAccount(null)}
            onSent={loadWorkspace}
          />
        </>
      )}
    </div>
  );
}
