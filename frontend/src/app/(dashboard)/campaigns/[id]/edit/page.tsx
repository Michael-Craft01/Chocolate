"use client";

import { useState, useEffect, useCallback } from "react";
import { Loader2, ArrowLeft } from "lucide-react";
import { useRouter, useParams } from "next/navigation";
import { fetchCampaign } from "@/lib/services/campaigns";
import { CampaignForm } from "@/components/CampaignForm";
import type { Campaign } from "@/lib/types";

export default function EditCampaignPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [loading, setLoading] = useState(true);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCampaign = useCallback(async () => {
    try {
      const data = await fetchCampaign(id);
      setCampaign(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load search campaign.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) {
      loadCampaign();
    }
  }, [id, loadCampaign]);

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="text-xs text-muted-foreground">Loading campaign settings...</p>
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="py-20 text-center space-y-3">
        <h2 className="text-lg font-bold text-foreground">Campaign unavailable</h2>
        <p className="text-xs text-muted-foreground">{error || "Campaign not found."}</p>
        <button
          type="button"
          onClick={() => router.push("/campaigns")}
          className="h-8 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground cursor-pointer"
        >
          Back to Campaigns
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 font-sans max-w-4xl">
      <div className="space-y-3 border-b border-border pb-5">
        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Edit Campaign
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Adjust targeting, offer copy, and audience source for {campaign.name}.
          </p>
        </div>
      </div>

      <CampaignForm initialData={campaign} isEdit={true} campaignId={id} />
    </div>
  );
}
