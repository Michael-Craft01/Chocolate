"use client";

import { useState, useEffect, useCallback } from "react";
import { Loader2, ArrowLeft } from "lucide-react";
import { useRouter, useParams } from "next/navigation";
import { fetchCampaign } from "@/lib/services/campaigns";
import { CampaignForm } from "@/components/CampaignForm";
import type { Campaign } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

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
    if (id) {
      loadCampaign();
    }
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
      <Card className="app-glass border shadow-none py-14 max-w-md mx-auto">
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <h2 className="text-base font-bold text-foreground">Campaign unavailable</h2>
          {error && <p className="text-xs text-muted-foreground">{error}</p>}
          <Button type="button" variant="outline" size="sm" onClick={() => router.push("/campaigns")}>
            Back to Campaigns
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6 font-sans max-w-4xl mx-auto">
      <header className="flex flex-col gap-3 border-b border-border/60 pb-5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => router.back()}
          className="w-fit px-2 text-muted-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Edit {campaign.name}
        </h1>
      </header>

      <CampaignForm initialData={campaign} isEdit={true} campaignId={id} />
    </div>
  );
}
