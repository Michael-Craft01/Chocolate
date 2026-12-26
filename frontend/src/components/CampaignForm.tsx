"use client";

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { sameOriginJson, ApiRequestError } from "@/lib/api";
import { createCampaign, updateCampaign } from "@/lib/services/campaigns";
import type { Campaign, CampaignAudienceSource } from "@/lib/types";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QuestionnaireModal, type StepConfig } from "@/components/QuestionnaireModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

interface CampaignFormProps {
  initialData?: Partial<Campaign>;
  isEdit?: boolean;
  campaignId?: string;
}

interface AccessibleWorkspace {
  id: string;
  name: string;
  slug: string;
  optedInSubscriberCount: number;
}

const AUDIENCE_OPTIONS = [
  { value: "DISCOVERY_ONLY" as const, label: "New Leads Only" },
  { value: "VIP_ONLY" as const, label: "VIP Club" },
  { value: "BOTH" as const, label: "New Leads + VIP" },
];

export function CampaignForm({ initialData, isEdit, campaignId }: CampaignFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState<AccessibleWorkspace[]>([]);

  const init = initialData ?? {};
  const [campaign, setCampaign] = useState<{
    name: string;
    workspaceId: string;
    audienceSource: CampaignAudienceSource;
    senderName: string;
    senderRole: string;
    companyName: string;
    productName: string;
    productDescription: string;
    targetPainPoints: string;
    industries: string;
    locations: string;
    outreachTone: Campaign["outreachTone"];
    ctaLink: string;
    targetCountry: string;
    targetMarket: string;
    targetBusinessSize: Campaign["targetBusinessSize"];
    assignedSources: string[];
  }>({
    name: init.name || "",
    workspaceId: init.workspaceId || "",
    audienceSource: init.audienceSource || "DISCOVERY_ONLY",
    senderName: init.senderName || "",
    senderRole: init.senderRole || "",
    companyName: init.companyName || "",
    productName: init.productName || "",
    productDescription: init.productDescription || "",
    targetPainPoints: init.targetPainPoints || "",
    industries: Array.isArray(init.industries) ? init.industries.join(", ") : "",
    locations: Array.isArray(init.locations) ? init.locations.join(", ") : "",
    outreachTone: init.outreachTone || "PROFESSIONAL",
    ctaLink: init.ctaLink || "",
    targetCountry: init.targetCountry || "ZW",
    targetMarket: init.targetMarket || "",
    targetBusinessSize: init.targetBusinessSize || "ANY",
    assignedSources: Array.isArray(init.assignedSources) ? init.assignedSources : [],
  });

  useEffect(() => {
    let active = true;
    sameOriginJson<AccessibleWorkspace[]>("/api/workspaces/mine")
      .then((list) => {
        if (!active || !Array.isArray(list)) return;
        setWorkspaces(list);
        setCampaign((prev) =>
          prev.workspaceId || list.length !== 1 ? prev : { ...prev, workspaceId: list[0].id }
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const campaignSteps: StepConfig[] = [
    {
      title: "Value Proposition & Offer",
      description: "Define your product identity and link.",
      fields: [
        { key: "productName", label: "Product/Service Name", placeholder: "e.g. Takada POS Suite", type: "text" },
        { key: "ctaLink", label: "Product Website URL", placeholder: "https://yourproduct.com", type: "text" },
        {
          key: "productDescription",
          label: "Value Proposition",
          placeholder: "Core benefit in 2-3 sentences.",
          type: "textarea",
          aiRefineField: "Value Proposition",
          aiRefineContextKeys: ["productName"],
        },
      ],
    },
    {
      title: "Target Market Profile",
      description: "Describe the ideal customer profile.",
      fields: [
        {
          key: "targetMarket",
          label: "Ideal Customer Profile",
          placeholder: "e.g. Specialty coffee shops and artisan bakeries in Harare",
          type: "textarea",
        },
        {
          key: "targetBusinessSize",
          label: "Business Size",
          type: "select",
          options: [
            { value: "ANY", label: "Any Size" },
            { value: "SMALL", label: "Small (1-10)" },
            { value: "MEDIUM", label: "Medium (11-50)" },
            { value: "LARGE", label: "Large (50+)" },
          ],
        },
      ],
    },
    {
      title: "Sourcing Filters",
      description: "Configure locations, industries, and pain points.",
      fields: [
        {
          key: "locations",
          label: "Locations",
          placeholder: "e.g. Harare, Bulawayo",
          type: "list_upload",
          fileUploadKey: "locations",
          aiRefineField: "Target Locations",
          aiRefineContextKeys: ["targetCountry"],
        },
        {
          key: "industries",
          label: "Industries",
          placeholder: "e.g. Retail, Cafes",
          type: "list_upload",
          fileUploadKey: "industries",
          aiRefineField: "Target Industries",
          aiRefineContextKeys: ["productName", "productDescription"],
        },
        {
          key: "targetPainPoints",
          label: "Pain Points",
          placeholder: "Specific pain points to match...",
          type: "textarea",
          aiRefineField: "Target Pain Points",
          aiRefineContextKeys: ["productName", "productDescription"],
        },
      ],
    },
    {
      title: "Sender Identity",
      description: "Details used to personalize outreach messages.",
      fields: [
        { key: "senderName", label: "Sender Name", placeholder: "Your Name", type: "text" },
        { key: "senderRole", label: "Role / Title", placeholder: "e.g. Founder", type: "text" },
        { key: "companyName", label: "Company Name", placeholder: "Business Name", type: "text" },
        {
          key: "outreachTone",
          label: "Tone",
          type: "select",
          options: [
            { value: "PROFESSIONAL", label: "Professional" },
            { value: "DIRECT", label: "Direct & Concise" },
            { value: "FRIENDLY", label: "Friendly" },
            { value: "EDUCATIONAL", label: "Educational" },
          ],
        },
      ],
    },
  ];

  const handleSave = async () => {
    if (!campaign.productName.trim()) {
      toast.error("Product/Service Name required");
      return;
    }
    if (!campaign.senderName.trim() || !campaign.senderRole.trim() || !campaign.companyName.trim()) {
      toast.error("Sender identity incomplete");
      return;
    }

    const urlRegex = /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)*\/?$/;
    if (campaign.ctaLink.trim() && !urlRegex.test(campaign.ctaLink.trim())) {
      toast.error("Invalid Product URL");
      return;
    }

    if (
      (campaign.audienceSource === "VIP_ONLY" || campaign.audienceSource === "BOTH") &&
      !campaign.workspaceId
    ) {
      toast.error("Select a client workspace for VIP Club outreach");
      return;
    }

    let cleanCtaLink = campaign.ctaLink.trim();
    if (cleanCtaLink && !/^https?:\/\//i.test(cleanCtaLink)) {
      cleanCtaLink = "https://" + cleanCtaLink;
    }

    setLoading(true);
    setIsModalOpen(false);

    const savePromise = (async () => {
      const industries = campaign.industries
        .split(",")
        .map((i) => i.trim())
        .filter(Boolean);
      const locations = campaign.locations
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean);

      const payload = {
        name: campaign.name.trim() || `${campaign.productName} Launch`,
        workspaceId: campaign.workspaceId || null,
        audienceSource: campaign.audienceSource,
        senderName: campaign.senderName.trim(),
        senderRole: campaign.senderRole.trim(),
        companyName: campaign.companyName.trim(),
        productName: campaign.productName.trim(),
        productDescription: campaign.productDescription.trim(),
        targetPainPoints: campaign.targetPainPoints.trim() || "General industry efficiency",
        industries: industries.length ? industries : ["Business"],
        locations: locations.length ? locations : ["Harare"],
        outreachTone: campaign.outreachTone,
        ctaLink: cleanCtaLink || undefined,
        targetCountry: campaign.targetCountry,
        targetMarket: campaign.targetMarket.trim() || undefined,
        targetBusinessSize: campaign.targetBusinessSize,
      };

      if (isEdit && campaignId) {
        await updateCampaign(campaignId, payload);
      } else {
        await createCampaign(payload);
      }
      router.push("/campaigns");
    })();

    toast.promise(savePromise, {
      loading: isEdit ? "Saving..." : "Launching...",
      success: isEdit ? "Campaign updated." : "Campaign created.",
      error: (err: unknown) => {
        if (err instanceof ApiRequestError && err.details) {
          return err.details
            .map((item) => {
              if (item && typeof item === "object" && "path" in item && "message" in item) {
                const pathVal = Array.isArray((item as { path?: unknown }).path)
                  ? (item as { path: unknown[] }).path.join(".")
                  : String((item as { path?: unknown }).path ?? "");
                return `${pathVal}: ${String((item as { message?: unknown }).message ?? "")}`;
              }
              return String(item);
            })
            .join(", ");
        }
        return err instanceof Error ? err.message : "Failed to save campaign.";
      },
    });

    try {
      await savePromise;
    } catch (err) {
      console.error("Save campaign error:", err);
    } finally {
      setLoading(false);
    }
  };

  let completed = 0;
  if (campaign.productName.trim()) completed++;
  if (campaign.senderName.trim()) completed++;
  if (campaign.senderRole.trim()) completed++;
  if (campaign.companyName.trim()) completed++;
  if (campaign.productDescription.trim()) completed++;
  if (campaign.targetMarket.trim()) completed++;
  if (campaign.targetBusinessSize !== "ANY") completed++;

  return (
    <div className="max-w-3xl mx-auto">
      <Card className="surface-card rounded-2xl border-0 py-6 gap-6">
        <CardHeader className="px-6 flex-col sm:flex-row sm:items-center justify-between gap-4 space-y-0">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-xl font-bold tracking-tight">
              {isEdit ? "Update Campaign" : "Configure Campaign"}
            </CardTitle>
            <span className="text-xs text-muted-foreground tabular-nums">
              {completed} / 7 fields complete
            </span>
          </div>
          <Button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="rounded-full bg-foreground text-background hover:bg-foreground/90 h-10 px-5 text-xs font-semibold"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{completed > 0 ? "Edit Details" : "Start Setup"}</span>
          </Button>
        </CardHeader>

        <Separator />

        <CardContent className="px-6 flex flex-col gap-6">
          {/* Audience */}
          <div className="flex flex-col gap-3">
            <Label className="text-xs font-semibold text-foreground">Audience</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {AUDIENCE_OPTIONS.map((option) => {
                const selected = campaign.audienceSource === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant={selected ? "default" : "outline"}
                    onClick={() =>
                      setCampaign((prev) => ({ ...prev, audienceSource: option.value }))
                    }
                    className={cn(
                      "h-10 rounded-full text-xs font-semibold",
                      selected && "bg-foreground text-background hover:bg-foreground/90"
                    )}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>

            {(workspaces.length > 0 || campaign.audienceSource !== "DISCOVERY_ONLY") && (
              <div className="flex flex-col gap-1.5 pt-2">
                <Label htmlFor="campaign-workspace" className="text-xs text-muted-foreground">
                  Client Workspace
                </Label>
                {workspaces.length > 0 ? (
                  <Select
                    value={campaign.workspaceId || "none"}
                    onValueChange={(value) =>
                      setCampaign((prev) => ({
                        ...prev,
                        workspaceId: value === "none" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="campaign-workspace" className="h-10 w-full">
                      <SelectValue placeholder="No workspace linked" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No workspace linked</SelectItem>
                      {workspaces.map((ws) => (
                        <SelectItem key={ws.id} value={ws.id}>
                          {ws.name} ({ws.optedInSubscriberCount} VIPs)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-xs text-muted-foreground">No client workspaces yet.</p>
                )}
              </div>
            )}
          </div>

          <Separator />

          {/* Summary Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="flex flex-col gap-4">
              <div>
                <span className="text-muted-foreground block mb-1">Offer</span>
                <p className="text-sm font-semibold text-foreground">
                  {campaign.productName || "—"}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground block mb-1">Target Market</span>
                <p className="text-foreground/90 leading-relaxed line-clamp-3">
                  {campaign.targetMarket || "—"}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground block mb-1">Size</span>
                <Badge variant="secondary" className="text-[10px]">
                  {campaign.targetBusinessSize}
                </Badge>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div>
                <span className="text-muted-foreground block mb-1">Sender</span>
                <p className="font-medium text-foreground">
                  {campaign.senderName
                    ? `${campaign.senderName} (${campaign.senderRole}) · ${campaign.companyName}`
                    : "—"}
                </p>
              </div>
              <div className="flex flex-wrap gap-6">
                <div>
                  <span className="text-muted-foreground block mb-1">Locations</span>
                  <span className="text-foreground">{campaign.locations || "Harare"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block mb-1">Industries</span>
                  <span className="text-foreground">{campaign.industries || "Business"}</span>
                </div>
              </div>
              {campaign.assignedSources.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {campaign.assignedSources.map((source) => (
                    <Badge key={source} variant="outline" className="text-[10px]">
                      {source.replace("_", " ")}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <AnimatePresence>
        {isModalOpen && (
          <QuestionnaireModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            title={isEdit ? "Edit Campaign" : "Configure Campaign"}
            subtitle="HyprLead"
            steps={campaignSteps}
            data={campaign}
            onChange={setCampaign}
            onSubmit={handleSave}
            submitLabel={isEdit ? "SAVE CHANGES" : "LAUNCH CAMPAIGN"}
            loading={loading}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
