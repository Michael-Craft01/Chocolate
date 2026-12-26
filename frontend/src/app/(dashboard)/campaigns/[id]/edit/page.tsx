"use client";

import { useState, useEffect, useCallback } from "react";
import { Loader2, ArrowLeft } from "lucide-react";
import { useRouter, useParams } from "next/navigation";
import { fetchCampaign } from "@/lib/services/campaigns";
import { CampaignForm } from "@/components/CampaignForm";
import type { Campaign } from "@/lib/types";
import { Button } from "@/components/ui/button";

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
      setError(err instanceof Error ? err.message : "Failed to load campaign.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) loadCampaign();
  }, [id, loadCampaign]);

  if (loading) {
    return (
      <div className="py-24 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="surface-card py-14 px-6 max-w-md mx-auto flex flex-col items-center gap-3 text-center">
        <h2 className="text-base font-bold text-foreground">Campaign unavailable</h2>
        {error && <p className="text-xs text-muted-foreground">{error}</p>}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => router.push("/campaigns")}
          className="rounded-full px-5"
        >
          Back to Campaigns
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 font-sans max-w-4xl mx-auto">
      <header className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => router.back()}
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 w-fit transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3 w-3" />
          <span>Back</span>
        </button>
        <h1 className="text-[28px] font-bold tracking-[-0.03em] text-foreground">
          Edit {campaign.name}
        </h1>
      </header>

      <CampaignForm initialData={campaign} isEdit={true} campaignId={id} />
    </div>
  );
}
