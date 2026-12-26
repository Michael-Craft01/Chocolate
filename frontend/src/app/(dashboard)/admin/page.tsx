"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, ExternalLink, Plus, Loader2 } from "lucide-react";
import { ApiRequestError, sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { AdminHealth, CurrentUserInfo, WorkspaceRow } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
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
          () => null
        ),
      ]);
      setWorkspaces(wsData);
      setHealth(healthData);
      setAutomationMode(settingsData?.automationMode || "MANUAL");
      setAutoRunFrequency(settingsData?.autoRunFrequency || "MANUAL");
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
        `Tick done: ${res.sentCount} sent, ${res.retriedCount} retried, ${res.suppressedCount} suppressed, ${res.failedCount} failed.`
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
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Operations</h1>

        {authState === "authorized" && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreateWorkspaceOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Client</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={runDispatchTick}
              disabled={runningTick}
              className="btn-brand font-semibold"
            >
              {runningTick ? "Running..." : "Run Dispatch Tick"}
            </Button>
          </div>
        )}
      </header>

      {authState === "loading" && (
        <div className="py-20 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}

      {(authState === "unauthenticated" || authState === "forbidden") && (
        <Card className="app-glass border shadow-none py-10">
          <CardContent className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-semibold text-foreground">
              {authState === "unauthenticated" ? "Sign in required" : "Administrator access required"}
            </p>
            {error && <p className="text-xs text-muted-foreground">{error}</p>}
            <Button asChild size="sm" className="btn-brand font-semibold">
              <Link href={authState === "unauthenticated" ? "/login?next=/admin" : "/clients"}>
                {authState === "unauthenticated" ? "Sign in" : "Go to Clients"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {authState === "authorized" && (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3">
              <span>{notice}</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => setNotice(null)}
                className="text-emerald-700 dark:text-emerald-300"
              >
                Dismiss
              </Button>
            </div>
          )}

          {/* Queue Health KPIs */}
          {health && (
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="app-glass border shadow-none py-5 gap-1">
                <CardContent className="px-5 flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Queued</span>
                  <p className="text-2xl font-bold tabular-nums text-foreground">
                    {health.queue.queuedCount}
                  </p>
                </CardContent>
              </Card>
              <Card className="app-glass border shadow-none py-5 gap-1">
                <CardContent className="px-5 flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Sending</span>
                  <p className="text-2xl font-bold tabular-nums text-foreground">
                    {health.queue.sendingCount}
                  </p>
                </CardContent>
              </Card>
              <Card className="app-glass border shadow-none py-5 gap-1">
                <CardContent className="px-5 flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Sent (24h)</span>
                  <p className="text-2xl font-bold tabular-nums text-foreground">
                    {health.queue.sentLast24h}
                  </p>
                </CardContent>
              </Card>
              <Card className="app-glass border shadow-none py-5 gap-1">
                <CardContent className="px-5 flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Failed (24h)</span>
                  <p
                    className={`text-2xl font-bold tabular-nums ${
                      health.queue.failedLast24h > 0
                        ? "text-red-600 dark:text-red-400"
                        : "text-foreground"
                    }`}
                  >
                    {health.queue.failedLast24h}
                  </p>
                </CardContent>
              </Card>
            </section>
          )}

          {/* Alerts */}
          {health &&
            (health.restrictedAccounts.length > 0 || health.staleCoexistence.length > 0) && (
              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {health.restrictedAccounts.length > 0 && (
                  <Card className="border border-red-500/30 bg-red-500/5 shadow-none py-4 gap-2">
                    <CardHeader className="px-5">
                      <CardTitle className="text-sm font-semibold text-red-700 dark:text-red-300">
                        Restricted Numbers ({health.restrictedAccounts.length})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-5">
                      <ul className="space-y-1 text-xs font-mono text-foreground">
                        {health.restrictedAccounts.map((acc) => (
                          <li key={acc.id}>
                            {acc.workspace.name} · {acc.displayPhoneNumber}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
                {health.staleCoexistence.length > 0 && (
                  <Card className="border border-amber-500/30 bg-amber-500/5 shadow-none py-4 gap-2">
                    <CardHeader className="px-5">
                      <CardTitle className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                        Stale Check-In ({health.staleCoexistence.length})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-5">
                      <ul className="space-y-1 text-xs font-mono text-foreground">
                        {health.staleCoexistence.map((acc) => (
                          <li key={acc.id}>
                            {acc.workspace.name} · {acc.displayPhoneNumber}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </section>
            )}

          {/* Discovery Automation */}
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5">
              <CardTitle className="text-base font-semibold text-foreground">
                Discovery Schedule
              </CardTitle>
            </CardHeader>
            <Separator />
            <CardContent className="px-5 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Mode</span>
                <Select
                  value={automationMode}
                  onValueChange={(val) => updateAutomation("automationMode", val)}
                >
                  <SelectTrigger className="w-full h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MANUAL">Manual</SelectItem>
                    <SelectItem value="AUTOMATIC">Automatic Sweeps</SelectItem>
                    <SelectItem value="SMART">Smart Auto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Frequency</span>
                <Select
                  value={autoRunFrequency}
                  onValueChange={(val) => updateAutomation("autoRunFrequency", val)}
                >
                  <SelectTrigger className="w-full h-9">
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
              <div className="flex flex-col gap-1 justify-center h-9">
                <span className="text-xs text-muted-foreground">Dispatch</span>
                <span className="text-sm font-medium text-foreground">
                  Cloud API · 15m cron
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Client Directory */}
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-base font-semibold text-foreground">
                Workspaces ({workspaces.length})
              </CardTitle>
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter clients..."
                className="h-8 w-full sm:w-56 text-xs"
              />
            </CardHeader>
            <Separator />
            <CardContent className="px-5">
              {filteredWorkspaces.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">No matching workspaces.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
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
                          <span className="font-semibold text-foreground block">{ws.name}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {ws.slug}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              ws.isActive
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "text-muted-foreground"
                            }
                          >
                            {ws.isActive ? "Active" : "Paused"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {ws._count.subscribers}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {ws._count.campaigns}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {ws.whatsappAccounts.filter((a) => a.status === "CONNECTED").length}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Button asChild variant="ghost" size="xs">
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
              )}
            </CardContent>
          </Card>

          {/* Audit Log */}
          {health?.recentAuditLogs && health.recentAuditLogs.length > 0 && (
            <Card className="app-glass border shadow-none py-5 gap-4">
              <CardHeader className="px-5 flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-base font-semibold text-foreground">
                  Audit Log ({health.recentAuditLogs.length})
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAuditLog((prev) => !prev)}
                  className="text-xs text-muted-foreground"
                >
                  {showAuditLog ? "Hide" : "Show"}
                </Button>
              </CardHeader>
              {showAuditLog && (
                <>
                  <Separator />
                  <CardContent className="px-5">
                    <Table>
                      <TableHeader>
                        <TableRow>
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
                  </CardContent>
                </>
              )}
            </Card>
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
