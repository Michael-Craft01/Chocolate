"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowUpRight, RefreshCw, ArrowRight, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { CurrentUserInfo } from "@/components/admin/types";
import type { Lead, CycleRun } from "@/lib/types";
import { fetchCycles } from "@/lib/services/cycles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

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

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [recentLeads, setRecentLeads] = useState<Lead[]>([]);
  const [recentCycles, setRecentCycles] = useState<CycleRun[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [loading, setLoading] = useState(true);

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
        sameOriginJson<{ leads: Lead[] }>("/api/leads?limit=5").catch(() => ({ leads: [] })),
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
      <div className="py-24 flex flex-col items-center justify-center gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 font-sans">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Overview</h1>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchDashboardData}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCreateClientOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Client</span>
          </Button>
          <Button asChild size="sm" className="btn-brand font-semibold">
            <Link href="/campaigns/new">Launch Campaign</Link>
          </Button>
        </div>
      </header>

      {/* Primary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="app-glass border shadow-none py-5 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Active Clients</span>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {stats?.activeClients ?? 0}
            </p>
          </CardContent>
        </Card>

        <Card className="app-glass border shadow-none py-5 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Opted-In VIPs</span>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {stats?.optedInSubscribers ?? 0}
            </p>
          </CardContent>
        </Card>

        <Card className="app-glass border shadow-none py-5 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Vouchers Redeemed</span>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {stats?.redeemedVouchers ?? 0}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                / {stats?.totalVouchers ?? 0}
              </span>
            </p>
          </CardContent>
        </Card>

        <Card className="app-glass border shadow-none py-5 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">WhatsApp (24h)</span>
            <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {stats?.whatsappSentToday ?? 0}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Secondary Discovery Strip */}
      <Card className="app-glass border shadow-none py-4 gap-0">
        <CardContent className="px-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 sm:gap-10">
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-muted-foreground">B2B Leads</span>
              <span className="text-sm font-bold tabular-nums text-foreground">
                {stats?.totalLeads ?? 0}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-muted-foreground">Today</span>
              <span className="text-sm font-bold tabular-nums text-foreground">
                {stats?.leadsToday ?? 0}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-muted-foreground">Campaigns</span>
              <span className="text-sm font-bold tabular-nums text-foreground">
                {stats?.activeCampaigns ?? 0}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-muted-foreground">WhatsApp Live</span>
              <span className="text-sm font-bold tabular-nums text-foreground">
                {stats?.connectedWhatsAppNumbers ?? 0}
              </span>
            </div>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-xs text-muted-foreground">
            <Link href="/admin">
              <span>Operations</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* Two Column Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recent Leads */}
        <Card className="lg:col-span-8 app-glass border shadow-none py-5 gap-4">
          <CardHeader className="px-5 flex-row items-center justify-between gap-4 space-y-0">
            <CardTitle className="text-base font-bold text-foreground">Recent Leads</CardTitle>
            <Button asChild variant="ghost" size="sm" className="text-xs text-muted-foreground">
              <Link href="/leads">
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <Separator />
          <CardContent className="px-5">
            {recentLeads.length > 0 ? (
              <div className="divide-y divide-border/60">
                {recentLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {lead.business.name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {lead.industry || "General"}
                        {lead.business.phone || lead.business.email
                          ? ` · ${lead.business.phone || lead.business.email}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline">
                        {new Date(lead.createdAt).toLocaleDateString()}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => router.push(`/leads?campaignId=${lead.campaignId}`)}
                        aria-label={`View ${lead.business.name}`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
                <p className="text-sm text-muted-foreground">No leads yet</p>
                <Button asChild size="sm" className="btn-brand font-semibold">
                  <Link href="/campaigns">Go to Campaigns</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Runs */}
        <Card className="lg:col-span-4 app-glass border shadow-none py-5 gap-4">
          <CardHeader className="px-5 flex-row items-center justify-between gap-4 space-y-0">
            <CardTitle className="text-base font-bold text-foreground">Discovery Runs</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="px-5 flex flex-col gap-3">
            {recentCycles.length > 0 ? (
              <div className="flex flex-col gap-2">
                {recentCycles.slice(0, 5).map((cycle) => (
                  <div
                    key={cycle.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-background/50 px-3 py-2.5 text-xs"
                  >
                    <span className="truncate font-medium text-foreground">
                      {cycle.campaign?.name || "Sweep"}
                    </span>
                    <Badge variant="secondary" className="tabular-nums font-mono shrink-0">
                      {cycle.leadsFound}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground py-6 text-center">No recent runs</p>
            )}

            <Button asChild variant="outline" size="sm" className="w-full mt-1">
              <Link href="/campaigns">Manage Campaigns</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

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
