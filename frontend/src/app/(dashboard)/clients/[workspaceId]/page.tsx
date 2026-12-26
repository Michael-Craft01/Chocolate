"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, RefreshCw, Loader2 } from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import {
  VenueMicrositeModal,
  type VenueMicrositeTab,
} from "@/components/admin/VenueMicrositeModal";
import { ConnectWhatsAppModal } from "@/components/admin/ConnectWhatsAppModal";
import { TestSendModal } from "@/components/admin/TestSendModal";
import type { QrCodeRow, WhatsAppAccountRow, WorkspaceRow } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  CONNECTED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  PENDING_SETUP: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  RESTRICTED: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  DISCONNECTED: "border-border bg-muted text-muted-foreground",
  ISSUED: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  REDEEMED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  EXPIRED: "border-border bg-muted text-muted-foreground",
  VOID: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  OPTED_IN: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  OPTED_OUT: "border-border bg-muted text-muted-foreground",
};

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function ClientWorkspaceHubPage() {
  const params = useParams<{ workspaceId: string }>();
  const workspaceId = params?.workspaceId;

  const [tab, setTab] = useState<TabKey>("microsite");
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // VIP & Vouchers state
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [vipLoading, setVipLoading] = useState(false);
  const [consentFilter, setConsentFilter] = useState<"ALL" | "OPTED_IN" | "OPTED_OUT">("ALL");
  const [subscriberQuery, setSubscriberQuery] = useState("");
  const [manualVoucherCode, setManualVoucherCode] = useState("");
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);

  // Campaigns state
  const [clientCampaigns, setClientCampaigns] = useState<ClientCampaignRow[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);

  // Modal state
  const [micrositeTab, setMicrositeTab] = useState<VenueMicrositeTab | null>(null);
  const [connectWaOpen, setConnectWaOpen] = useState(false);
  const [testSendAccount, setTestSendAccount] = useState<WhatsAppAccountRow | null>(null);
  const [savingLimits, setSavingLimits] = useState(false);
  const [savingAccountId, setSavingAccountId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await sameOriginJson<WorkspaceDetail>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}`
      );
      setWorkspace(data);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setError("Workspace not found.");
      } else {
        setError(err instanceof Error ? err.message : "Failed to load workspace.");
      }
      setWorkspace(null);
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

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
    if (tab === "vip" && workspace) {
      loadVipData();
    } else if (tab === "campaigns" && workspace) {
      loadClientCampaigns();
    }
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
      <div className="py-24 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" size="sm" className="w-fit text-muted-foreground">
          <Link href="/clients">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Clients</span>
          </Link>
        </Button>
        <Card className="app-glass border shadow-none py-10">
          <CardContent className="text-center space-y-1">
            <p className="text-sm font-semibold text-foreground">Workspace unavailable</p>
            <p className="text-xs text-muted-foreground">{error || "Could not load workspace."}</p>
          </CardContent>
        </Card>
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

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-col gap-3 border-b border-border/60 pb-5">
        <Button asChild variant="ghost" size="xs" className="w-fit px-2 text-muted-foreground">
          <Link href="/clients">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Clients</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
              {workspace.name}
            </h1>
            <Badge
              variant="outline"
              className={
                workspace.isActive
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground"
              }
            >
              {workspace.isActive ? "Active" : "Paused"}
            </Badge>
            <span className="text-xs text-muted-foreground font-mono">
              {workspace.slug}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/pipeline?workspaceId=${encodeURIComponent(workspace.id)}`}>
                Pipeline
              </Link>
            </Button>
            {workspace.primaryQr && (
              <Button asChild variant="outline" size="sm">
                <a href={workspace.primaryQr.publicUrl} target="_blank" rel="noreferrer">
                  <span>Live Site</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                loadWorkspace();
                if (tab === "vip") loadVipData();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>
      </header>

      {notice && (
        <div className="rounded-md border border-border app-glass px-4 py-2.5 text-xs text-foreground flex items-center justify-between gap-3">
          <span>{notice}</span>
          <Button type="button" variant="link" size="xs" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Auto-hiding Setup Readiness */}
      {!(hasMenu && hasWhatsApp && hasCampaign) && (
        <Card className="app-glass border shadow-none py-4 gap-3">
          <CardContent className="px-5 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTab("microsite")}
              className={
                hasMenu
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }
            >
              {hasMenu ? "Done: Menu" : "1. Add Menu"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTab("whatsapp")}
              className={
                hasWhatsApp
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }
            >
              {hasWhatsApp ? "Done: WhatsApp" : "2. Connect WhatsApp"}
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              className={
                hasCampaign
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : ""
              }
            >
              <Link href={`/campaigns/new?workspaceId=${workspace.id}`}>
                {hasCampaign ? "Done: Campaign" : "3. Launch Campaign"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">VIPs</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {workspace.optedInSubscriberCount}
            </p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Redeemed</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {workspace.redeemedVoucherCount}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                / {workspace._count.vouchers}
              </span>
            </p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Menu Items</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {workspace.micrositeSummary.menuItemCount}
            </p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Campaigns</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {workspace._count.campaigns}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="gap-5">
        <TabsList variant="line" className="w-full justify-start overflow-x-auto no-scrollbar border-b border-border/60 rounded-none pb-2 h-auto gap-5">
          <TabsTrigger value="microsite" className="flex-none px-0 py-1 text-xs font-medium">
            Microsite &amp; Menu
          </TabsTrigger>
          <TabsTrigger value="cards" className="flex-none px-0 py-1 text-xs font-medium">
            QR / NFC ({workspace.qrCodes.length})
          </TabsTrigger>
          <TabsTrigger value="vip" className="flex-none px-0 py-1 text-xs font-medium">
            VIP Club ({workspace.optedInSubscriberCount})
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="flex-none px-0 py-1 text-xs font-medium">
            Campaigns ({workspace._count.campaigns})
          </TabsTrigger>
          <TabsTrigger value="whatsapp" className="flex-none px-0 py-1 text-xs font-medium">
            WhatsApp ({workspace.whatsappAccounts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="microsite">
          <VenueMicrositeModal
            workspace={workspace}
            initialTab="profile"
            inline
            onClose={() => undefined}
            onSaved={async (name) => {
              setNotice(`Updated microsite for "${name}".`);
              await loadWorkspace();
            }}
          />
        </TabsContent>

        <TabsContent value="cards">
          <VenueMicrositeModal
            workspace={workspace}
            initialTab="vip_qr"
            inline
            onClose={() => undefined}
            onSaved={async (name) => {
              setNotice(`Updated QR & VIP pass for "${name}".`);
              await loadWorkspace();
            }}
          />
        </TabsContent>

        <TabsContent value="vip" className="flex flex-col gap-5">
          <Card className="app-glass border shadow-none py-5 gap-3">
            <CardHeader className="px-5">
              <CardTitle className="text-sm font-semibold">Redeem Voucher</CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  redeemVoucher(manualVoucherCode);
                }}
                className="flex flex-wrap items-center gap-2 max-w-md"
              >
                <Input
                  type="text"
                  value={manualVoucherCode}
                  onChange={(e) => setManualVoucherCode(e.target.value)}
                  placeholder="VIP-8K3P"
                  className="h-9 flex-1 min-w-[180px] text-xs font-mono uppercase"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={!manualVoucherCode.trim() || redeemingCode !== null}
                  className="btn-brand font-semibold"
                >
                  {redeemingCode ? "Redeeming..." : "Redeem"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-sm font-semibold">Subscribers</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="search"
                  value={subscriberQuery}
                  onChange={(e) => setSubscriberQuery(e.target.value)}
                  placeholder="Filter name or phone..."
                  className="h-8 w-48 text-xs"
                />
                <Select
                  value={consentFilter}
                  onValueChange={(v) => setConsentFilter(v as "ALL" | "OPTED_IN" | "OPTED_OUT")}
                >
                  <SelectTrigger className="h-8 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    <SelectItem value="OPTED_IN">Opted In</SelectItem>
                    <SelectItem value="OPTED_OUT">Opted Out</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <Separator />
            <CardContent className="px-5">
              {vipLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : filteredSubscribers.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">No subscribers yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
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
                            className={`text-[10px] ${STATUS_PILL_CLASSES[sub.consentStatus] || ""}`}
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
            </CardContent>
          </Card>

          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5">
              <CardTitle className="text-sm font-semibold">Vouchers</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent className="px-5">
              {vipLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : vouchers.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">No vouchers issued.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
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
                        <TableCell className="font-mono font-medium">{v.code}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{v.perkTitle}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {v.subscriber?.firstName || "Guest"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${STATUS_PILL_CLASSES[v.status] || ""}`}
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
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="campaigns">
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-row items-center justify-between gap-4 space-y-0">
              <CardTitle className="text-base font-semibold">Campaigns</CardTitle>
              <Button asChild size="sm" className="btn-brand font-semibold">
                <Link href={`/campaigns/new?workspaceId=${workspace.id}`}>Launch Campaign</Link>
              </Button>
            </CardHeader>
            <Separator />
            <CardContent className="px-5">
              {campaignsLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : clientCampaigns.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">No campaigns yet.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {clientCampaigns.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-border/60 bg-background/50 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-foreground truncate">
                            {c.name}
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {c.status}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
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
                        >
                          {c.status === "ACTIVE" ? "Pause" : "Resume"}
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/campaigns/${c.id}/edit`}>Edit</Link>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="whatsapp" className="flex flex-col gap-5">
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-row items-center justify-between gap-4 space-y-0">
              <CardTitle className="text-base font-semibold">WhatsApp Numbers</CardTitle>
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setConnectWaOpen(true)}
                  className="btn-brand font-semibold"
                >
                  Connect Number
                </Button>
              )}
            </CardHeader>
            <Separator />
            <CardContent className="px-5">
              {workspace.whatsappAccounts.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  No WhatsApp numbers connected.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {workspace.whatsappAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="rounded-lg border border-border/60 bg-background/50 p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              {acc.displayPhoneNumber}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                STATUS_PILL_CLASSES[acc.status] || STATUS_PILL_CLASSES.DISCONNECTED
                              }`}
                            >
                              {acc.status}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              {acc.purpose}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {acc.sentToday} / {acc.dailySendCap} today · {acc.queuedCount} queued
                            {acc.qualityRating ? ` · ${acc.qualityRating}` : ""}
                          </p>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setTestSendAccount(acc)}
                            >
                              Test Send
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              disabled={savingAccountId === acc.id}
                              onClick={() => saveAccountPacing(acc)}
                              className="btn-brand font-semibold"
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
                                className="h-8 text-xs tabular-nums"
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
                                className="h-8 text-xs tabular-nums"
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
                                className="h-8 text-xs tabular-nums"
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
                                className="h-8 text-xs tabular-nums"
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
                                className="h-8 text-xs tabular-nums"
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
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {isAdmin && (
            <Card className="app-glass border shadow-none py-5 gap-4">
              <CardHeader className="px-5 flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-sm font-semibold">Workspace Limits</CardTitle>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingLimits}
                  onClick={saveWorkspaceLimits}
                  className="btn-brand font-semibold"
                >
                  {savingLimits ? "Saving..." : "Save"}
                </Button>
              </CardHeader>
              <Separator />
              <CardContent className="px-5 grid grid-cols-2 sm:grid-cols-5 gap-4 items-end">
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
                    className="h-9 text-xs tabular-nums"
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
                    className="h-9 text-xs tabular-nums"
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
                    className="h-9 text-xs tabular-nums"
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
              </CardContent>
            </Card>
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
