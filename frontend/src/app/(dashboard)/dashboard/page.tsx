"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowUpRight, RefreshCw, Plus, Radio, Activity, Users, Ticket } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { CurrentUserInfo } from "@/components/admin/types";
import type { Lead, CycleRun } from "@/lib/types";
import { fetchCycles } from "@/lib/services/cycles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

interface OverviewStats {
  viewerRole: "ADMIN" | "CLIENT";
  activeClients: number;
  optedInSubscribers: number;
  totalVouchers: number;
  redeemedVouchers: number;
  connectedWhatsAppNumbers: number;
  whatsappSentToday: number;
  activeCampaigns: number;
  totalLeads: number;
  leadsToday: number;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "B";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [recentLeads, setRecentLeads] = useState<Lead[]>([]);
  const [recentCycles, setRecentCycles] = useState<CycleRun[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [greeting, setGreeting] = useState("Overview");

  useEffect(() => {
    setGreeting(getGreeting());
  }, []);

  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const statsData = await sameOriginJson<OverviewStats>("/api/stats");
      if (statsData.viewerRole === "CLIENT") {
        router.replace("/clients");
        return;
      }

      setStats(statsData);
      const [leadsData, cyclesData, meData] = await Promise.all([
        sameOriginJson<{ leads: Lead[] }>("/api/leads?limit=6").catch(() => ({ leads: [] })),
        fetchCycles(5).catch(() => []),
        sameOriginJson<CurrentUserInfo>("/api/me").catch(() => null),
      ]);
      setRecentLeads(leadsData.leads || []);
      setRecentCycles(cyclesData);
      setCurrentUser(meData);
    } catch (err) {
      console.error("Dashboard sync failed", err);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  if (loading && !stats) {
    return (
      <div className="flex flex-col gap-6 font-sans">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-56 rounded-full" />
          <div className="flex gap-2">
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-36 rounded-full" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Skeleton className="lg:col-span-7 h-72 rounded-2xl" />
          <Skeleton className="lg:col-span-5 h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  const totalLeads = stats?.totalLeads ?? 0;
  const optedIn = stats?.optedInSubscribers ?? 0;
  const vouchersIssued = stats?.totalVouchers ?? 0;
  const vouchersRedeemed = stats?.redeemedVouchers ?? 0;
  const redemptionRate =
    vouchersIssued > 0 ? Math.round((vouchersRedeemed / vouchersIssued) * 100) : 0;

  const funnelTotal = Math.max(totalLeads + optedIn + vouchersIssued + vouchersRedeemed, 1);
  const funnelSegments = [
    { label: "B2B Leads", value: totalLeads, color: "#141416", darkColor: "#E5E5E0" },
    { label: "VIP Club", value: optedIn, color: "#EA580C", darkColor: "#F97316" },
    { label: "Issued", value: vouchersIssued, color: "#60A5FA", darkColor: "#60A5FA" },
    { label: "Redeemed", value: vouchersRedeemed, color: "#10B981", darkColor: "#34D399" },
  ];

  const firstName = currentUser?.email ? currentUser.email.split("@")[0].split(/[._-]/)[0] : "";
  const displayName = firstName ? firstName.charAt(0).toUpperCase() + firstName.slice(1) : "";

  return (
    <div className="flex flex-col gap-6 font-sans">
      {/* Greeting Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] leading-tight text-foreground">
            {displayName ? `${greeting}, ${displayName}` : greeting}
          </h1>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {stats?.activeCampaigns ?? 0} active campaigns · {stats?.leadsToday ?? 0} leads today
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchDashboardData}
            disabled={loading}
            className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCreateClientOpen(true)}
            className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Client</span>
          </Button>
          <Button
            asChild
            size="sm"
            className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold shadow-sm"
          >
            <Link href="/campaigns/new">
              <Plus className="h-3.5 w-3.5" />
              <span>Launch Campaign</span>
            </Link>
          </Button>
        </div>
      </header>

      {/* 4-Card Bento KPI Row (Obsidian Anchor + 3 Pure White Cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-obsidian p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-white/70">Active Clients</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-amber-400">
              <Radio className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-[34px] font-bold tracking-[-0.03em] leading-none tabular-nums text-white">
              {stats?.activeClients ?? 0}
            </p>
            <span className="rounded-full bg-white/12 px-2.5 py-1 text-[10.5px] font-medium text-white/90 tabular-nums whitespace-nowrap">
              {stats?.connectedWhatsAppNumbers ?? 0} WA live
            </span>
          </div>
        </div>

        <div className="surface-card p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Opted-In VIPs</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-foreground">
              <Users className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-[34px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
              {optedIn}
            </p>
            <span className="rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap">
              Verified
            </span>
          </div>
        </div>

        <div className="surface-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Vouchers Redeemed</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-foreground">
              <Ticket className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex flex-col gap-2.5">
            <div className="flex items-end justify-between gap-2">
              <p className="text-[34px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
                {vouchersRedeemed}
                <span className="text-sm font-normal text-muted-foreground ml-1">
                  /{vouchersIssued}
                </span>
              </p>
              <span className="rounded-full bg-orange-500/10 text-orange-700 dark:text-orange-300 px-2.5 py-1 text-[10.5px] font-medium tabular-nums whitespace-nowrap">
                {redemptionRate}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-[#EA580C] transition-all duration-500"
                style={{ width: `${Math.min(100, redemptionRate)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="surface-card p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">WhatsApp (24h)</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-foreground">
              <Activity className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-[34px] font-bold tracking-[-0.03em] leading-none tabular-nums text-foreground">
              {stats?.whatsappSentToday ?? 0}
            </p>
            <span className="rounded-full bg-muted text-muted-foreground px-2.5 py-1 text-[10.5px] font-medium tabular-nums whitespace-nowrap">
              {stats?.activeCampaigns ?? 0} live
            </span>
          </div>
        </div>
      </section>

      {/* Asymmetric Bento Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Pipeline Funnel Status + Discovery Runs (Fixora Img 5 style) */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div className="surface-card p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-muted text-foreground">
                  <Activity className="h-4 w-4" />
                </span>
                <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
                  Outreach &amp; Loyalty Volume
                </h2>
              </div>
              <Button
                asChild
                variant="outline"
                size="icon-sm"
                className="rounded-full shadow-none"
                aria-label="Open Operations"
              >
                <Link href="/admin">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>

            {/* Proportional Hatched Segmented Bar */}
            <div className="flex items-stretch gap-2 h-16 w-full">
              {funnelSegments.map((seg) => {
                const pct = seg.value > 0 ? Math.max(8, (seg.value / funnelTotal) * 100) : 8;
                return (
                  <div
                    key={seg.label}
                    className="hatch-bar rounded-xl transition-all duration-500 min-w-[28px]"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: seg.value > 0 ? seg.color : "var(--muted)",
                    }}
                    title={`${seg.label}: ${seg.value}`}
                  />
                );
              })}
            </div>

            {/* Clean Legend Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              {funnelSegments.map((seg) => (
                <div key={seg.label} className="surface-subtle px-3.5 py-2.5 flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate">{seg.label}</span>
                  </span>
                  <span className="text-lg font-bold tabular-nums text-foreground">
                    {seg.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Discovery Runs */}
          <div className="surface-card p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
                Discovery Runs
              </h2>
              <Button asChild variant="ghost" size="sm" className="rounded-full text-xs text-muted-foreground">
                <Link href="/campaigns">
                  <span>Campaigns</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>

            {recentCycles.length > 0 ? (
              <div className="flex flex-col gap-2">
                {recentCycles.slice(0, 5).map((cycle) => (
                  <div
                    key={cycle.id}
                    className="surface-subtle px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-foreground truncate">
                        {cycle.campaign?.name || "Scheduled Sweep"}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {cycle.startedAt
                          ? new Date(cycle.startedAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                            })
                          : "—"}
                        {cycle.status ? ` · ${cycle.status}` : ""}
                      </p>
                    </div>
                    <Badge variant="secondary" className="rounded-full px-2.5 font-mono tabular-nums shrink-0">
                      {cycle.leadsFound} leads
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-subtle py-8 text-center">
                <p className="text-xs text-muted-foreground">No recent sweeps recorded.</p>
              </div>
            )}
          </div>
        </div>

        {/* Right: Recent Activity Feed (Fixora Img 5 style) */}
        <div className="lg:col-span-5 surface-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
              Recent Leads
            </h2>
            <Button asChild variant="ghost" size="sm" className="rounded-full text-xs text-muted-foreground">
              <Link href="/leads">
                <span>View all</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          {recentLeads.length > 0 ? (
            <div className="flex flex-col divide-y divide-border/60">
              {recentLeads.map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => router.push(`/leads?campaignId=${lead.campaignId}`)}
                  className="w-full py-3 first:pt-1 last:pb-1 flex items-center gap-3 text-left group cursor-pointer"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground text-[11px] font-bold">
                    {initials(lead.business.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-foreground truncate group-hover:underline">
                      {lead.business.name}
                    </p>
                    <p className="text-[11.5px] text-muted-foreground truncate">
                      {lead.industry || "Business"}
                      {lead.business.phone ? ` · ${lead.business.phone}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[10.5px] text-muted-foreground tabular-nums">
                      {new Date(lead.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    <Badge
                      variant="outline"
                      className="rounded-full px-2 py-0 text-[9.5px] font-medium"
                    >
                      {lead.status === "CONTACTED" ? "Sent" : "New"}
                    </Badge>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="surface-subtle py-12 flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-xs text-muted-foreground">No leads discovered yet.</p>
              <Button asChild size="sm" className="btn-brand rounded-full font-semibold">
                <Link href="/campaigns/new">Launch Campaign</Link>
              </Button>
            </div>
          )}
        </div>
      </section>

      {currentUser?.role === "ADMIN" && (
        <WorkspaceOnboardingModal
          open={createClientOpen}
          defaultOwnerId={currentUser.id}
          defaultOwnerEmail={currentUser.email || null}
          onClose={() => setCreateClientOpen(false)}
          onCreated={async (_name, workspaceId) => {
            setCreateClientOpen(false);
            if (workspaceId) {
              router.push(`/clients/${workspaceId}`);
              return;
            }
            await fetchDashboardData();
          }}
        />
      )}
    </div>
  );
}
