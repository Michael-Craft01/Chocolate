"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown, ChevronUp, Loader2, Search, Check } from "lucide-react";
import { toast } from "sonner";
import { sameOriginJson } from "@/lib/api";
import {
  CAMPAIGN_PLAYBOOKS,
  hydrateCampaignFromWorkspace,
  type PlaybookAudience,
  type PlaybookBusinessSize,
  type PlaybookTone,
} from "@/lib/playbooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

interface WorkspaceListRow {
  id: string;
  name: string;
  slug: string;
  industry: string;
  countryCode: string;
  isActive: boolean;
  optedInSubscriberCount: number;
  primaryQr?: { publicUrl?: string; code?: string } | null;
  viewerRole?: "ADMIN" | "CLIENT";
}

interface WorkspaceDetailForHydration {
  id: string;
  name: string;
  slug: string;
  industry: string;
  countryCode: string;
  defaultPerkTitle: string | null;
  primaryQr?: { publicUrl?: string; code?: string } | null;
}

interface MicrositeResponse {
  microsite?: {
    tagline?: string | null;
    address?: string | null;
    menuSections?: Array<{ title?: string; items?: Array<{ name?: string; featured?: boolean }> }>;
    events?: Array<{ title?: string; dateLabel?: string | null }>;
  };
}

function audienceBadgeLabel(source: PlaybookAudience) {
  if (source === "VIP_ONLY") return "VIP Club";
  if (source === "BOTH") return "B2B + VIP";
  return "B2B";
}

