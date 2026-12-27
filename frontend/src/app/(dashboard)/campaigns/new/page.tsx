"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  Check,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { sameOriginJson } from "@/lib/api";
import {
  CAMPAIGN_PLAYBOOKS,
  extractFeaturedDishNames,
  hydrateCampaignFromWorkspace,
  type PlaybookAudience,
  type PlaybookBusinessSize,
  type PlaybookTone,
} from "@/lib/playbooks";
import {
  composeCampaignOfferCopy,
  renderVipCampaignMessage,
  splitCampaignOfferCopy,
} from "@/lib/campaignMessages";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
      : "custom"
  );
  const [audienceOverride, setAudienceOverride] = useState<PlaybookAudience | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [aiWriting, setAiWriting] = useState(false);
  const [aiWritingVip, setAiWritingVip] = useState(false);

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
  const [customVipMessage, setCustomVipMessage] = useState("");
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
        primaryQrUrl: null,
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
        ...(composeCampaignOfferCopy({
          audienceSource: effectiveAudience,
          b2bOffer: customProductDescription,
          vipMessage: customVipMessage,
        })
          ? {
              productDescription: composeCampaignOfferCopy({
                audienceSource: effectiveAudience,
                b2bOffer: customProductDescription,
                vipMessage: customVipMessage,
              }),
            }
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
    customVipMessage,
    customPainPoints,
    customSenderName,
    customSenderRole,
    customTone,
    customSize,
    customCtaLink,
  ]);

  const sampleVipPreview = useMemo(() => {
    if (bulkMode || !selectedSummaryRow || effectiveAudience === "DISCOVERY_ONLY") return "";
    const venueName = selectedDetail?.name || selectedSummaryRow.name;
    const featured = extractFeaturedDishNames(selectedMicrosite?.menuSections, 1);
    const hydratedSplit = splitCampaignOfferCopy(previewPayload?.productDescription);
    const effectiveVipDraft =
      customVipMessage.trim() || hydratedSplit.vipMessage || hydratedSplit.b2bOffer;

    return renderVipCampaignMessage({
      guestName: "Michael",
      venueName,
      favoriteDishes: featured,
      vipMessage: effectiveVipDraft,
      fallbackOfferTitle: customProductName.trim() || previewPayload?.productName,
      includeOptOut: false,
    });
  }, [
    bulkMode,
    selectedSummaryRow,
    selectedDetail,
    selectedMicrosite,
    effectiveAudience,
    customVipMessage,
    customProductName,
    previewPayload,
  ]);

  const toggleBulkId = (id: string) => {
    setBulkSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const applyTemplatePreset = (presetId: string) => {
    const preset = CAMPAIGN_PLAYBOOKS.find((p) => p.id === presetId);
    if (!preset) return;
    setPlaybookId(preset.id);
    setAudienceOverride(null);
    setCustomProductName(preset.defaultProductName);
    setCustomIndustries(preset.defaultIndustries.join(", "));
    setCustomPainPoints(preset.defaultTargetPainPoints);

    if (!bulkMode && selectedSummaryRow) {
      const hydrated = hydrateCampaignFromWorkspace(preset.id, {
        id: selectedSummaryRow.id,
        name: selectedDetail?.name || selectedSummaryRow.name,
        slug: selectedDetail?.slug || selectedSummaryRow.slug,
        industry: selectedDetail?.industry || selectedSummaryRow.industry,
        countryCode: selectedDetail?.countryCode || selectedSummaryRow.countryCode,
        defaultPerkTitle: selectedDetail?.defaultPerkTitle ?? null,
        primaryQrUrl: null,
        microsite: selectedMicrosite,
      });
      if (preset.defaultAudience === "VIP_ONLY") {
        setCustomVipMessage(hydrated.productDescription);
        setCustomProductDescription("");
      } else if (preset.defaultAudience === "BOTH") {
        setCustomProductDescription(hydrated.productDescription);
        setCustomVipMessage(
          `Hi {{name}}, ${selectedDetail?.name || selectedSummaryRow.name} has ${preset.defaultProductName.toLowerCase()} on now. Hope to see you!`
        );
      } else {
        setCustomProductDescription(hydrated.productDescription);
        setCustomVipMessage("");
      }
    } else {
      setCustomProductDescription("");
      setCustomVipMessage("");
    }
    setTemplatesOpen(false);
  };

  const handleAiWriteOffer = async () => {
    const venueName = bulkMode
      ? workspaces.find((w) => bulkSelectedIds.includes(w.id))?.name || "Our Venue"
      : selectedDetail?.name || selectedSummaryRow?.name || "";

    if (!venueName) {
      toast.error("Select a client first so AI can tailor the offer.");
      return;
    }

    const title = customProductName.trim() || customName.trim();
    const draft = customProductDescription.trim();
    if (!title && !draft) {
      toast.error("Enter a B2B offer title or rough details first.");
      return;
    }

    setAiWriting(true);
    try {
      const res = await sameOriginJson<{ text?: string }>("/api/ai/venue-copy", {
        method: "POST",
        body: JSON.stringify({
          kind: "campaign_offer",
          venueName,
          title: title || undefined,
          draft: draft || undefined,
          audience: "DISCOVERY_ONLY",
          tone: customTone || undefined,
        }),
      });
      if (res.text) {
        setCustomProductDescription(res.text);
        toast.success("B2B invite polished with AI.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI write failed.");
    } finally {
      setAiWriting(false);
    }
  };

  const handleAiWriteVipMessage = async () => {
    const venueName = bulkMode
      ? workspaces.find((w) => bulkSelectedIds.includes(w.id))?.name || "Our Venue"
      : selectedDetail?.name || selectedSummaryRow?.name || "";

    if (!venueName) {
      toast.error("Select a client first so AI can tailor the VIP invite.");
      return;
    }

    const title = customProductName.trim() || customName.trim();
    const draft = customVipMessage.trim();
    if (!title && !draft) {
      toast.error("Enter what the VIP campaign is about or a rough draft first.");
      return;
    }

    setAiWritingVip(true);
    try {
      const res = await sameOriginJson<{ text?: string }>("/api/ai/venue-copy", {
        method: "POST",
        body: JSON.stringify({
          kind: "vip_campaign_message",
          venueName,
          title: title || undefined,
          draft: draft || undefined,
          audience: "VIP_ONLY",
          tone: "FRIENDLY",
        }),
      });
      if (res.text) {
        setCustomVipMessage(res.text);
        toast.success("VIP return invite polished with AI.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI write failed.");
    } finally {
      setAiWritingVip(false);
    }
  };

  const handleLaunch = async () => {
    const parsedLocations = customLocations.split(",").map((s) => s.trim()).filter(Boolean);
    const parsedIndustries = customIndustries.split(",").map((s) => s.trim()).filter(Boolean);
    const composedOffer = composeCampaignOfferCopy({
      audienceSource: effectiveAudience,
      b2bOffer: customProductDescription,
      vipMessage: customVipMessage,
    });

    const overrides: Record<string, unknown> = {
      ...(effectiveAudience !== "VIP_ONLY" && parsedLocations.length > 0
        ? { locations: parsedLocations }
        : {}),
      ...(effectiveAudience !== "VIP_ONLY" && parsedIndustries.length > 0
        ? { industries: parsedIndustries }
        : {}),
      ...(customProductName.trim() ? { productName: customProductName.trim() } : {}),
      ...(composedOffer ? { productDescription: composedOffer } : {}),
      ...(effectiveAudience !== "VIP_ONLY" && customPainPoints.trim()
        ? { targetPainPoints: customPainPoints.trim() }
        : {}),
      ...(customSenderName.trim() ? { senderName: customSenderName.trim() } : {}),
      ...(customSenderRole.trim() ? { senderRole: customSenderRole.trim() } : {}),
      ...(customTone ? { outreachTone: customTone } : {}),
      ...(effectiveAudience !== "VIP_ONLY" && customSize
        ? { targetBusinessSize: customSize }
        : {}),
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
        const created = await sameOriginJson<{ id?: string }>("/api/campaigns", {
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

        if (effectiveAudience === "VIP_ONLY" && created?.id) {
          try {
            const vipRes = await sameOriginJson<{
              queuedCount?: number;
              pendingApprovalCount?: number;
            }>(`/api/campaigns/${encodeURIComponent(created.id)}/dispatch-vip`, {
              method: "POST",
            });
            const queued = vipRes.queuedCount ?? 0;
            const pending = vipRes.pendingApprovalCount ?? 0;
            if (queued > 0 || pending > 0) {
              toast.success(
                `VIP campaign launched. Queued ${queued}${pending > 0 ? `, ${pending} pending approval` : ""}.`
              );
            } else {
              toast.success("Campaign launched. Add opted-in VIPs to queue messages.");
            }
          } catch (vipErr) {
            toast.success("VIP campaign launched.");
            toast.error(
              vipErr instanceof Error
                ? `Auto-queue skipped: ${vipErr.message}`
                : "Could not auto-queue VIP subscribers yet."
            );
          }
        } else if (effectiveAudience === "BOTH") {
          toast.success(
            "Dual-track campaign launched. Click Queue VIP on Campaigns to send warm invites to VIP diners."
          );
        } else {
          toast.success("Campaign launched.");
        }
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
    <div className="flex flex-col gap-6 font-sans">
      {/* Header */}
      <header className="flex flex-col gap-2">
        <Link
          href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 w-fit transition-colors"
        >
          <ArrowLeft className="h-3 w-3" />
          <span>{preselectedWorkspaceId ? "Client Hub" : "Campaigns"}</span>
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-[28px] font-bold tracking-[-0.03em] text-foreground">
            Launch Campaign
          </h1>
          <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background text-[10px] font-bold">
              1
            </span>
            <span>Client</span>
            <span className="w-6 h-px bg-border" />
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background text-[10px] font-bold">
              2
            </span>
            <span>Offer</span>
            <span className="w-6 h-px bg-border" />
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EA580C] text-white text-[10px] font-bold">
              3
            </span>
            <span className="text-foreground font-medium">Launch</span>
          </div>
        </div>
      </header>

      {workspaces.length === 0 ? (
        <div className="surface-card py-16 flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-foreground">No active clients</p>
          <Button asChild size="sm" className="rounded-full bg-foreground text-background px-5">
            <Link href="/clients">Go to Clients</Link>
          </Button>
        </div>
      ) : (
        /* 2-Column Purchase Order Stepper Layout (Img 8 inspired) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Form Steps */}
          <div className="lg:col-span-8 flex flex-col gap-5">
            {/* Step 1: Select Client */}
            <section className="surface-card p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background text-[11px] font-bold">
                    1
                  </span>
                  <h2 className="text-[15px] font-semibold text-foreground">Select Client</h2>
                </div>
                {isAdmin && workspaces.length > 1 && (
                  <Tabs
                    value={bulkMode ? "bulk" : "single"}
                    onValueChange={(v) => setBulkMode(v === "bulk")}
                  >
                    <TabsList className="h-8 rounded-full p-0.5">
                      <TabsTrigger value="single" className="rounded-full px-3 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
                        Single
                      </TabsTrigger>
                      <TabsTrigger value="bulk" className="rounded-full px-3 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
                        Bulk
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    type="search"
                    value={workspaceSearch}
                    onChange={(e) => setWorkspaceSearch(e.target.value)}
                    placeholder="Search clients..."
                    className="h-9 rounded-full pl-9 text-xs bg-background/60 shadow-none"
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
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setBulkSelectedIds([])}
                    >
                      Clear
                    </Button>
                    <Badge variant="secondary" className="rounded-full tabular-nums">
                      {bulkSelectedIds.length}
                    </Badge>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1 custom-scrollbar">
                {filteredWorkspaces.map((ws) => {
                  const selected = bulkMode
                    ? bulkSelectedIds.includes(ws.id)
                    : selectedWorkspaceId === ws.id;
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => (bulkMode ? toggleBulkId(ws.id) : setSelectedWorkspaceId(ws.id))}
                      className={`rounded-xl p-3 text-left transition-all cursor-pointer border-2 ${
                        selected
                          ? "border-foreground bg-card shadow-sm"
                          : "border-border/60 bg-background/40 hover:border-foreground/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {ws.name}
                        </span>
                        {selected && (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground tabular-nums block mt-1">
                        {ws.countryCode} · {ws.optedInSubscriberCount} VIPs
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Step 2: Audience & Offer */}
            <section className="surface-card p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background text-[11px] font-bold">
                    2
                  </span>
                  <h2 className="text-[15px] font-semibold text-foreground">Audience &amp; Offer</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tabs
                    value={effectiveAudience}
                    onValueChange={(v) => setAudienceOverride(v as PlaybookAudience)}
                  >
                    <TabsList className="h-8 rounded-full p-0.5">
                      <TabsTrigger value="DISCOVERY_ONLY" className="rounded-full px-3 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
                        B2B
                      </TabsTrigger>
                      <TabsTrigger value="VIP_ONLY" className="rounded-full px-3 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
                        VIP
                      </TabsTrigger>
                      <TabsTrigger value="BOTH" className="rounded-full px-3 text-xs data-[state=active]:bg-foreground data-[state=active]:text-background">
                        Both
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setTemplatesOpen((prev) => !prev)}
                    className="h-8 rounded-full px-3 shadow-none text-xs"
                  >
                    <span>Templates</span>
                    {templatesOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed -mt-1">
                {effectiveAudience === "VIP_ONLY"
                  ? "Warm return invite to opted-in VIP diners we already know (personalized with their name & favourite dishes)."
                  : effectiveAudience === "BOTH"
                    ? "Dual-track push: B2B cold invite for new local businesses + separate warm return invite for VIP diners."
                    : "Cold, personalized invitations to newly discovered local businesses via the B2B sales pipeline."}
              </p>

              {templatesOpen && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pb-1">
                  {CAMPAIGN_PLAYBOOKS.map((pb) => {
                    const selected = pb.id === playbookId;
                    return (
                      <button
                        key={pb.id}
                        type="button"
                        onClick={() => applyTemplatePreset(pb.id)}
                        className={`rounded-xl p-3.5 text-left transition-all cursor-pointer border-2 space-y-1 ${
                          selected
                            ? "border-foreground bg-card shadow-sm"
                            : "border-border/60 bg-background/40 hover:border-foreground/30"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">{pb.title}</span>
                          <Badge variant="secondary" className="rounded-full text-[10px] shrink-0">
                            {audienceBadgeLabel(pb.defaultAudience)}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">
                          {pb.shortDescription}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {!bulkMode && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Campaign Name</Label>
                    <Input
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder={previewPayload?.name || "Auto-generated"}
                      className="rounded-xl bg-background/60 shadow-none"
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label className="text-xs text-muted-foreground">
                    {effectiveAudience === "VIP_ONLY"
                      ? "What's This Campaign About?"
                      : effectiveAudience === "BOTH"
                        ? "Campaign Offer Title"
                        : "B2B Offer Title"}
                  </Label>
                  <Input
                    value={customProductName}
                    onChange={(e) => setCustomProductName(e.target.value)}
                    placeholder={
                      effectiveAudience === "VIP_ONLY"
                        ? "e.g. Live Jazz & Lamb Chops Tonight"
                        : "e.g. Friday Grill & Platter Special"
                    }
                    className="rounded-xl bg-background/60 shadow-none"
                  />
                </div>

                {effectiveAudience !== "VIP_ONLY" && (
                  <>
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs text-muted-foreground">
                          {effectiveAudience === "BOTH"
                            ? "1) B2B Cold Invite (New Businesses)"
                            : "B2B Cold Invite / Offer Details"}
                        </Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={aiWriting}
                          onClick={handleAiWriteOffer}
                          className="h-7 rounded-full px-3 text-[11px] shadow-none"
                        >
                          {aiWriting ? (
                            <Loader2 className="h-3 w-3 animate-spin text-primary" />
                          ) : (
                            <Sparkles className="h-3 w-3 text-primary" />
                          )}
                          <span>{aiWriting ? "Writing..." : "AI Write"}</span>
                        </Button>
                      </div>
                      <Textarea
                        rows={3}
                        value={customProductDescription}
                        onChange={(e) => setCustomProductDescription(e.target.value)}
                        placeholder="Describe what you're pitching to nearby offices, banks, hotels, or teams via the B2B sales pipeline."
                        className="rounded-xl bg-background/60 shadow-none"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Locations</Label>
                      <Input
                        value={customLocations}
                        onChange={(e) => setCustomLocations(e.target.value)}
                        placeholder={previewPayload?.locations.join(", ") || "Harare"}
                        className="rounded-xl bg-background/60 shadow-none"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Target Industries</Label>
                      <Input
                        value={customIndustries}
                        onChange={(e) => setCustomIndustries(e.target.value)}
                        placeholder={activePlaybook.defaultIndustries.join(", ")}
                        className="rounded-xl bg-background/60 shadow-none"
                      />
                    </div>
                  </>
                )}

                {effectiveAudience !== "DISCOVERY_ONLY" && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs text-muted-foreground">
                        {effectiveAudience === "BOTH"
                          ? "2) VIP Warm Return Invite (Known VIP Diners)"
                          : "VIP Return Message"}
                      </Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={aiWritingVip}
                        onClick={handleAiWriteVipMessage}
                        className="h-7 rounded-full px-3 text-[11px] shadow-none"
                      >
                        {aiWritingVip ? (
                          <Loader2 className="h-3 w-3 animate-spin text-primary" />
                        ) : (
                          <Sparkles className="h-3 w-3 text-primary" />
                        )}
                        <span>{aiWritingVip ? "Writing..." : "AI Write"}</span>
                      </Button>
                    </div>
                    <Textarea
                      rows={3}
                      value={customVipMessage}
                      onChange={(e) => setCustomVipMessage(e.target.value)}
                      placeholder="e.g. Hi {{name}}, come in again today at Pablo'z — we have slow-roasted lamb & live jazz tonight. Hope to see you!"
                      className="rounded-xl bg-background/60 shadow-none"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Step 3: Optional Settings */}
            <section className="surface-card p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-muted text-foreground text-[11px] font-bold">
                    3
                  </span>
                  <h2 className="text-[15px] font-semibold text-foreground">Optional Settings</h2>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCustomizeOpen((prev) => !prev)}
                  className="rounded-full px-3.5 shadow-none text-xs"
                >
                  <span>{customizeOpen ? "Hide" : "Customize"}</span>
                  {customizeOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>

              {customizeOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {effectiveAudience !== "VIP_ONLY" && (
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">Pain Points</Label>
                      <Textarea
                        rows={2}
                        value={customPainPoints}
                        onChange={(e) => setCustomPainPoints(e.target.value)}
                        placeholder={activePlaybook.defaultTargetPainPoints}
                        className="rounded-xl bg-background/60 shadow-none"
                      />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Sender Name</Label>
                    <Input
                      value={customSenderName}
                      onChange={(e) => setCustomSenderName(e.target.value)}
                      placeholder={previewPayload?.senderName || "Team"}
                      className="rounded-xl bg-background/60 shadow-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Sender Role</Label>
                    <Input
                      value={customSenderRole}
                      onChange={(e) => setCustomSenderRole(e.target.value)}
                      placeholder="Hospitality & Bookings"
                      className="rounded-xl bg-background/60 shadow-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Tone</Label>
                    <Select
                      value={customTone || "default"}
                      onValueChange={(v) => setCustomTone(v === "default" ? "" : (v as PlaybookTone))}
                    >
                      <SelectTrigger className="w-full h-9 rounded-xl bg-background/60 shadow-none">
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
                  {effectiveAudience !== "VIP_ONLY" && (
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Size</Label>
                      <Select
                        value={customSize || "default"}
                        onValueChange={(v) =>
                          setCustomSize(v === "default" ? "" : (v as PlaybookBusinessSize))
                        }
                      >
                        <SelectTrigger className="w-full h-9 rounded-xl bg-background/60 shadow-none">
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
                  )}
                  {!bulkMode && (
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">CTA Link</Label>
                      <Input
                        type="url"
                        value={customCtaLink}
                        onChange={(e) => setCustomCtaLink(e.target.value)}
                        placeholder="Optional external URL (https://...)"
                        className="rounded-xl bg-background/60 shadow-none"
                      />
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Right Sticky Live Summary Sidebar (Purchase Order Img 8 style) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 surface-card p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-foreground">Summary</h2>
              <Badge variant="outline" className="rounded-full text-[10px]">
                {audienceBadgeLabel(effectiveAudience)}
              </Badge>
            </div>

            <Separator />

            {bulkMode ? (
              <div className="flex flex-col gap-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Preset</span>
                  <span className="font-semibold text-foreground">{activePlaybook.title}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Selected Clients</span>
                  <span className="font-bold tabular-nums text-foreground">
                    {bulkSelectedIds.length}
                  </span>
                </div>
              </div>
            ) : previewPayload ? (
              <div className="flex flex-col gap-3.5 text-xs">
                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted-foreground block">Campaign Name</span>
                  <p className="font-semibold text-foreground text-sm">{previewPayload.name}</p>
                </div>
                {effectiveAudience !== "VIP_ONLY" && (
                  <>
                    <div className="space-y-0.5">
                      <span className="text-[11px] text-muted-foreground block">Locations</span>
                      <p className="font-medium text-foreground">{previewPayload.locations.join(", ")}</p>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[11px] text-muted-foreground block">Sectors</span>
                      <p className="font-medium text-foreground">{previewPayload.industries.join(", ")}</p>
                    </div>
                  </>
                )}
                {effectiveAudience !== "DISCOVERY_ONLY" && (
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-muted-foreground block">VIP Audience</span>
                    <p className="font-medium text-foreground tabular-nums">
                      {selectedSummaryRow?.optedInSubscriberCount ?? 0} opted-in VIPs
                    </p>
                  </div>
                )}
                {effectiveAudience !== "VIP_ONLY" && (
                  <div className="surface-subtle p-3 space-y-1">
                    <span className="text-[10.5px] font-medium text-muted-foreground block">
                      B2B Cold Invite
                    </span>
                    <p className="text-xs text-foreground leading-relaxed line-clamp-5">
                      {splitCampaignOfferCopy(previewPayload.productDescription).b2bOffer}
                    </p>
                  </div>
                )}
                {effectiveAudience !== "DISCOVERY_ONLY" && sampleVipPreview && (
                  <div className="surface-subtle p-3 space-y-1">
                    <span className="text-[10.5px] font-medium text-muted-foreground block">
                      Sample VIP WhatsApp Preview
                    </span>
                    <p className="text-xs text-foreground leading-relaxed">
                      {sampleVipPreview}
                    </p>
                  </div>
                )}
                {customCtaLink.trim() && previewPayload.ctaLink && (
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-muted-foreground block">CTA Link</span>
                    <p className="font-mono text-[11px] text-foreground break-all">
                      {previewPayload.ctaLink}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="surface-subtle py-8 text-center text-xs text-muted-foreground">
                Select a client to preview
              </div>
            )}

            <Separator />

            <div className="flex flex-col gap-2">
              <Button
                type="button"
                onClick={handleLaunch}
                disabled={
                  launching || (bulkMode ? bulkSelectedIds.length === 0 : !selectedWorkspaceId)
                }
                className="btn-brand h-11 w-full rounded-full text-sm font-semibold"
              >
                {launching && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {bulkMode
                    ? `Launch for ${bulkSelectedIds.length} Client${bulkSelectedIds.length === 1 ? "" : "s"}`
                    : "Launch Campaign"}
                </span>
              </Button>
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-9 w-full rounded-full text-xs text-muted-foreground"
              >
                <Link
                  href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}
                >
                  Cancel
                </Link>
              </Button>
            </div>
          </aside>
        </div>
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
