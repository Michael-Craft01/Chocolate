"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, ExternalLink, Plus, Search, Activity, Clock, Send, AlertTriangle } from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { AdminHealth, CurrentUserInfo, WorkspaceRow } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type AuthState = "loading" | "authorized" | "unauthenticated" | "forbidden" | "error";

export default function OperationsConsolePage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [automationMode, setAutomationMode] = useState("MANUAL");
  const [autoRunFrequency, setAutoRunFrequency] = useState("MANUAL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runningTick, setRunningTick] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);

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

      const [wsData, healthData, settingsData] = await Promise.all([
        sameOriginJson<WorkspaceRow[]>("/api/admin/workspaces"),
        sameOriginJson<AdminHealth>("/api/admin/health"),
        sameOriginJson<{ automationMode?: string; autoRunFrequency?: string }>("/api/settings").catch(
          () => ({} as { automationMode?: string; autoRunFrequency?: string })
        ),
      ]);
      setWorkspaces(wsData);
      setHealth(healthData);
      setAutomationMode(settingsData.automationMode || "MANUAL");
      setAutoRunFrequency(settingsData.autoRunFrequency || "MANUAL");
      setAuthState("authorized");
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 401) {
          setAuthState("unauthenticated");
          setError("Session expired. Sign in to continue.");
        } else if (err.status === 403) {
          setAuthState("forbidden");
          setError("Administrator access required.");
        } else {
          setAuthState("error");
          setError(err.message);
        }
      } else {
        setAuthState("error");
        setError(err instanceof Error ? err.message : "Failed to load operations.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateAutomation = async (
    key: "automationMode" | "autoRunFrequency",
    value: string
  ) => {
    if (key === "automationMode") setAutomationMode(value);
    else setAutoRunFrequency(value);
    try {
      await sameOriginJson("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ [key]: value }),
      });
      setNotice("Schedule updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update setting.");
    }
  };

  const runDispatchTick = async () => {
    setRunningTick(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{
        sentCount: number;
        failedCount: number;
        suppressedCount: number;
        retriedCount: number;
        accountsChecked: number;
      }>("/api/admin/dispatch/run-once", { method: "POST" });
      setNotice(
        `Tick done: ${res.sentCount} sent · ${res.retriedCount} retried · ${res.suppressedCount} suppressed · ${res.failedCount} failed`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run dispatch tick.");
    } finally {
      setRunningTick(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredWorkspaces = normalizedQuery
    ? workspaces.filter(
        (ws) =>
          ws.name.toLowerCase().includes(normalizedQuery) ||
          ws.slug.toLowerCase().includes(normalizedQuery) ||
          (ws.owner.email?.toLowerCase().includes(normalizedQuery) ?? false)
      )
    : workspaces;

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-bold tracking-[-0.03em] text-foreground">
          Operations Console
        </h1>

        {authState === "authorized" && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
              className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreateWorkspaceOpen(true)}
              className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Client</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={runDispatchTick}
              disabled={runningTick}
              className="btn-brand h-9 rounded-full px-4 text-xs font-semibold"
            >
              {runningTick ? "Running..." : "Run Dispatch Tick"}
            </Button>
          </div>
        )}
      </header>

      {authState === "loading" && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      )}

      {(authState === "unauthenticated" || authState === "forbidden") && (
        <div className="surface-card py-14 px-6 flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-foreground">
            {authState === "unauthenticated" ? "Sign in required" : "Administrator access required"}
          </p>
          {error && <p className="text-xs text-muted-foreground">{error}</p>}
          <Button asChild size="sm" className="rounded-full bg-foreground text-background px-5">
            <Link href={authState === "unauthenticated" ? "/login?next=/admin" : "/clients"}>
              {authState === "unauthenticated" ? "Sign in" : "Go to Clients"}
            </Link>
          </Button>
        </div>
      )}

      {authState === "authorized" && (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="surface-card px-4 py-2.5 text-xs text-foreground flex items-center justify-between gap-3 border-emerald-500/30">
              <span>{notice}</span>
              <Button type="button" variant="link" size="xs" onClick={() => setNotice(null)}>
                Dismiss
              </Button>
            </div>
          )}

          {/* Queue Health KPIs (Obsidian Hero + 3 White Cards) */}
          {health && (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="surface-obsidian p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-white/70">Sent (24h)</span>
                  <Send className="h-4 w-4 text-emerald-400" />
                </div>
                <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-white">
                  {health.queue.sentLast24h}
                </p>
              </div>

              <div className="surface-card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Queued</span>
                  <Clock className="h-4 w-4 text-muted-foreground" />
                </div>
                <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
                  {health.queue.queuedCount}
                </p>
              </div>

              <div className="surface-card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Sending</span>
                  <Activity className="h-4 w-4 text-muted-foreground" />
                </div>
                <p className="text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
                  {health.queue.sendingCount}
                </p>
              </div>

              <div className="surface-card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Failed (24h)</span>
                  <AlertTriangle
                    className={`h-4 w-4 ${
                      health.queue.failedLast24h > 0 ? "text-red-500" : "text-muted-foreground"
                    }`}
                  />
                </div>
                <p
                  className={`text-[32px] font-bold tracking-[-0.03em] leading-none tabular-nums ${
                    health.queue.failedLast24h > 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-foreground"
                  }`}
                >
                  {health.queue.failedLast24h}
                </p>
              </div>
            </section>
          )}

          {/* Alerts */}
          {health &&
            (health.restrictedAccounts.length > 0 || health.staleCoexistence.length > 0) && (
              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {health.restrictedAccounts.length > 0 && (
                  <div className="rounded-2xl border border-red-500/25 bg-red-500/5 p-5 space-y-2">
                    <h2 className="text-sm font-semibold text-red-700 dark:text-red-300">
                      Restricted Numbers ({health.restrictedAccounts.length})
                    </h2>
                    <ul className="space-y-1 text-xs font-mono text-foreground">
                      {health.restrictedAccounts.map((acc) => (
                        <li key={acc.id}>
                          {acc.workspace.name} · {acc.displayPhoneNumber}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {health.staleCoexistence.length > 0 && (
                  <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-2">
                    <h2 className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                      Stale Check-In ({health.staleCoexistence.length})
                    </h2>
                    <ul className="space-y-1 text-xs font-mono text-foreground">
                      {health.staleCoexistence.map((acc) => (
                        <li key={acc.id}>
                          {acc.workspace.name} · {acc.displayPhoneNumber}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

          {/* Discovery Schedule */}
          <section className="surface-card p-6 flex flex-col gap-4">
            <h2 className="text-[15px] font-semibold text-foreground">Discovery Schedule</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="surface-subtle p-3.5 flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Mode</span>
                <Select
                  value={automationMode}
                  onValueChange={(val) => updateAutomation("automationMode", val)}
                >
                  <SelectTrigger className="w-full h-9 rounded-xl bg-card shadow-none text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MANUAL">Manual</SelectItem>
                    <SelectItem value="AUTOMATIC">Automatic Sweeps</SelectItem>
                    <SelectItem value="SMART">Smart Auto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="surface-subtle p-3.5 flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Frequency</span>
                <Select
                  value={autoRunFrequency}
                  onValueChange={(val) => updateAutomation("autoRunFrequency", val)}
                >
                  <SelectTrigger className="w-full h-9 rounded-xl bg-card shadow-none text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MANUAL">Manual</SelectItem>
                    <SelectItem value="DAILY">Daily</SelectItem>
                    <SelectItem value="EVERY_2_DAYS">Every 2 Days</SelectItem>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="surface-subtle p-3.5 flex flex-col justify-center gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">Dispatch Engine</span>
                <span className="text-sm font-semibold text-foreground">
                  Cloud API · 15m cron
                </span>
              </div>
            </div>
          </section>

          {/* Workspaces Directory Table (Skillset style) */}
          <section className="surface-card overflow-hidden">
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-semibold text-foreground">Workspaces</h2>
                <Badge variant="secondary" className="rounded-full tabular-nums">
                  {workspaces.length}
                </Badge>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter clients..."
                  className="h-9 rounded-full pl-9 bg-background/60 shadow-none text-xs"
                />
              </div>
            </div>

            {filteredWorkspaces.length === 0 ? (
              <p className="text-xs text-muted-foreground py-10 text-center">
                No matching workspaces.
              </p>
            ) : (
              <div className="px-2 py-1">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Client</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">VIPs</TableHead>
                      <TableHead className="text-right">Campaigns</TableHead>
                      <TableHead className="text-right">WhatsApp</TableHead>
                      <TableHead className="text-right">Hub</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredWorkspaces.map((ws) => (
                      <TableRow key={ws.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-[10.5px] font-bold text-foreground">
                              {ws.name.slice(0, 2).toUpperCase()}
                            </span>
                            <div>
                              <span className="font-semibold text-foreground block text-[13px]">
                                {ws.name}
                              </span>
                              <span className="font-mono text-[10.5px] text-muted-foreground">
                                {ws.slug}
                              </span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              ws.isActive
                                ? "rounded-full border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10.5px]"
                                : "rounded-full text-muted-foreground text-[10.5px]"
                            }
                          >
                            {ws.isActive ? "Active" : "Paused"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-[13px]">
                          {ws._count.subscribers}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-[13px]">
                          {ws._count.campaigns}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-[13px]">
                          {ws.whatsappAccounts.filter((a) => a.status === "CONNECTED").length}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="outline" size="xs" className="rounded-full px-3 shadow-none">
                            <Link href={`/clients/${ws.id}`}>
                              <span>Open</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          {/* Audit Log */}
          {health?.recentAuditLogs && health.recentAuditLogs.length > 0 && (
            <section className="surface-card overflow-hidden">
              <div className="p-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[15px] font-semibold text-foreground">Audit Log</h2>
                  <Badge variant="secondary" className="rounded-full tabular-nums">
                    {health.recentAuditLogs.length}
                  </Badge>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAuditLog((prev) => !prev)}
                  className="rounded-full px-3.5 text-xs shadow-none"
                >
                  {showAuditLog ? "Hide" : "Show"}
                </Button>
              </div>
              {showAuditLog && (
                <div className="border-t border-border/60 px-2 py-1">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Action</TableHead>
                        <TableHead>Target</TableHead>
                        <TableHead className="text-right">Time</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {health.recentAuditLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="font-mono text-xs">{log.action}</TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {log.targetType}:{log.targetId.slice(0, 10)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {authState === "authorized" && currentUser && (
        <WorkspaceOnboardingModal
          open={createWorkspaceOpen}
          defaultOwnerId={currentUser.id}
          defaultOwnerEmail={currentUser.email || null}
          onClose={() => setCreateWorkspaceOpen(false)}
          onCreated={async (name, workspaceId) => {
            setCreateWorkspaceOpen(false);
            if (workspaceId) {
              router.push(`/clients/${workspaceId}`);
              return;
            }
            setNotice(`Created "${name}".`);
            await loadData();
          }}
        />
      )}
    </div>
  );
}
