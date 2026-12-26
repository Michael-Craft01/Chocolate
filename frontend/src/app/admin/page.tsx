"use client";

import React, { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";

interface WhatsAppAccountRow {
  id: string;
  purpose: string;
  connectionType: string;
  status: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  qualityRating: string | null;
  dailySendCap: number;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  minGapMinutes: number;
  maxGapMinutes: number;
  autoSendEnabled: boolean;
  sentToday: number;
  queuedCount: number;
  recommendedGap: { avgGapMinutes: number; minGapMinutes: number; maxGapMinutes: number };
}

interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  countryCode: string;
  isActive: boolean;
  monthlyB2bTarget: number;
  dailyLeadLimit: number;
  leadsPerCycle: number;
  autoDiscoveryEnabled: boolean;
  owner: { id: string; email: string | null; role: string };
  whatsappAccounts: WhatsAppAccountRow[];
  _count: {
    campaigns: number;
    qrCodes: number;
    subscribers: number;
    vouchers: number;
  };
}

interface AdminHealth {
  queue: {
    queuedCount: number;
    sendingCount: number;
    sentLast24h: number;
    failedLast24h: number;
  };
  restrictedAccounts: Array<{ id: string; displayPhoneNumber: string; workspace: { name: string } }>;
  staleCoexistence: Array<{ id: string; displayPhoneNumber: string; workspace: { name: string } }>;
}

