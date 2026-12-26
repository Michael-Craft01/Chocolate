"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, RefreshCw, Copy, Check, Loader2 } from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import {
  VenueMicrositeModal,
  type VenueMicrositeTab,
} from "@/components/admin/VenueMicrositeModal";
import { ConnectWhatsAppModal } from "@/components/admin/ConnectWhatsAppModal";
import { TestSendModal } from "@/components/admin/TestSendModal";
import type { QrCodeRow, WhatsAppAccountRow, WorkspaceRow } from "@/components/admin/types";

type TabKey = "microsite" | "cards" | "vip" | "whatsapp";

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

const THEME_LABELS: Record<string, string> = {
  crisp_orange: "Crisp White + Orange",
  warm_cream: "Warm Cream",
  noir_gold: "Noir Gold",
  emerald_bistro: "Emerald Bistro",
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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // VIP & Vouchers state
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [vipLoading, setVipLoading] = useState(false);
  const [consentFilter, setConsentFilter] = useState<"ALL" | "OPTED_IN" | "OPTED_OUT">("ALL");
  const [subscriberQuery, setSubscriberQuery] = useState("");
  const [manualVoucherCode, setManualVoucherCode] = useState("");
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);

  // Modal state
  const [micrositeTab, setMicrositeTab] = useState<VenueMicrositeTab | null>(null);
  const [connectWaOpen, setConnectWaOpen] = useState(false);
  const [testSendAccount, setTestSendAccount] = useState<WhatsAppAccountRow | null>(null);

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
        setError("Workspace not found or you do not have access to it.");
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

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (tab === "vip" && workspace) {
      loadVipData();
    }
  }, [tab, workspace, loadVipData]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setNotice("Could not copy to clipboard.");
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
      setNotice(`Voucher ${normalized} redeemed.`);
      setManualVoucherCode("");
      await Promise.all([loadVipData(), loadWorkspace()]);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : `Failed to redeem voucher ${normalized}.`);
    } finally {
      setRedeemingCode(null);
    }
  };

  if (loading) {
    return (
      <div className="py-24 text-center space-y-2">
        <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
        <p className="text-xs text-muted-foreground">Loading client workspace...</p>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="space-y-4">
        <Link
          href="/clients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Clients</span>
        </Link>
        <div className="rounded-lg border border-border bg-card p-8 text-center space-y-2">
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

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "microsite", label: "Microsite & Menu" },
    { key: "cards", label: `QR / NFC Cards (${workspace.qrCodes.length})` },
    { key: "vip", label: `VIP Club & Vouchers (${workspace.optedInSubscriberCount})` },
    { key: "whatsapp", label: `WhatsApp & Outreach (${workspace.whatsappAccounts.length})` },
  ];

  return (
    <div className="space-y-6 font-sans">
      <div className="space-y-3 border-b border-border pb-5">
        <Link
          href="/clients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Clients</span>
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
                {workspace.name}
              </h1>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  workspace.isActive
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-border bg-muted text-muted-foreground"
                }`}
              >
                {workspace.isActive ? "Active" : "Paused"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1 font-mono">
              {workspace.slug} · {workspace.industry} · {workspace.timezone} ({workspace.countryCode})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {workspace.primaryQr && (
              <a
                href={workspace.primaryQr.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Open Live Site</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                loadWorkspace();
                if (tab === "vip") loadVipData();
              }}
              className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-md border border-border bg-card px-4 py-2.5 text-xs text-foreground flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-medium text-muted-foreground hover:text-foreground underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">Opted-In VIPs</p>
          <p className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {workspace.optedInSubscriberCount}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">Vouchers Redeemed</p>
          <p className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {workspace.redeemedVoucherCount} / {workspace._count.vouchers}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">Menu Items (Photos)</p>
          <p className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {workspace.micrositeSummary.menuItemCount}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              ({workspace.micrositeSummary.menuPhotoCount})
            </span>
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground">Campaigns</p>
          <p className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {workspace._count.campaigns}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-border overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
              tab === t.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Microsite & Menu */}
      {tab === "microsite" && (
        <div className="rounded-lg border border-border bg-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">Venue Microsite &amp; Menu</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Customize the mobile-app slideshow, 2-column photo menu, theme, events, and links guests see after scanning.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMicrositeTab("profile")}
              className="btn-brand h-9 px-4 rounded-md text-xs font-semibold shrink-0 cursor-pointer"
            >
              Edit Website &amp; Photos
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="rounded-md border border-border bg-background p-3">
              <span className="text-muted-foreground block">Theme</span>
              <span className="font-semibold text-foreground mt-0.5 block">
                {THEME_LABELS[workspace.micrositeSummary.themePreset] ||
                  workspace.micrositeSummary.themePreset}
              </span>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <span className="text-muted-foreground block">Hero Slideshow</span>
              <span className="font-semibold text-foreground mt-0.5 block tabular-nums">
                {workspace.micrositeSummary.heroImageCount} photo(s)
              </span>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <span className="text-muted-foreground block">Menu Sections</span>
              <span className="font-semibold text-foreground mt-0.5 block tabular-nums">
                {workspace.micrositeSummary.menuSectionCount} section(s)
              </span>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <span className="text-muted-foreground block">Events &amp; Specials</span>
              <span className="font-semibold text-foreground mt-0.5 block tabular-nums">
                {workspace.micrositeSummary.eventCount} item(s)
              </span>
            </div>
          </div>

          {workspace.micrositeSummary.tagline && (
            <p className="text-xs text-muted-foreground border-t border-border pt-4">
              Tagline: <span className="text-foreground">{workspace.micrositeSummary.tagline}</span>
            </p>
          )}
        </div>
      )}

      {/* TAB 2: QR / NFC Cards */}
      {tab === "cards" && (
        <div className="rounded-lg border border-border bg-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">QR &amp; NFC Table Cards</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Print-ready QR codes and NFC destinations linked to this restaurant&apos;s microsite and VIP welcome perk.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMicrositeTab("vip_qr")}
              className="btn-brand h-9 px-4 rounded-md text-xs font-semibold shrink-0 cursor-pointer"
            >
              Open VIP &amp; QR
            </button>
          </div>

          {workspace.qrCodes.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center border border-dashed border-border rounded-md">
              No QR / NFC cards created yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Label</th>
                    <th className="py-2 pr-3 font-medium">Code</th>
                    <th className="py-2 pr-3 font-medium">Perk</th>
                    <th className="py-2 pr-3 font-medium text-right">Scans</th>
                    <th className="py-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {workspace.qrCodes.map((qr) => (
                    <tr key={qr.id}>
                      <td className="py-2.5 pr-3 font-medium text-foreground">{qr.label}</td>
                      <td className="py-2.5 pr-3 font-mono text-muted-foreground">{qr.code}</td>
                      <td className="py-2.5 pr-3 text-muted-foreground">{qr.perkTitle}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                        {qr.scanCount}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(qr.publicUrl, qr.id)}
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {copiedId === qr.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy URL</span>
                            </>
                          )}
                        </button>
                        <a
                          href={qr.publicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Open</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: VIP Club & Vouchers */}
      {tab === "vip" && (
        <div className="space-y-6">
          {/* Quick Voucher Redemption */}
          <div className="rounded-lg border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Quick Voucher Redemption</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                redeemVoucher(manualVoucherCode);
              }}
              className="flex flex-col sm:flex-row gap-2 max-w-md"
            >
              <input
                type="text"
                value={manualVoucherCode}
                onChange={(e) => setManualVoucherCode(e.target.value)}
                placeholder="Enter voucher code (e.g. VIP-8K3P)"
                className="h-9 flex-1 rounded-md border border-border bg-background px-3 text-xs font-mono uppercase text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
              <button
                type="submit"
                disabled={!manualVoucherCode.trim() || redeemingCode !== null}
                className="btn-brand h-9 px-4 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {redeemingCode ? "Redeeming..." : "Redeem"}
              </button>
            </form>
          </div>

          {/* Subscribers */}
          <div className="rounded-lg border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-foreground">VIP Club Subscribers</h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={subscriberQuery}
                  onChange={(e) => setSubscriberQuery(e.target.value)}
                  placeholder="Filter name or phone..."
                  className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                />
                <select
                  value={consentFilter}
                  onChange={(e) =>
                    setConsentFilter(e.target.value as "ALL" | "OPTED_IN" | "OPTED_OUT")
                  }
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="OPTED_IN">Opted In</option>
                  <option value="OPTED_OUT">Opted Out</option>
                </select>
              </div>
            </div>

            {vipLoading ? (
              <div className="py-10 text-center">
                <Loader2 className="h-5 w-5 animate-spin mx-auto text-muted-foreground" />
              </div>
            ) : filteredSubscribers.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No subscribers found.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Name</th>
                      <th className="py-2 pr-3 font-medium">WhatsApp</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium">Birthday</th>
                      <th className="py-2 pr-3 font-medium">Source</th>
                      <th className="py-2 font-medium text-right">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {filteredSubscribers.map((sub) => (
                      <tr key={sub.id}>
                        <td className="py-2.5 pr-3 font-medium text-foreground">
                          {sub.firstName || "Guest"}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-muted-foreground">
                          {sub.phoneE164}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              STATUS_PILL_CLASSES[sub.consentStatus] || ""
                            }`}
                          >
                            {sub.consentStatus === "OPTED_IN" ? "Opted In" : "Opted Out"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          {sub.birthdayMonth ? MONTHS[sub.birthdayMonth] || sub.birthdayMonth : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          {sub.qrCode?.label || "—"}
                        </td>
                        <td className="py-2.5 text-right text-muted-foreground tabular-nums">
                          {new Date(sub.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Vouchers Table */}
          <div className="rounded-lg border border-border bg-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-foreground">Issued Vouchers</h2>
            {vipLoading ? (
              <div className="py-8 text-center">
                <Loader2 className="h-5 w-5 animate-spin mx-auto text-muted-foreground" />
              </div>
            ) : vouchers.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No vouchers issued yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Code</th>
                      <th className="py-2 pr-3 font-medium">Perk</th>
                      <th className="py-2 pr-3 font-medium">Guest</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {vouchers.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 pr-3 font-mono font-medium text-foreground">
                          {v.code}
                        </td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{v.perkTitle}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          {v.subscriber?.firstName || "Guest"}{" "}
                          <span className="font-mono text-[11px]">
                            {v.subscriber?.phoneE164 || ""}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              STATUS_PILL_CLASSES[v.status] || ""
                            }`}
                          >
                            {v.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          {v.status === "ISSUED" ? (
                            <button
                              type="button"
                              disabled={redeemingCode === v.code}
                              onClick={() => redeemVoucher(v.code)}
                              className="h-7 px-2.5 rounded-md border border-border bg-background hover:bg-muted text-[11px] font-medium text-foreground cursor-pointer disabled:opacity-50"
                            >
                              {redeemingCode === v.code ? "..." : "Redeem"}
                            </button>
                          ) : v.redeemedAt ? (
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {new Date(v.redeemedAt).toLocaleDateString()}
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: WhatsApp & Outreach */}
      {tab === "whatsapp" && (
        <div className="rounded-lg border border-border bg-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                WhatsApp Cloud API &amp; Coexistence Numbers
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Each number runs an independent spaced dispatch clock, business-hours window, and daily cap.
              </p>
            </div>
            {isAdmin && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConnectWaOpen(true)}
                  className="btn-brand h-9 px-3.5 rounded-md text-xs font-semibold cursor-pointer"
                >
                  Connect Number
                </button>
                <Link
                  href="/admin"
                  className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center"
                >
                  Pacing &amp; Limits
                </Link>
              </div>
            )}
          </div>

          {workspace.whatsappAccounts.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center border border-dashed border-border rounded-md">
              No WhatsApp numbers connected to this workspace yet.
            </p>
          ) : (
            <div className="space-y-3">
              {workspace.whatsappAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="rounded-md border border-border bg-background p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {acc.displayPhoneNumber}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          STATUS_PILL_CLASSES[acc.status] || STATUS_PILL_CLASSES.DISCONNECTED
                        }`}
                      >
                        {acc.status}
                      </span>
                      <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {acc.purpose}
                      </span>
                      <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {acc.connectionType}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Sent today: {acc.sentToday} / {acc.dailySendCap} · Queued: {acc.queuedCount} ·
                      Window: {String(acc.sendWindowStartHour).padStart(2, "0")}:00–
                      {String(acc.sendWindowEndHour).padStart(2, "0")}:00 · Gap:{" "}
                      {acc.minGapMinutes}–{acc.maxGapMinutes} min
                      {acc.qualityRating ? ` · Quality: ${acc.qualityRating}` : ""}
                    </p>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setTestSendAccount(acc)}
                      className="h-8 px-3 rounded-md border border-border bg-card hover:bg-muted text-xs font-medium text-foreground cursor-pointer shrink-0"
                    >
                      Test Send
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Existing Modals */}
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
              setNotice(`Connected WhatsApp number ${displayPhone}.`);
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
