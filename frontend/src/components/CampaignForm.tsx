"use client";

import { useEffect, useState } from "react";
import { 
    Briefcase,
    Compass,
    Shield,
    Zap,
    User,
    Link as LinkIcon,
    Globe,
    Settings,
    Edit,
    CheckCircle2,
    Play
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { sameOriginJson, ApiRequestError } from "@/lib/api";
import { createCampaign, updateCampaign } from "@/lib/services/campaigns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QuestionnaireModal, type StepConfig } from "@/components/QuestionnaireModal";

interface CampaignFormProps {
    initialData?: any;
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
    {
        value: "DISCOVERY_ONLY" as const,
        label: "New Leads Only",
        hint: "Discover & contact new business leads",
    },
    {
        value: "VIP_ONLY" as const,
        label: "VIP Club Leads",
        hint: "Personalised outreach to NFC/QR guests",
    },
    {
        value: "BOTH" as const,
        label: "New Leads + VIP Club",
        hint: "Reach both new prospects & VIP guests",
    },
];

export function CampaignForm({ initialData, isEdit, campaignId }: CampaignFormProps) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [workspaces, setWorkspaces] = useState<AccessibleWorkspace[]>([]);
    
    const [campaign, setCampaign] = useState({
        name: initialData?.name || "",
        workspaceId: initialData?.workspaceId || "",
        audienceSource: (initialData?.audienceSource || "DISCOVERY_ONLY") as "DISCOVERY_ONLY" | "VIP_ONLY" | "BOTH",
        senderName: initialData?.senderName || "",
        senderRole: initialData?.senderRole || "",
        companyName: initialData?.companyName || "",
        productName: initialData?.productName || "",
        productDescription: initialData?.productDescription || "",
        targetPainPoints: initialData?.targetPainPoints || "",
        industries: Array.isArray(initialData?.industries) ? initialData.industries.join(", ") : (initialData?.industries || ""),
        locations: Array.isArray(initialData?.locations) ? initialData.locations.join(", ") : (initialData?.locations || ""), 
        outreachTone: initialData?.outreachTone || "PROFESSIONAL",
        ctaLink: initialData?.ctaLink || "",
        targetCountry: initialData?.targetCountry || "ZW",
        targetMarket: initialData?.targetMarket || "",
        targetBusinessSize: initialData?.targetBusinessSize || "ANY",
        assignedSources: initialData?.assignedSources || [],
    });

    useEffect(() => {
        let active = true;
        sameOriginJson<AccessibleWorkspace[]>("/api/workspaces/mine")
            .then((list) => {
                if (!active || !Array.isArray(list)) return;
                setWorkspaces(list);
                setCampaign((prev) =>
                    prev.workspaceId || list.length !== 1
                        ? prev
                        : { ...prev, workspaceId: list[0].id }
                );
            })
            .catch(() => {
                // Non-blocking: discovery-only campaigns still work without workspaces.
            });
        return () => {
            active = false;
        };
    }, []);

    const campaignSteps: StepConfig[] = [
        {
            title: "Value Proposition & Offer",
            description: "Define your product identity and link. This helps the AI qualify high-converting outreach opportunities.",
            fields: [
                {
                    key: "productName",
                    label: "Product/Service Name",
                    placeholder: "e.g. Takada POS Suite",
                    type: "text",
                    helperText: "The name of your main product or service offering."
                },
                {
                    key: "ctaLink",
                    label: "Product Website URL",
                    placeholder: "https://yourproduct.com",
                    type: "text",
                    helperText: "The landing page or microsite URL referenced in WhatsApp and outreach messages."
                },
                {
                    key: "productDescription",
                    label: "Value Proposition",
                    placeholder: "Explain the core benefit. Our AI uses this to qualify leads.",
                    type: "textarea",
                    aiRefineField: "Value Proposition",
                    aiRefineContextKeys: ["productName"],
                    helperText: "Describe your product's key features, benefits, and how it solves customer problems in 2-3 sentences."
                }
            ]
        },
        {
            title: "Target Market Profile",
            description: "Describe the companies you want to find. The AI agent automatically parses this description to generate queries and route sourcing platforms.",
            fields: [
                {
                    key: "targetMarket",
                    label: "Ideal Customer Profile (AI Search Prompt)",
                    placeholder: "Describe your ideal target customer in detail (e.g. Specialty coffee shops and artisan bakeries in Harare)...",
                    type: "textarea",
                    helperText: "Explain your customer profile. The AI will automatically select search channels and generate local search queries."
                },
                {
                    key: "targetBusinessSize",
                    label: "Target Business Size",
                    type: "select",
                    options: [
                        { value: "ANY", label: "Any Size (No Filter)" },
                        { value: "SMALL", label: "Small (1-10 employees)" },
                        { value: "MEDIUM", label: "Medium (11-50 employees)" },
                        { value: "LARGE", label: "Large (50+ employees)" }
                    ],
                    helperText: "Filter prospects based on their employee count."
                }
            ]
        },
        {
            title: "Target Sourcing Filters",
            description: "Configure search keywords, locations, and lead pain points to refine the discovery scraper target scope.",
            fields: [
                {
                    key: "locations",
                    label: "Target Cities / Locations",
                    placeholder: "e.g. Harare, Mutare, Bulawayo",
                    type: "list_upload",
                    fileUploadKey: "locations",
                    aiRefineField: "Target Locations",
                    aiRefineContextKeys: ["targetCountry"],
                    helperText: "List specific cities or states to search in, or upload a .txt/.csv list."
                },
                {
                    key: "industries",
                    label: "Target Industries",
                    placeholder: "e.g. Retail, Cafes, Tech Services",
                    type: "list_upload",
                    fileUploadKey: "industries",
                    aiRefineField: "Target Industries",
                    aiRefineContextKeys: ["productName", "productDescription"],
                    helperText: "List target industries separated by commas, or upload a .txt/.csv list."
                },
                {
                    key: "targetPainPoints",
                    label: "Customer Pain Points",
                    placeholder: "Describe the specific pain points AI should look for in target prospects...",
                    type: "textarea",
                    aiRefineField: "Target Pain Points",
                    aiRefineContextKeys: ["productName", "productDescription"],
                    helperText: "Core customer struggles your product solves. The AI agent will search for these pain points on target web pages."
                }
            ]
        },
        {
            title: "Sender Identity & Outreach Settings",
            description: "Synchronize your sender details used to personalize outreach messages.",
            fields: [
                {
                    key: "senderName",
                    label: "Sender Name",
                    placeholder: "Your Name",
                    type: "text",
                    helperText: "The full name of the sender used in outreach messages."
                },
                {
                    key: "senderRole",
                    label: "Sender Position / Job Title",
                    placeholder: "e.g. Founder",
                    type: "text",
                    helperText: "Your role or job title."
                },
                {
                    key: "companyName",
                    label: "Company Name",
                    placeholder: "Business Name",
                    type: "text",
                    helperText: "The name of your business or company."
                },
                {
                    key: "outreachTone",
                    label: "Outreach Tone",
                    type: "select",
                    options: [
                        { value: "PROFESSIONAL", label: "Professional & Polished" },
                        { value: "DIRECT", label: "Direct & Concise" },
                        { value: "FRIENDLY", label: "Friendly & Warm" },
                        { value: "EDUCATIONAL", label: "Educational & Insightful" }
                    ],
                    helperText: "Governs how the AI crafts outreach messages."
                }
            ]
        }
    ];
 
    const handleSave = async () => {
        // --- PRE-FLIGHT VALIDATION ---
        if (!campaign.productName.trim()) {
            toast.error("Product/Service Name required", { description: "Please define what you are offering." });
            return;
        }
 
        if (!campaign.senderName.trim() || !campaign.senderRole.trim() || !campaign.companyName.trim()) {
            toast.error("Identity incomplete", { description: "Please provide your name, role, and company." });
            return;
        }
 
        const urlRegex = /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,6})([/\w .-]*)*\/?$/;
        if (campaign.ctaLink.trim() && !urlRegex.test(campaign.ctaLink.trim())) {
            toast.error("Invalid Product URL", { description: "Please enter a valid link (e.g. https://yourproduct.com)" });
            return;
        }

        if ((campaign.audienceSource === "VIP_ONLY" || campaign.audienceSource === "BOTH") && !campaign.workspaceId) {
            toast.error("Client workspace required", { description: "Select a client workspace to include VIP Club leads." });
            return;
        }

        let cleanCtaLink = campaign.ctaLink.trim();
        if (cleanCtaLink) {
            if (!/^https?:\/\//i.test(cleanCtaLink)) {
                cleanCtaLink = 'https://' + cleanCtaLink;
            }
        }
 
        setLoading(true);
        setIsModalOpen(false);
        
        const savePromise = (async () => {
            const industries = campaign.industries.split(",").map((i: string) => i.trim()).filter((i: string) => i);
            const locations = campaign.locations.split(",").map((l: string) => l.trim()).filter((l: string) => l);
 
            const payload: any = {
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
            loading: isEdit ? 'Saving Campaign Settings...' : 'Initializing Lead Campaign...',
            success: isEdit ? 'Campaign Settings Updated.' : 'Campaign Active. AI search started.',
            error: (err: any) => {
                if (err instanceof ApiRequestError && err.details) {
                    const summary = err.details
                        .map((item) => {
                            if (item && typeof item === 'object' && 'path' in item && 'message' in item) {
                                const pathVal = Array.isArray((item as { path?: unknown }).path)
                                    ? (item as { path: unknown[] }).path.join('.')
                                    : String((item as { path?: unknown }).path ?? '');
                                return `${pathVal}: ${String((item as { message?: unknown }).message ?? '')}`;
                            }
                            return String(item);
                        })
                        .join(', ');
                    return `Validation: ${summary}`;
                }
                return err.message || 'Failed to process campaign request.';
            }
        });
 
        try {
            await savePromise;
        } catch (err: any) {
            console.error("Save campaign error:", err);
        } finally {
            setLoading(false);
        }
    };
 
    // Helper to count configured fields
    const getSetupProgress = () => {
        let count = 0;
        const total = 7; // key fields: productName, senderName, senderRole, companyName, productDescription, targetMarket, targetBusinessSize
        if (campaign.productName.trim()) count++;
        if (campaign.senderName.trim()) count++;
        if (campaign.senderRole.trim()) count++;
        if (campaign.companyName.trim()) count++;
        if (campaign.productDescription.trim()) count++;
        if (campaign.targetMarket.trim()) count++;
        if (campaign.targetBusinessSize !== "ANY") count++;
        return { count, total };
    };
 
    const progress = getSetupProgress();
 
    return (
        <div className="max-w-3xl mx-auto">
            {/* Setup Preview Dashboard Card */}
            <div className="bg-card border border-border rounded-xl p-6 md:p-8 space-y-6 relative shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-5 border-b border-border">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-primary">
                            <Settings size={12} /> Setup Console
                        </div>
                        <h2 className="text-2xl font-bold text-foreground tracking-tight">
                            {isEdit ? "Update Campaign" : "Configure Campaign"}
                        </h2>
                        <p className="text-muted-foreground text-xs font-medium tabular-nums">
                            {progress.count} of {progress.total} core fields complete.
                        </p>
                    </div>
 
                    <button
                        onClick={() => setIsModalOpen(true)}
                        className="btn-brand flex items-center justify-center gap-2 h-11 px-5 rounded-md text-xs font-semibold cursor-pointer"
                    >
                        <Play size={12} className="fill-white" />
                        {progress.count > 0 ? "Resume Setup" : "Launch Setup"}
                    </button>
                </div>
 
                {/* Outreach Audience & Client Workspace */}
                <div className="rounded-lg border border-border bg-secondary/50 p-5 space-y-4">
                    <div className="space-y-0.5">
                        <span className="text-xs font-bold text-foreground block">Outreach Audience</span>
                        <p className="text-xs text-muted-foreground">
                            Target new leads, VIP Club guests, or both.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {AUDIENCE_OPTIONS.map((option) => {
                            const selected = campaign.audienceSource === option.value;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    onClick={() => setCampaign((prev) => ({ ...prev, audienceSource: option.value }))}
                                    className={cn(
                                        "rounded-lg border p-3 text-left transition-colors cursor-pointer",
                                        selected
                                            ? "btn-brand"
                                            : "border-border bg-card text-foreground hover:bg-accent"
                                    )}
                                >
                                    <span className="text-xs font-semibold block">{option.label}</span>
                                    <span
                                        className={cn(
                                            "text-[11px] block mt-0.5",
                                            selected ? "text-white/90" : "text-muted-foreground"
                                        )}
                                    >
                                        {option.hint}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {(workspaces.length > 0 || campaign.audienceSource !== "DISCOVERY_ONLY") && (
                        <div className="space-y-1.5 pt-1">
                            <label htmlFor="campaign-workspace" className="text-xs font-medium text-muted-foreground block">
                                Client Workspace{" "}
                                {campaign.audienceSource !== "DISCOVERY_ONLY" ? "(required for VIP Club)" : "(optional)"}
                            </label>
                            {workspaces.length > 0 ? (
                                <select
                                    id="campaign-workspace"
                                    value={campaign.workspaceId}
                                    onChange={(e) => setCampaign((prev) => ({ ...prev, workspaceId: e.target.value }))}
                                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                                >
                                    <option value="">No workspace linked</option>
                                    {workspaces.map((ws) => (
                                        <option key={ws.id} value={ws.id}>
                                            {ws.name} ({ws.optedInSubscriberCount} opted-in VIP guest{ws.optedInSubscriberCount === 1 ? "" : "s"})
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <p className="text-xs text-muted-foreground">
                                    No client workspaces found yet. Create one in Admin Controls to include NFC/QR VIP Club guests.
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {/* Configuration Preview Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-1">
                    <div className="space-y-4">
                        <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Product / Service</span>
                            <p className="text-sm font-bold text-foreground">
                                {campaign.productName ? campaign.productName : <span className="text-muted-foreground/60 font-normal italic">Not set</span>}
                            </p>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Target Market</span>
                            <p className="text-xs text-foreground/80 leading-relaxed max-w-sm line-clamp-3">
                                {campaign.targetMarket ? campaign.targetMarket : <span className="text-muted-foreground/60 italic">Not set</span>}
                            </p>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Business Size</span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-muted border border-border text-muted-foreground">
                                {campaign.targetBusinessSize}
                            </span>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Sender</span>
                            <p className="text-xs text-foreground/80 leading-relaxed font-semibold">
                                {campaign.senderName ? (
                                    `${campaign.senderName} (${campaign.senderRole}) at ${campaign.companyName}`
                                ) : (
                                    <span className="text-muted-foreground/60 font-normal italic">Not set</span>
                                )}
                            </p>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Filters</span>
                            <div className="flex flex-wrap gap-3 text-xs text-foreground/80">
                                <div>
                                    <span className="text-muted-foreground font-semibold uppercase tracking-wider block text-[9px]">Locations</span>
                                    <span>{campaign.locations || "Harare"}</span>
                                </div>
                                <div className="border-l border-border pl-3">
                                    <span className="text-muted-foreground font-semibold uppercase tracking-wider block text-[9px]">Industries</span>
                                    <span>{campaign.industries || "Business"}</span>
                                </div>
                            </div>
                        </div>
                        {campaign.assignedSources && campaign.assignedSources.length > 0 && (
                            <div>
                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Channels</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {campaign.assignedSources.map((source: string) => (
                                        <span 
                                            key={source} 
                                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-accent text-primary border border-primary/20"
                                        >
                                            {source.replace('_', ' ')}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Carousel Questionnaire Modal Portal */}
            <AnimatePresence>
                {isModalOpen && (
                    <QuestionnaireModal
                        isOpen={isModalOpen}
                        onClose={() => setIsModalOpen(false)}
                        title={isEdit ? "Edit Search Configuration" : "Configure AI Lead Campaign"}
                        subtitle="HyprLead setup assistant"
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
