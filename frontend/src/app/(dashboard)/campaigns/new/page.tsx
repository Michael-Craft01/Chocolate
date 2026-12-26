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
  if (source === "BOTH") return "B2B + VIP Club";
  return "B2B Discovery";
}

function NewCampaignLauncher() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedWorkspaceId = searchParams.get("workspaceId") || "";
  const preselectedPlaybookId = searchParams.get("playbook") || "";

  const [workspaces, setWorkspaces] = useState<WorkspaceListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Selection state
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

  // Hydrated context for single selected workspace
  const [selectedDetail, setSelectedDetail] = useState<WorkspaceDetailForHydration | null>(null);
  const [selectedMicrosite, setSelectedMicrosite] = useState<MicrositeResponse["microsite"] | null>(
    null
  );

  // Optional customization drawer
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
          ? {
              locations: customLocations
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
        ...(customIndustries.trim()
          ? {
              industries: customIndustries
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            }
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
    const parsedLocations = customLocations
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedIndustries = customIndustries
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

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
          toast.error("Select at least one client workspace.");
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
        const skippedMsg =
          res.skippedCount > 0 ? ` (${res.skippedCount} already active, skipped)` : "";
        toast.success(`Launched ${res.createdCount} campaign(s)${skippedMsg}.`);
        router.push("/campaigns");
      } else {
        if (!selectedWorkspaceId) {
          toast.error("Select a client workspace first.");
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
        toast.success("Campaign launched with client workspace profile.");
        router.push(
          preselectedWorkspaceId ? `/clients/${selectedWorkspaceId}` : "/campaigns"
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to launch campaign.");
    } finally {
      setLaunching(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 text-center space-y-2">
        <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
        <p className="text-xs text-muted-foreground">Loading clients &amp; playbooks...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 font-sans max-w-4xl">
      <div className="space-y-3 border-b border-border pb-5">
        <Link
          href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{preselectedWorkspaceId ? "Back to Client Hub" : "Back to Campaigns"}</span>
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Launch Campaign</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every campaign inherits its business identity, address, menu highlights, and QR link from the client workspace.
          </p>
        </div>
      </div>

      {workspaces.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">No active client workspaces yet</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Create a client workspace first so campaigns can automatically inherit its name, location, menu, and microsite URL.
          </p>
          <div className="pt-1">
            <Link
              href="/clients"
              className="btn-brand h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center"
            >
              Go to Clients
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Step 1: Select Client(s) */}
          <section className="rounded-lg border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  1. Select Client{bulkMode ? "s (Bulk Rollout)" : ""}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  No re-typing business details — data auto-fills from the selected workspace.
                </p>
              </div>
              {isAdmin && workspaces.length > 1 && (
                <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setBulkMode(false)}
                    className={`h-7 px-2.5 rounded font-medium cursor-pointer transition-colors ${
                      !bulkMode
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Single Client
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkMode(true)}
                    className={`h-7 px-2.5 rounded font-medium cursor-pointer transition-colors ${
                      bulkMode
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Bulk Rollout
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="search"
                  value={workspaceSearch}
                  onChange={(e) => setWorkspaceSearch(e.target.value)}
                  placeholder="Search clients..."
                  className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                />
              </div>
              {bulkMode && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setBulkSelectedIds(filteredWorkspaces.map((w) => w.id))}
                    className="text-muted-foreground hover:text-foreground underline cursor-pointer"
                  >
                    Select visible ({filteredWorkspaces.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedIds([])}
                    className="text-muted-foreground hover:text-foreground underline cursor-pointer"
                  >
                    Clear
                  </button>
                  <span className="font-medium text-foreground tabular-nums">
                    {bulkSelectedIds.length} selected
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
              {filteredWorkspaces.map((ws) => {
                const selected = bulkMode
                  ? bulkSelectedIds.includes(ws.id)
                  : selectedWorkspaceId === ws.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() =>
                      bulkMode ? toggleBulkId(ws.id) : setSelectedWorkspaceId(ws.id)
                    }
                    className={`rounded-md border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {ws.name}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate mt-0.5 tabular-nums">
                      {ws.countryCode} · {ws.optedInSubscriberCount} VIPs
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 2: Choose Playbook & Audience */}
          <section className="rounded-lg border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">2. Choose Campaign Playbook</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Pre-built targeting and messaging hydrated automatically with each client&apos;s menu and link.
                </p>
              </div>
              <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5 text-[11px] shrink-0">
                {(
                  [
                    { id: "DISCOVERY_ONLY", label: "B2B" },
                    { id: "VIP_ONLY", label: "VIP Club" },
                    { id: "BOTH", label: "Both" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAudienceOverride(opt.id)}
                    className={`h-7 px-2.5 rounded font-medium cursor-pointer transition-colors ${
                      effectiveAudience === opt.id
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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
                    className={`rounded-md border p-4 text-left transition-colors cursor-pointer space-y-1.5 ${
                      selected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{pb.title}</span>
                      <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
                        {audienceBadgeLabel(pb.defaultAudience)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {pb.shortDescription}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 3: Auto-Hydrated Summary + Optional Customize */}
          <section className="rounded-lg border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">3. Review &amp; Launch</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {bulkMode
                    ? `Ready to launch "${activePlaybook.title}" across ${bulkSelectedIds.length} client(s).`
                    : "Hydrated automatically from the selected client workspace."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizeOpen((prev) => !prev)}
                className="h-8 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <span>Customize (Optional)</span>
                {customizeOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {previewPayload && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border bg-background p-4 text-xs">
                <div>
                  <span className="text-muted-foreground block">Campaign Name</span>
                  <span className="font-semibold text-foreground">{previewPayload.name}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Audience</span>
                  <span className="font-semibold text-foreground">
                    {audienceBadgeLabel(previewPayload.audienceSource)}
                    {selectedSummaryRow &&
                      previewPayload.audienceSource !== "DISCOVERY_ONLY" &&
                      ` (${selectedSummaryRow.optedInSubscriberCount} VIPs)`}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Locations</span>
                  <span className="font-medium text-foreground">
                    {previewPayload.locations.join(", ")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Target Sectors</span>
                  <span className="font-medium text-foreground">
                    {previewPayload.industries.join(", ")}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-muted-foreground block">Auto-Hydrated Offer</span>
                  <span className="text-foreground leading-relaxed">
                    {previewPayload.productDescription}
                  </span>
                </div>
                {previewPayload.ctaLink && (
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground block">Microsite CTA Link</span>
                    <span className="font-mono text-[11px] text-foreground break-all">
                      {previewPayload.ctaLink}
                    </span>
                  </div>
                )}
              </div>
            )}

            {customizeOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border pt-4 text-xs">
                {!bulkMode && (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted-foreground font-medium block">Campaign Name</span>
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder={previewPayload?.name || "Auto-generated from client + playbook"}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">
                    Locations (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={customLocations}
                    onChange={(e) => setCustomLocations(e.target.value)}
                    placeholder={previewPayload?.locations.join(", ") || "Derived from client address"}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">
                    Industries (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={customIndustries}
                    onChange={(e) => setCustomIndustries(e.target.value)}
                    placeholder={activePlaybook.defaultIndustries.join(", ")}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-muted-foreground font-medium block">Offer Name</span>
                  <input
                    type="text"
                    value={customProductName}
                    onChange={(e) => setCustomProductName(e.target.value)}
                    placeholder={activePlaybook.defaultProductName}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-muted-foreground font-medium block">Offer Description</span>
                  <textarea
                    rows={2}
                    value={customProductDescription}
                    onChange={(e) => setCustomProductDescription(e.target.value)}
                    placeholder="Leave blank to use auto-hydrated description with menu highlights & QR link"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-muted-foreground font-medium block">Target Pain Points</span>
                  <textarea
                    rows={2}
                    value={customPainPoints}
                    onChange={(e) => setCustomPainPoints(e.target.value)}
                    placeholder={activePlaybook.defaultTargetPainPoints}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">Sender Name</span>
                  <input
                    type="text"
                    value={customSenderName}
                    onChange={(e) => setCustomSenderName(e.target.value)}
                    placeholder={previewPayload?.senderName || "<Client Name> Team"}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">Sender Role</span>
                  <input
                    type="text"
                    value={customSenderRole}
                    onChange={(e) => setCustomSenderRole(e.target.value)}
                    placeholder="Hospitality & Bookings"
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">Outreach Tone</span>
                  <select
                    value={customTone}
                    onChange={(e) => setCustomTone(e.target.value as PlaybookTone | "")}
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="">Playbook default ({activePlaybook.defaultTone})</option>
                    <option value="PROFESSIONAL">Professional</option>
                    <option value="DIRECT">Direct</option>
                    <option value="FRIENDLY">Friendly</option>
                    <option value="EDUCATIONAL">Educational</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium block">Business Size</span>
                  <select
                    value={customSize}
                    onChange={(e) => setCustomSize(e.target.value as PlaybookBusinessSize | "")}
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
                  >
                    <option value="">Playbook default ({activePlaybook.defaultBusinessSize})</option>
                    <option value="ANY">Any</option>
                    <option value="SMALL">Small</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LARGE">Large</option>
                  </select>
                </label>
                {!bulkMode && (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-muted-foreground font-medium block">
                      Override CTA Link
                    </span>
                    <input
                      type="url"
                      value={customCtaLink}
                      onChange={(e) => setCustomCtaLink(e.target.value)}
                      placeholder={previewPayload?.ctaLink || "https://..."}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
                    />
                  </label>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Link
                href={preselectedWorkspaceId ? `/clients/${preselectedWorkspaceId}` : "/campaigns"}
                className="h-9 px-3.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center"
              >
                Cancel
              </Link>
              <button
                type="button"
                onClick={handleLaunch}
                disabled={
                  launching ||
                  (bulkMode ? bulkSelectedIds.length === 0 : !selectedWorkspaceId)
                }
                className="btn-brand h-9 px-5 rounded-md text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {launching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {bulkMode
                    ? `Launch for ${bulkSelectedIds.length} Client${bulkSelectedIds.length === 1 ? "" : "s"}`
                    : "Launch Campaign"}
                </span>
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function NewCampaignPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
        </div>
      }
    >
      <NewCampaignLauncher />
    </Suspense>
  );
}
