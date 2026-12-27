"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Plus,
  Play,
  Pause,
  Trash2,
  Zap,
  Loader2,
  Settings,
  RefreshCw,
  Search,
  ArrowRight,
  Info,
  MapPin,
  Briefcase,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { authJson, sameOriginJson } from "@/lib/api";
import {
  fetchCampaigns as fetchCampaignList,
  updateCampaignStatus,
  deleteCampaign,
} from "@/lib/services/campaigns";
import { runCampaignCycle } from "@/lib/services/cycles";
import type { Campaign } from "@/lib/types";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function CampaignsPage() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | Campaign["status"]>("ALL");
  const [workspaceFilter, setWorkspaceFilter] = useState("ALL");
  const [audienceFilter, setAudienceFilter] = useState<
    "ALL" | "DISCOVERY_ONLY" | "VIP_ONLY" | "BOTH"
  >("ALL");
  const [triggering, setTriggering] = useState<string | null>(null);
  const [dispatchingVip, setDispatchingVip] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<Record<string, string>>({});
  const [loadingBrief, setLoadingBrief] = useState<string | null>(null);

  const fetchBrief = async (id: string) => {
    if (briefs[id] || loadingBrief === id) return;
    setLoadingBrief(id);
    try {
      const { brief } = await authJson<{ brief: string }>(`/api/campaigns/${id}/brief`);
      setBriefs((prev) => ({ ...prev, [id]: brief }));
    } catch (err) {
      console.error("Failed to fetch brief:", err);
    } finally {
      setLoadingBrief(null);
    }
  };

  const fetchCampaigns = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await fetchCampaignList();
      setCampaigns(data || []);
    } catch (err) {
      console.error("Failed to fetch campaigns", err);
      toast.error("Failed to retrieve campaigns.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const toggleStatus = async (id: string, currentStatus: string) => {
    const nextStatus = currentStatus === "ACTIVE" ? "PAUSED" : "ACTIVE";
    setBusyCampaignId(id);
    try {
      await updateCampaignStatus(id, nextStatus as Campaign["status"]);
      toast.success(`Campaign ${nextStatus === "PAUSED" ? "paused" : "resumed"}.`);
      fetchCampaigns(true);
    } catch {
      toast.error("Failed to update status.");
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete campaign "${name}" and all associated data?`)) return;
    setBusyCampaignId(id);
    try {
      await deleteCampaign(id);
      toast.success("Campaign deleted.");
      fetchCampaigns(true);
    } catch {
      toast.error("Failed to delete campaign.");
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleRunCycle = async (id: string) => {
    setTriggering(id);
    try {
      await runCampaignCycle(id);
      toast.success("Discovery sweep queued.");
      fetchCampaigns(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to trigger search.");
    } finally {
      setTriggering(null);
    }
  };

  const handleDispatchVip = async (id: string) => {
    setDispatchingVip(id);
    try {
      const res = await sameOriginJson<{
        workspaceName: string;
        queuedCount: number;
        pendingApprovalCount: number;
        alreadyQueuedCount: number;
        skippedSuppressedCount: number;
      }>(`/api/campaigns/${encodeURIComponent(id)}/dispatch-vip`, { method: "POST" });

      const parts = [`${res.queuedCount} queued`];
      if (res.pendingApprovalCount > 0) parts.push(`${res.pendingApprovalCount} pending approval`);
      if (res.alreadyQueuedCount > 0) parts.push(`${res.alreadyQueuedCount} already queued`);
      if (res.skippedSuppressedCount > 0) parts.push(`${res.skippedSuppressedCount} suppressed`);
      toast.success(`VIP outreach (${res.workspaceName}): ${parts.join(", ")}.`);
      fetchCampaigns(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to queue VIP outreach.");
    } finally {
      setDispatchingVip(null);
    }
  };

  const workspaceOptions = Array.from(
    new Map(
      campaigns
        .filter((c): c is Campaign & { workspace: { id: string; name: string; slug: string } } =>
          Boolean(c.workspace?.id)
        )
        .map((c) => [c.workspace.id, c.workspace])
    ).values()
  ).sort((a, b) => a.name.localeCompare(b.name));

  const activeCount = campaigns.filter((c) => c.status === "ACTIVE").length;
  const pausedCount = campaigns.filter((c) => c.status === "PAUSED").length;

  const filteredCampaigns = campaigns.filter((campaign) => {
    const query = searchQuery.toLowerCase().trim();
    const searchMatch =
      !query ||
      campaign.name.toLowerCase().includes(query) ||
      (campaign.workspace?.name?.toLowerCase().includes(query) ?? false);
    const statusMatch = statusFilter === "ALL" || campaign.status === statusFilter;
    const workspaceMatch = workspaceFilter === "ALL" || campaign.workspaceId === workspaceFilter;
    const audienceMatch =
      audienceFilter === "ALL" || (campaign.audienceSource || "DISCOVERY_ONLY") === audienceFilter;
    return searchMatch && statusMatch && workspaceMatch && audienceMatch;
  });

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-[28px] font-bold tracking-[-0.03em] text-foreground">Campaigns</h1>
          <Badge variant="secondary" className="rounded-full px-2.5 tabular-nums">
            {campaigns.length}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchCampaigns(false)}
            disabled={loading}
            className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            asChild
            size="sm"
            className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold shadow-sm"
          >
            <Link href="/campaigns/new">
              <Plus className="h-3.5 w-3.5" />
              <span>New Campaign</span>
            </Link>
          </Button>
        </div>
      </header>

      {/* Filter Toolbar (Offers Img 3 pattern) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <Tabs
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as "ALL" | Campaign["status"])}
        >
          <TabsList className="h-10 rounded-full bg-card border border-border/70 p-1">
            <TabsTrigger value="ALL" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
              <span>All</span>
              <span className="text-[10px] opacity-75 tabular-nums">{campaigns.length}</span>
            </TabsTrigger>
            <TabsTrigger value="ACTIVE" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
              <span>Active</span>
              <span className="text-[10px] opacity-75 tabular-nums">{activeCount}</span>
            </TabsTrigger>
            <TabsTrigger value="PAUSED" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
              <span>Paused</span>
              <span className="text-[10px] opacity-75 tabular-nums">{pausedCount}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search campaigns..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 rounded-full pl-9 bg-card shadow-none text-xs"
            />
          </div>

          <Select value={workspaceFilter} onValueChange={setWorkspaceFilter}>
            <SelectTrigger className="h-9 w-[155px] rounded-full text-xs bg-card shadow-none" aria-label="Filter by client">
              <SelectValue placeholder="All Clients" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Clients</SelectItem>
              {workspaceOptions.map((ws) => (
                <SelectItem key={ws.id} value={ws.id}>
                  {ws.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={audienceFilter}
            onValueChange={(v) =>
              setAudienceFilter(v as "ALL" | "DISCOVERY_ONLY" | "VIP_ONLY" | "BOTH")
            }
          >
            <SelectTrigger className="h-9 w-[140px] rounded-full text-xs bg-card shadow-none" aria-label="Filter by audience">
              <SelectValue placeholder="All Audiences" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Audiences</SelectItem>
              <SelectItem value="DISCOVERY_ONLY">B2B Discovery</SelectItem>
              <SelectItem value="VIP_ONLY">VIP Club</SelectItem>
              <SelectItem value="BOTH">B2B + VIP</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Campaigns Grid (Offers Img 3 inspired cards) */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-52 rounded-2xl" />
          ))}
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <div className="surface-card py-16 flex flex-col items-center justify-center gap-3 text-center">
          <p className="text-sm font-semibold text-foreground">No campaigns found</p>
          <Button
            asChild
            size="sm"
            className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
          >
            <Link href="/campaigns/new">
              <Plus className="h-3.5 w-3.5" />
              <span>New Campaign</span>
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredCampaigns.map((c) => (
            <div
              key={c.id}
              className="surface-card p-5 flex flex-col justify-between gap-4 hover:border-foreground/20 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-[16px] font-semibold tracking-tight text-foreground truncate">
                    {c.name}
                  </h2>
                  {c.workspace?.id && c.workspace?.name && (
                    <Link
                      href={`/clients/${c.workspace.id}`}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors block truncate"
                    >
                      {c.workspace.name}
                    </Link>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant="outline" className="rounded-full text-[10px] text-muted-foreground">
                    {c.audienceSource === "VIP_ONLY"
                      ? "VIP"
                      : c.audienceSource === "BOTH"
                      ? "B2B + VIP"
                      : "B2B"}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      c.status === "ACTIVE"
                        ? "rounded-full border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px]"
                        : "rounded-full text-muted-foreground text-[10px]"
                    }
                  >
                    {c.status}
                  </Badge>
                </div>
              </div>

              {/* Nested Soft-Stone Targeting Chips */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="surface-subtle p-3 flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                    <MapPin className="h-3 w-3" />
                    <span>Locations</span>
                  </span>
                  <p className="text-xs font-medium text-foreground truncate">
                    {c.locations.join(", ") || "All"}
                  </p>
                </div>
                <div className="surface-subtle p-3 flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                    <Briefcase className="h-3 w-3" />
                    <span>Sectors</span>
                  </span>
                  <p className="text-xs font-medium text-foreground truncate">
                    {c.industries.join(", ") || "General"}
                  </p>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/leads?campaignId=${c.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span className="font-bold text-foreground tabular-nums">
                      {c._count?.leads || 0}
                    </span>
                    <span>leads</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {c.audienceSource === "VIP_ONLY" ? (
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => handleDispatchVip(c.id)}
                      disabled={dispatchingVip === c.id || !c.workspaceId}
                      className="btn-brand h-8 rounded-full px-3.5 text-[11px] font-semibold"
                    >
                      {dispatchingVip === c.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Zap className="h-3 w-3" />
                      )}
                      <span>{dispatchingVip === c.id ? "Queuing..." : "Queue VIP"}</span>
                    </Button>
                  ) : (
                    <>
                      {c.workspaceId && c.audienceSource === "BOTH" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => handleDispatchVip(c.id)}
                          disabled={dispatchingVip === c.id}
                          className="h-8 rounded-full px-3 bg-background/60 shadow-none text-[11px]"
                        >
                          {dispatchingVip === c.id ? "Queuing..." : "Queue VIP"}
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="xs"
                        onClick={() => handleRunCycle(c.id)}
                        disabled={triggering === c.id || c.status !== "ACTIVE"}
                        className="btn-brand h-8 rounded-full px-3.5 text-[11px] font-semibold"
                      >
                        {triggering === c.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Zap className="h-3 w-3" />
                        )}
                        <span>Run</span>
                      </Button>
                    </>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => toggleStatus(c.id, c.status)}
                    disabled={busyCampaignId === c.id}
                    aria-label={c.status === "ACTIVE" ? "Pause campaign" : "Resume campaign"}
                    className="h-8 w-8 rounded-full bg-background/60 shadow-none"
                  >
                    {c.status === "ACTIVE" ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => router.push(`/campaigns/${c.id}/edit`)}
                    aria-label="Edit campaign"
                    className="h-8 w-8 rounded-full bg-background/60 shadow-none"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </Button>

                  <Sheet>
                    <SheetTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => fetchBrief(c.id)}
                        aria-label="View strategy brief"
                        className="h-8 w-8 rounded-full bg-background/60 shadow-none"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </Button>
                    </SheetTrigger>
                    <SheetContent className="bg-card w-full sm:max-w-md border-l p-6">
                      <SheetHeader className="p-0 pb-4">
                        <SheetTitle className="text-base font-bold">{c.name}</SheetTitle>
                        <SheetDescription className="text-xs">
                          Discovery parameters and AI brief.
                        </SheetDescription>
                      </SheetHeader>
                      <Separator className="mb-4" />
                      <ScrollArea className="h-[calc(100vh-140px)] pr-2">
                        <div className="space-y-4 text-xs">
                          <div className="surface-subtle p-3.5">
                            <span className="font-semibold text-foreground">Sectors</span>
                            <p className="text-muted-foreground mt-1">
                              {c.industries.join(", ") || "General"}
                            </p>
                          </div>
                          <div className="surface-subtle p-3.5">
                            <span className="font-semibold text-foreground">Locations</span>
                            <p className="text-muted-foreground mt-1">
                              {c.locations.join(", ") || "Worldwide"}
                            </p>
                          </div>
                          {loadingBrief === c.id && (
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                          )}
                          {briefs[c.id] && (
                            <div className="surface-subtle p-3.5">
                              <span className="font-semibold text-foreground">Strategy Brief</span>
                              <p className="text-muted-foreground mt-1 leading-relaxed">
                                {briefs[c.id]}
                              </p>
                            </div>
                          )}
                        </div>
                      </ScrollArea>
                    </SheetContent>
                  </Sheet>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleDelete(c.id, c.name)}
                    disabled={busyCampaignId === c.id}
                    aria-label="Delete campaign"
                    className="h-8 w-8 rounded-full bg-background/60 shadow-none hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
