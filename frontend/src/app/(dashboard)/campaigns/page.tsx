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
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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

  const filteredCampaigns = campaigns.filter((campaign) => {
    const query = searchQuery.toLowerCase().trim();
    const searchMatch =
      !query ||
      campaign.name.toLowerCase().includes(query) ||
      (campaign.workspace?.name?.toLowerCase().includes(query) ?? false);
    const statusMatch = statusFilter === "ALL" || campaign.status === statusFilter;
    const workspaceMatch =
      workspaceFilter === "ALL" || campaign.workspaceId === workspaceFilter;
    const audienceMatch =
      audienceFilter === "ALL" || (campaign.audienceSource || "DISCOVERY_ONLY") === audienceFilter;
    return searchMatch && statusMatch && workspaceMatch && audienceMatch;
  });

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Campaigns</h1>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchCampaigns(false)}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button asChild size="sm" className="btn-brand font-semibold">
            <Link href="/campaigns/new">
              <Plus className="h-3.5 w-3.5" />
              <span>New Campaign</span>
            </Link>
          </Button>
        </div>
      </header>

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search campaigns..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-9 text-xs app-glass"
            />
          </div>

          <Select value={workspaceFilter} onValueChange={setWorkspaceFilter}>
            <SelectTrigger className="h-9 w-[160px] text-xs app-glass" aria-label="Filter by client">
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
            <SelectTrigger className="h-9 w-[150px] text-xs app-glass" aria-label="Filter by audience">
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

        <Tabs
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as "ALL" | Campaign["status"])}
        >
          <TabsList className="h-9">
            <TabsTrigger value="ALL" className="text-xs px-3">
              All
            </TabsTrigger>
            <TabsTrigger value="ACTIVE" className="text-xs px-3">
              Active
            </TabsTrigger>
            <TabsTrigger value="PAUSED" className="text-xs px-3">
              Paused
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Campaigns List */}
      <div className="flex flex-col gap-4">
        {loading ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))}
          </div>
        ) : filteredCampaigns.length === 0 ? (
          <Card className="app-glass border shadow-none py-14">
            <CardContent className="flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm font-medium text-foreground">No campaigns found</p>
              <Button asChild size="sm" className="btn-brand font-semibold">
                <Link href="/campaigns/new">
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Campaign</span>
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          filteredCampaigns.map((c) => (
            <Card
              key={c.id}
              className="app-glass border shadow-none py-5 gap-4 hover:border-foreground/25 transition-colors"
            >
              <CardHeader className="px-5 flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base font-semibold text-foreground truncate">
                      {c.name}
                    </CardTitle>
                    <Badge
                      variant={c.status === "ACTIVE" ? "default" : "secondary"}
                      className="text-[10px]"
                    >
                      {c.status}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] text-muted-foreground">
                      {c.audienceSource === "VIP_ONLY"
                        ? "VIP Club"
                        : c.audienceSource === "BOTH"
                        ? "New + VIP"
                        : "New Leads"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {c.workspace?.id && c.workspace?.name ? (
                      <>
                        <Link
                          href={`/clients/${c.workspace.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {c.workspace.name}
                        </Link>
                        {" · "}
                      </>
                    ) : null}
                    {c.industries.join(", ") || "General"} ·{" "}
                    {c.locations.join(", ") || "All Locations"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {c.workspaceId &&
                    (c.audienceSource === "VIP_ONLY" || c.audienceSource === "BOTH") && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleDispatchVip(c.id)}
                        disabled={dispatchingVip === c.id}
                        className="text-xs"
                      >
                        {dispatchingVip === c.id ? "Queuing..." : "Queue VIP"}
                      </Button>
                    )}

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleRunCycle(c.id)}
                    disabled={triggering === c.id || c.status !== "ACTIVE"}
                    className="btn-brand text-xs font-semibold"
                  >
                    {triggering === c.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    <span>Run</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => toggleStatus(c.id, c.status)}
                    disabled={busyCampaignId === c.id}
                    aria-label={c.status === "ACTIVE" ? "Pause campaign" : "Resume campaign"}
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
                      >
                        <Info className="h-3.5 w-3.5" />
                      </Button>
                    </SheetTrigger>
                    <SheetContent className="app-glass w-full sm:max-w-md border-l p-6">
                      <SheetHeader className="p-0 pb-4 border-b border-border">
                        <SheetTitle className="text-base font-semibold">{c.name}</SheetTitle>
                        <SheetDescription className="text-xs">
                          Discovery parameters and brief.
                        </SheetDescription>
                      </SheetHeader>
                      <ScrollArea className="py-4">
                        <div className="space-y-4 text-xs">
                          <div>
                            <span className="font-semibold text-foreground">Sectors</span>
                            <p className="text-muted-foreground mt-1">
                              {c.industries.join(", ") || "General"}
                            </p>
                          </div>
                          <div>
                            <span className="font-semibold text-foreground">Locations</span>
                            <p className="text-muted-foreground mt-1">
                              {c.locations.join(", ") || "Worldwide"}
                            </p>
                          </div>
                          {loadingBrief === c.id && (
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                          )}
                          {briefs[c.id] && (
                            <div>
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
                    className="hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardHeader>

              <Separator />

              <CardFooter className="px-5 flex items-center justify-between text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Leads: <strong className="text-foreground font-semibold">{c._count?.leads || 0}</strong>
                </span>
                <Button asChild variant="ghost" size="xs" className="text-muted-foreground">
                  <Link href={`/leads?campaignId=${c.id}`}>
                    <span>View leads</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