function NewCampaignLauncher() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedWorkspaceId = searchParams.get("workspaceId") || "";
  const preselectedPlaybookId = searchParams.get("playbook") || "";

  const [workspaces, setWorkspaces] = useState<WorkspaceListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(preselectedWorkspaceId);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [workspaceSearch, setWorkspaceSearch] = useState("");
  const [playbookId, setPlaybookId] = useState(
    CAMPAIGN_PLAYBOOKS.some((p) => p.id === preselectedPlaybookId)
      ? preselectedPlaybookId
      : CAMPAIGN_PLAYBOOKS[0]!.id
  );
  const [audienceOverride, setAudienceOverride] = useState<PlaybookAudience | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<WorkspaceDetailForHydration | null>(null);
  const [selectedMicrosite, setSelectedMicrosite] = useState<MicrositeResponse["microsite"] | null>(
    null
  );

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customLocations, setCustomLocations] = useState("");
  const [customIndustries, setCustomIndustries] = useState("");
  const [customProductName, setCustomProductName] = useState("");
  const [customProductDescription, setCustomProductDescription] = useState("");
  const [customPainPoints, setCustomPainPoints] = useState("");
  const [customSenderName, setCustomSenderName] = useState("");
  const [customSenderRole, setCustomSenderRole] = useState("");
  const [customTone, setCustomTone] = useState<PlaybookTone | "">("");
  const [customSize, setCustomSize] = useState<PlaybookBusinessSize | "">("");
  const [customCtaLink, setCustomCtaLink] = useState("");

  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    let active = true;
    sameOriginJson<WorkspaceListRow[]>("/api/workspaces/mine")
      .then((rows) => {
        if (!active) return;
        const activeRows = (Array.isArray(rows) ? rows : []).filter((r) => r.isActive);
        setWorkspaces(activeRows);
        setIsAdmin(rows[0]?.viewerRole === "ADMIN");
        if (preselectedWorkspaceId && activeRows.some((r) => r.id === preselectedWorkspaceId)) {
          setSelectedWorkspaceId(preselectedWorkspaceId);
        } else if (activeRows.length === 1) {
          setSelectedWorkspaceId(activeRows[0]!.id);
        }
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : "Failed to load clients.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [preselectedWorkspaceId]);

  useEffect(() => {
    if (bulkMode || !selectedWorkspaceId) {
      setSelectedDetail(null);
      setSelectedMicrosite(null);
      return;
    }
    let active = true;
    Promise.all([
      sameOriginJson<WorkspaceDetailForHydration>(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}`
      ),
      sameOriginJson<MicrositeResponse>(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/microsite`
      ).catch(() => ({ microsite: null })),
    ])
      .then(([detail, ms]) => {
        if (!active) return;
        setSelectedDetail(detail);
        setSelectedMicrosite(ms.microsite ?? null);
      })
      .catch(() => {
        if (!active) return;
        setSelectedDetail(null);
        setSelectedMicrosite(null);
      });
    return () => {
      active = false;
    };
  }, [bulkMode, selectedWorkspaceId]);

  const activePlaybook =
    CAMPAIGN_PLAYBOOKS.find((p) => p.id === playbookId) ?? CAMPAIGN_PLAYBOOKS[0]!;
  const effectiveAudience = audienceOverride ?? activePlaybook.defaultAudience;

  const filteredWorkspaces = useMemo(() => {
    const q = workspaceSearch.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        ws.slug.toLowerCase().includes(q) ||
        ws.industry.toLowerCase().includes(q)
    );
  }, [workspaces, workspaceSearch]);

  const selectedSummaryRow = workspaces.find((w) => w.id === selectedWorkspaceId) ?? null;

  const previewPayload = useMemo(() => {
    if (bulkMode || !selectedSummaryRow) return null;
    return hydrateCampaignFromWorkspace(
      activePlaybook.id,
      {
        id: selectedSummaryRow.id,
        name: selectedDetail?.name || selectedSummaryRow.name,
        slug: selectedDetail?.slug || selectedSummaryRow.slug,
        industry: selectedDetail?.industry || selectedSummaryRow.industry,
        countryCode: selectedDetail?.countryCode || selectedSummaryRow.countryCode,
        defaultPerkTitle: selectedDetail?.defaultPerkTitle ?? null,
        primaryQrUrl:
          selectedDetail?.primaryQr?.publicUrl || selectedSummaryRow.primaryQr?.publicUrl || null,
        microsite: selectedMicrosite,
      },
      {
        ...(customName.trim() ? { name: customName.trim() } : {}),
        audienceSource: effectiveAudience,
        ...(customLocations.trim()
          ? { locations: customLocations.split(",").map((s) => s.trim()).filter(Boolean) }
          : {}),
        ...(customIndustries.trim()
          ? { industries: customIndustries.split(",").map((s) => s.trim()).filter(Boolean) }
          : {}),
        ...(customProductName.trim() ? { productName: customProductName.trim() } : {}),
        ...(customProductDescription.trim()
          ? { productDescription: customProductDescription.trim() }
          : {}),
        ...(customPainPoints.trim() ? { targetPainPoints: customPainPoints.trim() } : {}),
        ...(customSenderName.trim() ? { senderName: customSenderName.trim() } : {}),
        ...(customSenderRole.trim() ? { senderRole: customSenderRole.trim() } : {}),
        ...(customTone ? { outreachTone: customTone } : {}),
        ...(customSize ? { targetBusinessSize: customSize } : {}),
        ...(customCtaLink.trim() ? { ctaLink: customCtaLink.trim() } : {}),
      }
    );
  }, [
    bulkMode,
    selectedSummaryRow,
    selectedDetail,
    selectedMicrosite,
    activePlaybook.id,
    effectiveAudience,
    customName,
    customLocations,
    customIndustries,
    customProductName,
    customProductDescription,
    customPainPoints,
    customSenderName,
    customSenderRole,
    customTone,
    customSize,
    customCtaLink,
  ]);

  const toggleBulkId = (id: string) => {
    setBulkSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleLaunch = async () => {
    const parsedLocations = customLocations.split(",").map((s) => s.trim()).filter(Boolean);
    const parsedIndustries = customIndustries.split(",").map((s) => s.trim()).filter(Boolean);

    const overrides: Record<string, unknown> = {
      ...(parsedLocations.length > 0 ? { locations: parsedLocations } : {}),
      ...(parsedIndustries.length > 0 ? { industries: parsedIndustries } : {}),
      ...(customProductName.trim() ? { productName: customProductName.trim() } : {}),
      ...(customProductDescription.trim()
        ? { productDescription: customProductDescription.trim() }
        : {}),
      ...(customPainPoints.trim() ? { targetPainPoints: customPainPoints.trim() } : {}),
      ...(customSenderName.trim() ? { senderName: customSenderName.trim() } : {}),
      ...(customSenderRole.trim() ? { senderRole: customSenderRole.trim() } : {}),
      ...(customTone ? { outreachTone: customTone } : {}),
      ...(customSize ? { targetBusinessSize: customSize } : {}),
    };

    setLaunching(true);
    try {
      if (bulkMode) {
        if (bulkSelectedIds.length === 0) {
          toast.error("Select at least one client.");
          return;
        }
        const res = await sameOriginJson<{ createdCount: number; skippedCount: number }>(
          "/api/campaigns/bulk",
          {
            method: "POST",
            body: JSON.stringify({
              workspaceIds: bulkSelectedIds,
              playbookId: activePlaybook.id,
              audienceSource: effectiveAudience,
              overrides,
              skipExisting: true,
            }),
          }
        );
        const skippedMsg = res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : "";
        toast.success(`Launched ${res.createdCount} campaign(s)${skippedMsg}.`);
        router.push("/campaigns");
      } else {
        if (!selectedWorkspaceId) {
          toast.error("Select a client first.");
          return;
        }
        await sameOriginJson("/api/campaigns", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: selectedWorkspaceId,
            playbookId: activePlaybook.id,
            audienceSource: effectiveAudience,
            ...(customName.trim() ? { name: customName.trim() } : {}),
            ...(customCtaLink.trim() ? { ctaLink: customCtaLink.trim() } : {}),
            ...overrides,
          }),
        });
        toast.success("Campaign launched.");
        router.push(preselectedWorkspaceId ? `/clients/${selectedWorkspaceId}` : "/campaigns");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to launch campaign.");
    } finally {
      setLaunching(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 font-sans max-w-4xl mx-auto">
      <header className="flex flex-col gap-3 border-b border-border/60 pb-5">
        <Button asChild variant="ghost" size="xs" className="w-fit px-2 text-muted-foreground">
          <Link href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}>
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </Link>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Launch Campaign</h1>
      </header>

      {workspaces.length === 0 ? (
        <Card className="app-glass border shadow-none py-14">
          <CardContent className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-semibold text-foreground">No active clients</p>
            <Button asChild size="sm" className="btn-brand font-semibold">
              <Link href="/clients">Go to Clients</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Step 1 */}
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-row items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-sm font-semibold">1. Client</CardTitle>
              {isAdmin && workspaces.length > 1 && (
                <Tabs
                  value={bulkMode ? "bulk" : "single"}
                  onValueChange={(v) => setBulkMode(v === "bulk")}
                >
                  <TabsList className="h-8">
                    <TabsTrigger value="single" className="text-xs px-3">
                      Single
                    </TabsTrigger>
                    <TabsTrigger value="bulk" className="text-xs px-3">
                      Bulk
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
            </CardHeader>
            <Separator />
            <CardContent className="px-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    type="search"
                    value={workspaceSearch}
                    onChange={(e) => setWorkspaceSearch(e.target.value)}
                    placeholder="Search clients..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>
                {bulkMode && (
                  <div className="flex items-center gap-2 text-xs">
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setBulkSelectedIds(filteredWorkspaces.map((w) => w.id))}
                    >
                      Select all ({filteredWorkspaces.length})
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setBulkSelectedIds([])}
                    >
                      Clear
                    </Button>
                    <Badge variant="secondary" className="tabular-nums">
                      {bulkSelectedIds.length}
                    </Badge>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                {filteredWorkspaces.map((ws) => {
                  const selected = bulkMode
                    ? bulkSelectedIds.includes(ws.id)
                    : selectedWorkspaceId === ws.id;
                  return (
                    <Button
                      key={ws.id}
                      type="button"
                      variant="outline"
                      onClick={() => (bulkMode ? toggleBulkId(ws.id) : setSelectedWorkspaceId(ws.id))}
                      className={`h-auto py-2.5 px-3 justify-between text-left ${
                        selected ? "border-primary bg-primary/5" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-semibold block truncate">{ws.name}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {ws.countryCode} · {ws.optedInSubscriberCount} VIPs
                        </span>
                      </div>
                      {selected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </Button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Step 2 */}
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-sm font-semibold">2. Playbook</CardTitle>
              <Tabs
                value={effectiveAudience}
                onValueChange={(v) => setAudienceOverride(v as PlaybookAudience)}
              >
                <TabsList className="h-8">
                  <TabsTrigger value="DISCOVERY_ONLY" className="text-xs px-3">
                    B2B
                  </TabsTrigger>
                  <TabsTrigger value="VIP_ONLY" className="text-xs px-3">
                    VIP
                  </TabsTrigger>
                  <TabsTrigger value="BOTH" className="text-xs px-3">
                    Both
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </CardHeader>
            <Separator />
            <CardContent className="px-5 grid grid-cols-1 md:grid-cols-2 gap-3">
              {CAMPAIGN_PLAYBOOKS.map((pb) => {
                const selected = pb.id === playbookId;
                return (
                  <button
                    key={pb.id}
                    type="button"
                    onClick={() => {
                      setPlaybookId(pb.id);
                      setAudienceOverride(null);
                    }}
                    className={`rounded-lg border p-4 text-left transition-colors cursor-pointer space-y-1.5 ${
                      selected
                        ? "border-primary bg-primary/5"
                        : "border-border/70 bg-background/50 hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{pb.title}</span>
                      <Badge variant="secondary" className="text-[10px] shrink-0">
                        {audienceBadgeLabel(pb.defaultAudience)}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                      {pb.shortDescription}
                    </p>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Step 3 */}
          <Card className="app-glass border shadow-none py-5 gap-4">
            <CardHeader className="px-5 flex-row items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-sm font-semibold">3. Review</CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCustomizeOpen((prev) => !prev)}
              >
                <span>Customize</span>
                {customizeOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </Button>
            </CardHeader>
            <Separator />
            <CardContent className="px-5 flex flex-col gap-4">
              {previewPayload && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-border/60 bg-background/50 p-4 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Name</span>
                    <span className="font-semibold text-foreground">{previewPayload.name}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Audience</span>
                    <span className="font-semibold text-foreground">
                      {audienceBadgeLabel(previewPayload.audienceSource)}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Locations</span>
                    <span className="font-medium text-foreground">
                      {previewPayload.locations.join(", ")}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Sectors</span>
                    <span className="font-medium text-foreground">
                      {previewPayload.industries.join(", ")}
                    </span>
                  </div>
                </div>
              )}

              {customizeOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {!bulkMode && (
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">Campaign Name</Label>
                      <Input
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder={previewPayload?.name || "Auto-generated"}
                      />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Locations</Label>
                    <Input
                      value={customLocations}
                      onChange={(e) => setCustomLocations(e.target.value)}
                      placeholder={previewPayload?.locations.join(", ") || "Harare"}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Industries</Label>
                    <Input
                      value={customIndustries}
                      onChange={(e) => setCustomIndustries(e.target.value)}
                      placeholder={activePlaybook.defaultIndustries.join(", ")}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Offer Name</Label>
                    <Input
                      value={customProductName}
                      onChange={(e) => setCustomProductName(e.target.value)}
                      placeholder={activePlaybook.defaultProductName}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Offer Description</Label>
                    <Textarea
                      rows={2}
                      value={customProductDescription}
                      onChange={(e) => setCustomProductDescription(e.target.value)}
                      placeholder="Optional override"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Pain Points</Label>
                    <Textarea
                      rows={2}
                      value={customPainPoints}
                      onChange={(e) => setCustomPainPoints(e.target.value)}
                      placeholder={activePlaybook.defaultTargetPainPoints}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Sender Name</Label>
                    <Input
                      value={customSenderName}
                      onChange={(e) => setCustomSenderName(e.target.value)}
                      placeholder={previewPayload?.senderName || "Team"}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Sender Role</Label>
                    <Input
                      value={customSenderRole}
                      onChange={(e) => setCustomSenderRole(e.target.value)}
                      placeholder="Hospitality & Bookings"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Tone</Label>
                    <Select
                      value={customTone || "default"}
                      onValueChange={(v) => setCustomTone(v === "default" ? "" : (v as PlaybookTone))}
                    >
                      <SelectTrigger className="w-full h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">Default ({activePlaybook.defaultTone})</SelectItem>
                        <SelectItem value="PROFESSIONAL">Professional</SelectItem>
                        <SelectItem value="DIRECT">Direct</SelectItem>
                        <SelectItem value="FRIENDLY">Friendly</SelectItem>
                        <SelectItem value="EDUCATIONAL">Educational</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Size</Label>
                    <Select
                      value={customSize || "default"}
                      onValueChange={(v) =>
                        setCustomSize(v === "default" ? "" : (v as PlaybookBusinessSize))
                      }
                    >
                      <SelectTrigger className="w-full h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">
                          Default ({activePlaybook.defaultBusinessSize})
                        </SelectItem>
                        <SelectItem value="ANY">Any</SelectItem>
                        <SelectItem value="SMALL">Small</SelectItem>
                        <SelectItem value="MEDIUM">Medium</SelectItem>
                        <SelectItem value="LARGE">Large</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {!bulkMode && (
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">CTA Link</Label>
                      <Input
                        type="url"
                        value={customCtaLink}
                        onChange={(e) => setCustomCtaLink(e.target.value)}
                        placeholder={previewPayload?.ctaLink || "https://..."}
                      />
                    </div>
                  )}
                </div>
              )}
            </CardContent>
            <Separator />
            <CardFooter className="px-5 flex items-center justify-end gap-2">
              <Button asChild variant="outline" size="sm">
                <Link
                  href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}
                >
                  Cancel
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleLaunch}
                disabled={
                  launching || (bulkMode ? bulkSelectedIds.length === 0 : !selectedWorkspaceId)
                }
                className="btn-brand font-semibold"
              >
                {launching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {bulkMode
                    ? `Launch (${bulkSelectedIds.length})`
                    : "Launch Campaign"}
                </span>
              </Button>
            </CardFooter>
          </Card>
        </>
      )}
    </div>
  );
}

export default function NewCampaignPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <NewCampaignLauncher />
    </Suspense>
  );
}