function getApiPath(path: string): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const base = configured && configured.startsWith("http") ? configured.replace(/\/+$/, "") : "";
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export default function AdminPanelPage() {
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runningTick, setRunningTick] = useState(false);

  const authFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      throw new Error("Please sign in with an administrator account.");
    }

    const res = await fetch(getApiPath(path), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.message || json?.error || `Request failed (${res.status})`);
    }
    return json;
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wsData, healthData] = await Promise.all([
        authFetch("/api/admin/workspaces"),
        authFetch("/api/admin/health"),
      ]);
      setWorkspaces(wsData as WorkspaceRow[]);
      setHealth(healthData as AdminHealth);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateWorkspaceLimits = async (ws: WorkspaceRow) => {
    setNotice(null);
    setError(null);
    try {
      await authFetch(`/api/admin/workspaces/${encodeURIComponent(ws.id)}/limits`, {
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
    }
  };

  const updateAccountPacing = async (acc: WhatsAppAccountRow) => {
    setNotice(null);
    setError(null);
    try {
      await authFetch(`/api/admin/whatsapp-accounts/${encodeURIComponent(acc.id)}/pacing`, {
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
    }
  };

  const triggerManualTick = async () => {
    setRunningTick(true);
    setNotice(null);
    setError(null);
    try {
      const summary = await authFetch("/api/admin/dispatch/run-once", { method: "POST" });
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

  const patchAccountState = (workspaceId: string, accountId: string, patch: Partial<WhatsAppAccountRow>) => {
    setWorkspaces((prev) =>
      prev.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              whatsappAccounts: w.whatsappAccounts.map((a) => (a.id === accountId ? { ...a, ...patch } : a)),
            }
          : w
      )
    );
  };

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <h1 className="text-2xl font-semibold">Admin Controls</h1>
            <p className="text-sm text-[var(--muted-foreground)]">
              Workspace discovery limits, per-number WhatsApp pacing, and dispatch health.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="rounded-md border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--secondary)] disabled:opacity-50"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={triggerManualTick}
              disabled={runningTick}
              className="rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-3 py-2 text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {runningTick ? "Running Tick..." : "Run Dispatch Tick"}
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">{error}</div>
        )}
        {notice && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3 text-sm">{notice}</div>
        )}

        {health && (
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="border border-[var(--border)] rounded-md p-4 bg-[var(--card)]">
              <p className="text-xs text-[var(--muted-foreground)]">Queued</p>
              <p className="text-2xl font-semibold">{health.queue.queuedCount}</p>
            </div>
            <div className="border border-[var(--border)] rounded-md p-4 bg-[var(--card)]">
              <p className="text-xs text-[var(--muted-foreground)]">Sending Now</p>
              <p className="text-2xl font-semibold">{health.queue.sendingCount}</p>
            </div>
            <div className="border border-[var(--border)] rounded-md p-4 bg-[var(--card)]">
              <p className="text-xs text-[var(--muted-foreground)]">Sent (24h)</p>
              <p className="text-2xl font-semibold">{health.queue.sentLast24h}</p>
            </div>
            <div className="border border-[var(--border)] rounded-md p-4 bg-[var(--card)]">
              <p className="text-xs text-[var(--muted-foreground)]">Failed (24h)</p>
              <p className="text-2xl font-semibold">{health.queue.failedLast24h}</p>
            </div>
          </section>
        )}

        {health && (health.restrictedAccounts.length > 0 || health.staleCoexistence.length > 0) && (
          <section className="border border-amber-500/40 bg-amber-500/10 rounded-md p-4 text-sm space-y-1">
            {health.restrictedAccounts.length > 0 && (
              <p>
                Restricted accounts needing token/policy review:{" "}
                {health.restrictedAccounts.map((a) => `${a.workspace.name} (${a.displayPhoneNumber})`).join(", ")}
              </p>
            )}
            {health.staleCoexistence.length > 0 && (
              <p>
                Coexistence numbers needing mobile Business App check-in:{" "}
                {health.staleCoexistence.map((a) => `${a.workspace.name} (${a.displayPhoneNumber})`).join(", ")}
              </p>
            )}
          </section>
        )}

        {loading && workspaces.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">Loading workspaces...</p>
        ) : workspaces.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">No client workspaces configured yet.</p>
        ) : (
          <section className="space-y-6">
            {workspaces.map((ws) => (
              <div key={ws.id} className="border border-[var(--border)] rounded-lg bg-[var(--card)] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">
                      {ws.name} <span className="text-xs font-normal text-[var(--muted-foreground)]">({ws.slug})</span>
                    </h2>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Owner: {ws.owner.email || ws.owner.id} | TZ: {ws.timezone} | Campaigns: {ws._count.campaigns} |
                      Cards: {ws._count.qrCodes} | Subscribers: {ws._count.subscribers} | Vouchers: {ws._count.vouchers}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateWorkspaceLimits(ws)}
                    className="rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-3 py-1.5 text-xs font-medium hover:opacity-90"
                  >
                    Save Limits
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[var(--muted-foreground)] block">Monthly B2B Target</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={ws.monthlyB2bTarget}
                      onChange={(e) => patchWorkspaceState(ws.id, { monthlyB2bTarget: Number(e.target.value) })}
                      className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--muted-foreground)] block">Daily Lead Limit</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={ws.dailyLeadLimit}
                      onChange={(e) => patchWorkspaceState(ws.id, { dailyLeadLimit: Number(e.target.value) })}
                      className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--muted-foreground)] block">Leads / Cycle</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={ws.leadsPerCycle}
                      onChange={(e) => patchWorkspaceState(ws.id, { leadsPerCycle: Number(e.target.value) })}
                      className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1.5"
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
                      onChange={(e) => patchWorkspaceState(ws.id, { autoDiscoveryEnabled: e.target.checked })}
                    />
                    <span>Auto Discovery</span>
                  </label>
                </div>

                {ws.whatsappAccounts.length > 0 && (
                  <div className="border-t border-[var(--border)] pt-4 space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                      WhatsApp Numbers & Pacing
                    </h3>
                    {ws.whatsappAccounts.map((acc) => (
                      <div key={acc.id} className="border border-[var(--border)] rounded-md p-3 space-y-3 bg-[var(--secondary)]/40">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-semibold">{acc.displayPhoneNumber}</span>{" "}
                            <span className="text-[var(--muted-foreground)]">
                              ({acc.purpose} · {acc.connectionType} · Today: {acc.sentToday}/{acc.dailySendCap} · Queued:{" "}
                              {acc.queuedCount})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateAccountPacing(acc)}
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--secondary)]"
                          >
                            Save Pacing
                          </button>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-7 gap-2 text-xs">
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">Daily Cap</span>
                            <input
                              type="number"
                              min={1}
                              max={250}
                              value={acc.dailySendCap}
                              onChange={(e) => patchAccountState(ws.id, acc.id, { dailySendCap: Number(e.target.value) })}
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">Start Hr</span>
                            <input
                              type="number"
                              min={0}
                              max={23}
                              value={acc.sendWindowStartHour}
                              onChange={(e) =>
                                patchAccountState(ws.id, acc.id, { sendWindowStartHour: Number(e.target.value) })
                              }
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">End Hr</span>
                            <input
                              type="number"
                              min={1}
                              max={24}
                              value={acc.sendWindowEndHour}
                              onChange={(e) =>
                                patchAccountState(ws.id, acc.id, { sendWindowEndHour: Number(e.target.value) })
                              }
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">Min Gap (m)</span>
                            <input
                              type="number"
                              min={1}
                              max={180}
                              value={acc.minGapMinutes}
                              onChange={(e) => patchAccountState(ws.id, acc.id, { minGapMinutes: Number(e.target.value) })}
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">Max Gap (m)</span>
                            <input
                              type="number"
                              min={1}
                              max={240}
                              value={acc.maxGapMinutes}
                              onChange={(e) => patchAccountState(ws.id, acc.id, { maxGapMinutes: Number(e.target.value) })}
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[var(--muted-foreground)] block">Status</span>
                            <select
                              value={acc.status}
                              onChange={(e) => patchAccountState(ws.id, acc.id, { status: e.target.value })}
                              className="w-full rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1"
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
                              onChange={(e) => patchAccountState(ws.id, acc.id, { autoSendEnabled: e.target.checked })}
                            />
                            <span>Auto Send</span>
                          </label>
                        </div>

                        <p className="text-[11px] text-[var(--muted-foreground)]">
                          Recommended gap for {acc.dailySendCap} msgs in {acc.sendWindowStartHour}:00–{acc.sendWindowEndHour}:00:{" "}
                          {acc.recommendedGap.minGapMinutes}–{acc.recommendedGap.maxGapMinutes} min (avg {acc.recommendedGap.avgGapMinutes} min).
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
