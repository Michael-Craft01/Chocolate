"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowUpRight, RefreshCw, ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { sameOriginJson } from "@/lib/api";
import type { Lead, CycleRun } from "@/lib/types";
import { fetchCycles } from "@/lib/services/cycles";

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
      const [leadsData, cyclesData] = await Promise.all([
        sameOriginJson<{ leads: Lead[] }>("/api/leads?limit=5").catch(() => ({ leads: [] })),
        fetchCycles(5).catch(() => []),
      ]);
      setRecentLeads(leadsData.leads || []);
      setRecentCycles(cyclesData);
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
      <div className="py-24 text-center space-y-2">
        <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
        <p className="text-xs text-muted-foreground">Loading overview...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Overview</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Client workspaces, VIP clubs, WhatsApp delivery, and B2B discovery.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchDashboardData}
            disabled={loading}
            className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>
          <Link
            href="/clients"
            className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center transition-colors"
          >
            Clients
          </Link>
          <Link
            href="/campaigns/new"
            className="btn-brand h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center"
          >
            New campaign
          </Link>
        </div>
      </div>

      {/* Primary Restaurant & Outreach Metrics */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-lg border border-border bg-card p-5 space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Active Clients</span>
          <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {stats?.activeClients ?? 0}
          </p>
          <p className="text-xs text-muted-foreground">
            {stats?.connectedWhatsAppNumbers ?? 0} WhatsApp number(s) live
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-5 space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Opted-In VIPs</span>
          <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {stats?.optedInSubscribers ?? 0}
          </p>
          <p className="text-xs text-muted-foreground">Across all client clubs</p>
        </div>

        <div className="rounded-lg border border-border bg-card p-5 space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Vouchers Redeemed</span>
          <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {stats?.redeemedVouchers ?? 0}
            <span className="text-sm font-normal text-muted-foreground">
              {" "}
              / {stats?.totalVouchers ?? 0}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">Verified in-venue redemptions</p>
        </div>

        <div className="rounded-lg border border-border bg-card p-5 space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">WhatsApp Sent (24h)</span>
          <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {stats?.whatsappSentToday ?? 0}
          </p>
          <p className="text-xs text-muted-foreground">Spaced Cloud API delivery</p>
        </div>
      </section>

      {/* B2B Discovery Strip */}
      <section className="rounded-lg border border-border bg-card px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <span className="text-muted-foreground block">Total B2B Leads</span>
            <span className="text-base font-bold tabular-nums text-foreground">
              {stats?.totalLeads ?? 0}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground block">Leads Today</span>
            <span className="text-base font-bold tabular-nums text-foreground">
              {stats?.leadsToday ?? 0}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground block">Active Campaigns</span>
            <span className="text-base font-bold tabular-nums text-foreground">
              {stats?.activeCampaigns ?? 0}
            </span>
          </div>
        </div>
        <Link
          href="/admin"
          className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
        >
          <span>Open Operations</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </section>

      {/* Two Column Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Leads */}
        <div className="lg:col-span-8 rounded-lg border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground">Recent B2B Leads</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Latest businesses discovered for corporate outreach.
              </p>
            </div>
            <Link
              href="/leads"
              className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="divide-y divide-border">
            {recentLeads.length > 0 ? (
              recentLeads.map((lead) => (
                <div
                  key={lead.id}
                  className="flex items-center justify-between py-3 hover:bg-muted/50 px-2 rounded-md transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {lead.business.name}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {lead.industry || "General"} ·{" "}
                      {lead.business.phone || lead.business.email || "Contact profile available"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline">
                      {new Date(lead.createdAt).toLocaleDateString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => router.push(`/leads?campaignId=${lead.campaignId}`)}
                      className="h-8 w-8 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
                      title="View Lead"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm font-medium text-foreground">No leads discovered yet.</p>
                <p className="text-xs text-muted-foreground">
                  Launch a campaign to start discovering nearby corporate prospects.
                </p>
                <div className="pt-2">
                  <Link
                    href="/campaigns"
                    className="btn-brand inline-flex h-8 px-3.5 rounded-md text-xs font-semibold items-center gap-1"
                  >
                    Go to Campaigns <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Discovery Runs */}
        <div className="lg:col-span-4 rounded-lg border border-border bg-card p-6 space-y-4">
          <div className="border-b border-border pb-3">
            <h2 className="text-base font-bold text-foreground">Recent Discovery Runs</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Scheduled GitHub Actions scraper sweeps.
            </p>
          </div>

          <div className="space-y-2">
            {recentCycles.length > 0 ? (
              recentCycles.slice(0, 5).map((cycle) => (
                <div
                  key={cycle.id}
                  className="flex items-center justify-between text-xs border border-border rounded-md px-3 py-2.5"
                >
                  <span className="truncate font-medium text-foreground max-w-[160px]">
                    {cycle.campaign?.name || "Search Sweep"}
                  </span>
                  <span className="text-muted-foreground font-mono tabular-nums">
                    {cycle.leadsFound} leads
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground py-4">No recent runs recorded.</p>
            )}
          </div>

          <div className="pt-2">
            <Link
              href="/campaigns"
              className="w-full h-9 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center justify-center transition-colors"
            >
              Manage Campaigns
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
