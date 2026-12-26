"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Copy, Check } from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import { ConnectWhatsAppModal } from "@/components/admin/ConnectWhatsAppModal";
import { TestSendModal } from "@/components/admin/TestSendModal";
import { QrCodeGraphic, downloadQrPng, downloadQrSvg } from "@/components/admin/QrCodeGraphic";
import {
  VenueMicrositeModal,
  type VenueMicrositeTab,
} from "@/components/admin/VenueMicrositeModal";
import type {
  AdminHealth,
  CurrentUserInfo,
  WhatsAppAccountRow,
  WorkspaceRow,
} from "@/components/admin/types";

type AuthState = "loading" | "authorized" | "unauthenticated" | "forbidden" | "error";

const STATUS_PILL_CLASSES: Record<string, string> = {
  CONNECTED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  PENDING_SETUP: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  RESTRICTED: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
  DISCONNECTED: "border-border bg-muted text-muted-foreground",
};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export default function AdminPanelPage() {
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runningTick, setRunningTick] = useState(false);
  const [savingWorkspaceId, setSavingWorkspaceId] = useState<string | null>(null);
  const [savingAccountId, setSavingAccountId] = useState<string | null>(null);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal state
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [connectWorkspace, setConnectWorkspace] = useState<WorkspaceRow | null>(null);
  const [testSendTarget, setTestSendTarget] = useState<{
    workspaceId: string;
    account: WhatsAppAccountRow;
  } | null>(null);
  const [micrositeTarget, setMicrositeTarget] = useState<{
    workspace: WorkspaceRow;
    initialTab: VenueMicrositeTab;
  } | null>(null);
  const [downloadingQr, setDownloadingQr] = useState<{
    id: string;
    format: "png" | "svg";
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await sameOriginJson<CurrentUserInfo>("/api/me");
      setCurrentUser(me);

      if (me.role !== "ADMIN") {
        setAuthState("forbidden");
        setWorkspaces([]);
        setHealth(null);
        return;
      }

      const [wsData, healthData] = await Promise.all([
        sameOriginJson<WorkspaceRow[]>("/api/admin/workspaces"),
        sameOriginJson<AdminHealth>("/api/admin/health"),
      ]);
      setWorkspaces(wsData);
      setHealth(healthData);
      setAuthState("authorized");
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          setAuthState("unauthenticated");
          setError("Your session has expired. Please sign in to continue.");
        } else if (err.status === 403) {
          setAuthState("forbidden");
          setError("This account does not have administrator privileges.");
        } else {
          setAuthState("error");
          setError(err.message);
        }
      } else {
        setAuthState("error");
        setError(err instanceof Error ? err.message : "Failed to load admin data.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateWorkspaceLimits = async (ws: WorkspaceRow) => {
    setSavingWorkspaceId(ws.id);
    setNotice(null);
    setError(null);
    try {
      await sameOriginJson(`/api/admin/workspaces/${encodeURIComponent(ws.id)}/limits`, {
        method: "PATCH",
        body: JSON.stringify({
          isActive: ws.isActive,
          monthlyB2bTarget: Number(ws.monthlyB2bTarget),
          dailyLeadLimit: Number(ws.dailyLeadLimit),
          leadsPerCycle: Number(ws.leadsPerCycle),
          autoDiscoveryEnabled: ws.autoDiscoveryEnabled,
        }),
      });
      setNotice(`Saved limits for ${ws.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update workspace limits.");
    } finally {
      setSavingWorkspaceId(null);
    }
  };

  const updateAccountPacing = async (acc: WhatsAppAccountRow) => {
    setSavingAccountId(acc.id);
    setNotice(null);
    setError(null);
    try {
      await sameOriginJson(`/api/admin/whatsapp-accounts/${encodeURIComponent(acc.id)}/pacing`, {
        method: "PATCH",
        body: JSON.stringify({
          dailySendCap: Number(acc.dailySendCap),
          sendWindowStartHour: Number(acc.sendWindowStartHour),
          sendWindowEndHour: Number(acc.sendWindowEndHour),
          minGapMinutes: Number(acc.minGapMinutes),
          maxGapMinutes: Number(acc.maxGapMinutes),
          autoSendEnabled: acc.autoSendEnabled,
          status: acc.status,
        }),
      });
      setNotice(`Saved pacing controls for ${acc.displayPhoneNumber}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update pacing controls.");
    } finally {
      setSavingAccountId(null);
    }
  };

  const triggerManualTick = async () => {
    setRunningTick(true);
    setNotice(null);
    setError(null);
    try {
      const summary = await sameOriginJson<{
        accountsChecked: number;
        sentCount: number;
        retriedCount: number;
        failedCount: number;
      }>("/api/admin/dispatch/run-once", { method: "POST" });
      setNotice(
        `Dispatch tick finished — checked: ${summary.accountsChecked}, sent: ${summary.sentCount}, retried: ${summary.retriedCount}, failed: ${summary.failedCount}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run dispatch tick.");
    } finally {
      setRunningTick(false);
    }
  };

  const patchWorkspaceState = (id: string, patch: Partial<WorkspaceRow>) => {
    setWorkspaces((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const patchAccountState = (
    workspaceId: string,
    accountId: string,
    patch: Partial<WhatsAppAccountRow>
  ) => {
    setWorkspaces((prev) =>
      prev.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              whatsappAccounts: w.whatsappAccounts.map((a) =>
                a.id === accountId ? { ...a, ...patch } : a
              ),
            }
          : w
      )
    );
  };

  const promoteSql = currentUser?.id
    ? `UPDATE "User" SET role = 'ADMIN' WHERE id = '${currentUser.id.replace(/'/g, "''")}';`
    : `UPDATE "User" SET role = 'ADMIN' WHERE email = 'YOUR_EMAIL';`;

  const copyPromoteSql = async () => {
    try {
      await navigator.clipboard.writeText(promoteSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredWorkspaces = normalizedQuery
    ? workspaces.filter((ws) => {
        if (ws.name.toLowerCase().includes(normalizedQuery)) return true;
        if (ws.slug.toLowerCase().includes(normalizedQuery)) return true;
        if (ws.owner.email?.toLowerCase().includes(normalizedQuery)) return true;
        return ws.whatsappAccounts.some((acc) =>
          acc.displayPhoneNumber.toLowerCase().includes(normalizedQuery)
        );
      })
    : workspaces;

  return (
    <div className="space-y-8 font-sans">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Operations</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Dispatch queue health, WhatsApp pacing &amp; global client limits.
          </p>
        </div>

        {authState === "authorized" && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className={`h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING}`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateWorkspaceOpen(true)}
              className={`h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors cursor-pointer ${FOCUS_RING}`}
            >
              New Workspace
            </button>
            <button
              type="button"
              onClick={triggerManualTick}
              disabled={runningTick}
              className={`btn-brand h-9 px-3.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 ${FOCUS_RING}`}
            >
              {runningTick ? "Running Tick..." : "Run Dispatch Tick"}
            </button>
          </div>
        )}
      </header>

      {authState === "loading" && (
        <p className="text-sm text-muted-foreground">Verifying administrator access...</p>
      )}

      {authState === "unauthenticated" && (
        <section className="rounded-lg border border-border bg-card p-6 space-y-3 max-w-xl">
          <h2 className="text-base font-semibold">Sign in required</h2>
          <p className="text-sm text-muted-foreground">
            {error || "Please sign in with your administrator account to manage workspaces."}
          </p>
          <div className="pt-1">
            <Link
              href="/login?next=/admin"
              className="btn-brand inline-flex h-9 px-4 rounded-md text-xs font-semibold items-center"
            >
              Sign in
            </Link>
          </div>
        </section>
      )}

      {authState === "forbidden" && (
        <section className="rounded-lg border border-border bg-card p-6 space-y-4 max-w-2xl">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Administrator role required</h2>
            <p className="text-sm text-muted-foreground">
              You are signed in as{" "}
              <span className="font-medium text-foreground">
                {currentUser?.email || currentUser?.id || "unknown user"}
              </span>{" "}
              with role <span className="font-mono text-foreground">{currentUser?.role || "CLIENT"}</span>.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Promote this account once in Supabase SQL Editor, then click Check Again:
          </p>
          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
            <code className="text-xs font-mono break-all">{promoteSql}</code>
            <button
              type="button"
              onClick={copyPromoteSql}
              className="h-7 px-2 rounded border border-border bg-background hover:bg-accent text-xs flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedSql ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedSql ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="btn-brand h-9 px-4 rounded-md text-xs font-semibold cursor-pointer"
          >
            Check Again
          </button>
        </section>
      )}

      {authState === "error" && (
        <section className="rounded-lg border border-red-500/40 bg-red-500/10 p-5 space-y-3">
          <p className="text-sm font-medium text-red-500">{error || "Failed to load admin controls."}</p>
          <p className="text-xs text-muted-foreground">
            If you have not applied the HyprLead v2 SQL migration to Supabase yet, run it in Supabase SQL Editor first.
          </p>
          <button
            type="button"
            onClick={loadData}
            className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {authState === "authorized" && (
        <>
          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-500">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-md border border-border bg-secondary px-4 py-3 text-xs">
              {notice}
            </div>
          )}

          {health && (
            <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="rounded-lg border border-border bg-card p-5 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Queued</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">{health.queue.queuedCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-5 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Sending Now</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">{health.queue.sendingCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-5 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Sent (24h)</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">{health.queue.sentLast24h}</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-5 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Failed (24h)</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">{health.queue.failedLast24h}</p>
              </div>
            </section>
          )}

          {health &&
            (health.restrictedAccounts.length > 0 || health.staleCoexistence.length > 0) && (
              <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-1">
                {health.restrictedAccounts.length > 0 && (
                  <p>
                    Restricted accounts needing review:{" "}
                    {health.restrictedAccounts
                      .map((a) => `${a.workspace.name} (${a.displayPhoneNumber})`)
                      .join(", ")}
                  </p>
                )}
                {health.staleCoexistence.length > 0 && (
                  <p>
                    Coexistence numbers needing mobile app check-in:{" "}
                    {health.staleCoexistence
                      .map((a) => `${a.workspace.name} (${a.displayPhoneNumber})`)
                      .join(", ")}
                  </p>
                )}
              </section>
            )}

          {workspaces.length === 0 ? (
            <section className="rounded-lg border border-border bg-card p-10 text-center space-y-3">
              <h2 className="text-base font-semibold">No client workspaces yet</h2>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Create your first workspace to connect a WhatsApp Cloud API number, sync Meta templates, and configure NFC/QR VIP cards.
              </p>
              <button
                type="button"
                onClick={() => setCreateWorkspaceOpen(true)}
                className="btn-brand inline-flex h-9 px-4 rounded-md text-xs font-semibold items-center cursor-pointer"
              >
                Create First Workspace
              </button>
            </section>
          ) : (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by workspace, slug, owner email, or phone..."
                  aria-label="Filter workspaces"
                  className={`h-9 w-full sm:max-w-sm rounded-md border border-input bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground ${FOCUS_RING}`}
                />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {filteredWorkspaces.length} of {workspaces.length} workspace(s)
                </span>
              </div>

              {filteredWorkspaces.length === 0 ? (
                <div className="rounded-lg border border-border bg-card p-8 text-center text-xs text-muted-foreground">
                  No workspaces match &ldquo;{searchQuery.trim()}&rdquo;.
                </div>
              ) : (
                filteredWorkspaces.map((ws) => (
                <div
                  key={ws.id}
                  className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5 transition-colors hover:border-border/80"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold tracking-tight">
                        {ws.name}{" "}
                        <span className="text-xs font-normal font-mono text-muted-foreground">
                          ({ws.slug})
                        </span>
                      </h2>
                      <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                        Owner: {ws.owner.email || ws.owner.id} · TZ: {ws.timezone} · Campaigns:{" "}
                        {ws._count.campaigns} · Cards: {ws._count.qrCodes} · Subscribers:{" "}
                        {ws._count.subscribers} · Vouchers: {ws._count.vouchers}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/clients/${ws.id}`}
                        className={`h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium inline-flex items-center ${FOCUS_RING}`}
                      >
                        Open Client Hub
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          setMicrositeTarget({ workspace: ws, initialTab: "profile" })
                        }
                        className={`h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer ${FOCUS_RING}`}
                      >
                        Venue Microsite
                      </button>
                      <button
                        type="button"
                        onClick={() => setConnectWorkspace(ws)}
                        className={`h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer ${FOCUS_RING}`}
                      >
                        Connect Number
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWorkspaceLimits(ws)}
                        disabled={savingWorkspaceId === ws.id}
                        className={`btn-brand h-8 px-3 rounded-md text-xs font-semibold disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
                      >
                        {savingWorkspaceId === ws.id ? "Saving..." : "Save Limits"}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-[1fr_260px] gap-5 items-start">
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="text-muted-foreground block">Monthly B2B Target</span>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={ws.monthlyB2bTarget}
                          onChange={(e) =>
                            patchWorkspaceState(ws.id, { monthlyB2bTarget: Number(e.target.value) })
                          }
                          className="w-full h-9 rounded-md border border-input bg-background px-2.5"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-muted-foreground block">Daily Lead Limit</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={ws.dailyLeadLimit}
                          onChange={(e) =>
                            patchWorkspaceState(ws.id, { dailyLeadLimit: Number(e.target.value) })
                          }
                          className="w-full h-9 rounded-md border border-input bg-background px-2.5"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-muted-foreground block">Leads / Cycle</span>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={ws.leadsPerCycle}
                          onChange={(e) =>
                            patchWorkspaceState(ws.id, { leadsPerCycle: Number(e.target.value) })
                          }
                          className="w-full h-9 rounded-md border border-input bg-background px-2.5"
                        />
                      </label>
                      <label className="flex items-center gap-2 pt-5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ws.isActive}
                          onChange={(e) => patchWorkspaceState(ws.id, { isActive: e.target.checked })}
                        />
                        <span>Workspace Active</span>
                      </label>
                      <label className="flex items-center gap-2 pt-5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ws.autoDiscoveryEnabled}
                          onChange={(e) =>
                            patchWorkspaceState(ws.id, { autoDiscoveryEnabled: e.target.checked })
                          }
                        />
                        <span>Auto Discovery</span>
                      </label>
                    </div>

                    <aside className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                      <p className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground mb-2.5">
                        NFC / QR Print Card
                      </p>
                      {ws.primaryQr ? (
                        <div className="flex flex-col items-center text-center gap-2.5">
                          <div className="p-1.5 rounded-md border border-neutral-200 bg-white">
                            <QrCodeGraphic
                              value={ws.primaryQr.publicUrl}
                              size={136}
                              alt={`QR code for ${ws.name}`}
                            />
                          </div>
                          <div className="min-w-0 w-full">
                            <p className="font-semibold text-foreground truncate">{ws.name}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {ws.primaryQr.perkTitle}
                            </p>
                          </div>
                          <div className="w-full grid grid-cols-2 gap-1.5">
                            <a
                              href={`/c/${encodeURIComponent(ws.primaryQr.code)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`col-span-2 h-7 rounded border border-border bg-background hover:bg-accent inline-flex items-center justify-center text-[11px] font-medium ${FOCUS_RING}`}
                            >
                              Test Live
                            </a>
                            <button
                              type="button"
                              disabled={downloadingQr?.id === ws.primaryQr.id}
                              onClick={async () => {
                                const qr = ws.primaryQr;
                                if (!qr) return;
                                setDownloadingQr({ id: qr.id, format: "png" });
                                setError(null);
                                try {
                                  await downloadQrPng(qr.publicUrl, `${ws.slug}-${qr.code}`);
                                } catch {
                                  setError("Could not download QR PNG.");
                                } finally {
                                  setDownloadingQr(null);
                                }
                              }}
                              className={`h-7 rounded border border-border bg-background hover:bg-accent text-[11px] font-medium disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
                            >
                              {downloadingQr?.id === ws.primaryQr.id &&
                              downloadingQr.format === "png"
                                ? "PNG..."
                                : "PNG"}
                            </button>
                            <button
                              type="button"
                              disabled={downloadingQr?.id === ws.primaryQr.id}
                              onClick={async () => {
                                const qr = ws.primaryQr;
                                if (!qr) return;
                                setDownloadingQr({ id: qr.id, format: "svg" });
                                setError(null);
                                try {
                                  await downloadQrSvg(qr.publicUrl, `${ws.slug}-${qr.code}`);
                                } catch {
                                  setError("Could not download QR SVG.");
                                } finally {
                                  setDownloadingQr(null);
                                }
                              }}
                              className={`h-7 rounded border border-border bg-background hover:bg-accent text-[11px] font-medium disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
                            >
                              {downloadingQr?.id === ws.primaryQr.id &&
                              downloadingQr.format === "svg"
                                ? "SVG..."
                                : "SVG"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMicrositeTarget({ workspace: ws, initialTab: "vip_qr" })
                              }
                              className={`btn-brand col-span-2 h-7 rounded text-[11px] font-semibold cursor-pointer ${FOCUS_RING}`}
                            >
                              Preview &amp; QR
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-md border border-dashed border-border bg-background/60 p-4 flex flex-col items-center text-center gap-2.5">
                          <p className="text-muted-foreground">Preparing uniform QR...</p>
                          <button
                            type="button"
                            onClick={() =>
                              setMicrositeTarget({ workspace: ws, initialTab: "vip_qr" })
                            }
                            className={`btn-brand h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${FOCUS_RING}`}
                          >
                            Open VIP &amp; QR
                          </button>
                        </div>
                      )}
                    </aside>
                  </div>

                  <div className="border-t border-border pt-4 space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      WhatsApp Numbers &amp; Pacing
                    </h3>
                    {ws.whatsappAccounts.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No WhatsApp number connected yet. Click Connect Number to add a Meta Cloud API test or client number.
                      </p>
                    ) : (
                      ws.whatsappAccounts.map((acc) => {
                        const capPercent = Math.min(
                          100,
                          Math.round((acc.sentToday / Math.max(1, acc.dailySendCap)) * 100)
                        );
                        const pillClass =
                          STATUS_PILL_CLASSES[acc.status] || STATUS_PILL_CLASSES.DISCONNECTED;
                        return (
                        <div
                          key={acc.id}
                          className="rounded-lg border border-border bg-muted/30 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 flex flex-wrap items-center gap-2">
                              <span className="font-semibold font-mono">
                                {acc.displayPhoneNumber}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-wide ${pillClass}`}
                              >
                                {acc.status}
                              </span>
                              <span className="text-muted-foreground tabular-nums">
                                {acc.purpose} · {acc.connectionType} · Today: {acc.sentToday}/
                                {acc.dailySendCap} · Queued: {acc.queuedCount}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setTestSendTarget({ workspaceId: ws.id, account: acc })}
                                className={`h-7 px-2.5 rounded border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer ${FOCUS_RING}`}
                              >
                                Templates &amp; Test Send
                              </button>
                              <button
                                type="button"
                                onClick={() => updateAccountPacing(acc)}
                                disabled={savingAccountId === acc.id}
                                className={`h-7 px-2.5 rounded border border-border bg-background hover:bg-accent text-xs font-medium disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
                              >
                                {savingAccountId === acc.id ? "Saving..." : "Save Pacing"}
                              </button>
                            </div>
                          </div>

                          <div
                            className="h-[2px] w-full overflow-hidden rounded-full bg-border/70"
                            title={`Daily cap usage: ${acc.sentToday}/${acc.dailySendCap} (${capPercent}%)`}
                          >
                            <div
                              className="h-full bg-gradient-to-r from-orange-400 to-orange-600 transition-all duration-300"
                              style={{ width: `${capPercent}%` }}
                            />
                          </div>

                          <div className="grid grid-cols-2 md:grid-cols-7 gap-2 text-xs">
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">Daily Cap</span>
                              <input
                                type="number"
                                min={1}
                                max={250}
                                value={acc.dailySendCap}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    dailySendCap: Number(e.target.value),
                                  })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">Start Hr</span>
                              <input
                                type="number"
                                min={0}
                                max={23}
                                value={acc.sendWindowStartHour}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    sendWindowStartHour: Number(e.target.value),
                                  })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">End Hr</span>
                              <input
                                type="number"
                                min={1}
                                max={24}
                                value={acc.sendWindowEndHour}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    sendWindowEndHour: Number(e.target.value),
                                  })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">Min Gap (m)</span>
                              <input
                                type="number"
                                min={1}
                                max={180}
                                value={acc.minGapMinutes}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    minGapMinutes: Number(e.target.value),
                                  })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">Max Gap (m)</span>
                              <input
                                type="number"
                                min={1}
                                max={240}
                                value={acc.maxGapMinutes}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    maxGapMinutes: Number(e.target.value),
                                  })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-muted-foreground block">Status</span>
                              <select
                                value={acc.status}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, { status: e.target.value })
                                }
                                className="w-full h-8 rounded border border-input bg-background px-2"
                              >
                                <option value="PENDING_SETUP">PENDING_SETUP</option>
                                <option value="CONNECTED">CONNECTED</option>
                                <option value="RESTRICTED">RESTRICTED</option>
                                <option value="DISCONNECTED">DISCONNECTED</option>
                              </select>
                            </label>
                            <label className="flex items-center gap-1.5 pt-5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={acc.autoSendEnabled}
                                onChange={(e) =>
                                  patchAccountState(ws.id, acc.id, {
                                    autoSendEnabled: e.target.checked,
                                  })
                                }
                              />
                              <span>Auto Send</span>
                            </label>
                          </div>

                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            Recommended gap for {acc.dailySendCap} msgs in{" "}
                            {acc.sendWindowStartHour}:00–{acc.sendWindowEndHour}:00:{" "}
                            {acc.recommendedGap.minGapMinutes}–{acc.recommendedGap.maxGapMinutes} min
                            (avg {acc.recommendedGap.avgGapMinutes} min)
                            {acc.lastWebhookAt
                              ? ` · Last webhook: ${new Date(acc.lastWebhookAt).toLocaleString()}`
                              : " · No webhook received yet"}
                          </p>
                        </div>
                        );
                      })
                    )}
                  </div>
                </div>
                ))
              )}
            </section>
          )}

          {health?.recentAuditLogs && health.recentAuditLogs.length > 0 && (
            <section className="rounded-lg border border-border bg-card">
              <button
                type="button"
                onClick={() => setShowAuditLog((v) => !v)}
                className="w-full flex items-center justify-between px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <span>Recent Audit Log ({health.recentAuditLogs.length})</span>
                <span>{showAuditLog ? "Hide" : "Show"}</span>
              </button>
              {showAuditLog && (
                <div className="border-t border-border overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">Time</th>
                        <th className="px-4 py-2 text-left font-medium">Action</th>
                        <th className="px-4 py-2 text-left font-medium">Target</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {health.recentAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-4 py-2 font-mono text-muted-foreground whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-2 font-mono">{log.action}</td>
                          <td className="px-4 py-2 text-muted-foreground font-mono">
                            {log.targetType}:{log.targetId.slice(0, 12)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      <WorkspaceOnboardingModal
        open={createWorkspaceOpen}
        defaultOwnerId={currentUser?.id || ""}
        defaultOwnerEmail={currentUser?.email || null}
        onClose={() => setCreateWorkspaceOpen(false)}
        onCreated={async (name) => {
          setNotice(`Created workspace "${name}".`);
          await loadData();
        }}
      />

      <ConnectWhatsAppModal
        workspace={connectWorkspace}
        onClose={() => setConnectWorkspace(null)}
        onConnected={async (phone) => {
          setNotice(`Connected WhatsApp number ${phone}.`);
          await loadData();
        }}
      />

      <TestSendModal
        workspaceId={testSendTarget?.workspaceId ?? null}
        account={testSendTarget?.account ?? null}
        onClose={() => setTestSendTarget(null)}
        onSent={async () => {
          await loadData();
        }}
      />

      <VenueMicrositeModal
        workspace={micrositeTarget?.workspace ?? null}
        initialTab={micrositeTarget?.initialTab ?? "profile"}
        onClose={() => setMicrositeTarget(null)}
        onSaved={async (name) => {
          setNotice(`Saved venue microsite for "${name}".`);
          await loadData();
        }}
      />
    </div>
  );
}
