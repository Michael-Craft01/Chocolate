"use client";

import { useState } from "react";
import { sameOriginJson } from "@/lib/api";
import type {
  PipelineAudienceTrack,
  PipelineStage,
  PipelineTemplateConfig,
  SimulationResult,
} from "./types";
import { SEVERITY_BADGE_CLASSES, STAGE_LABELS, TRACK_LABELS } from "./types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";

interface SimulatorTabProps {
  workspaceId: string;
  activeTrack: PipelineAudienceTrack;
  onTrackChange: (track: PipelineAudienceTrack) => void;
  template: PipelineTemplateConfig;
}

const SIM_STAGES: PipelineStage[] = [
  "NEW_INBOUND",
  "ENGAGED",
  "QUALIFYING",
  "PROPOSAL_SENT",
  "BOOKING_INTENT",
  "HUMAN_HANDOFF",
];

export function SimulatorTab({
  workspaceId,
  activeTrack,
  onTrackChange,
  template,
}: SimulatorTabProps) {
  const [currentStage, setCurrentStage] = useState<PipelineStage>("NEW_INBOUND");
  const [contactName, setContactName] = useState("Rudo");
  const [businessName, setBusinessName] = useState("ZimTech Offices");
  const [campaignName, setCampaignName] = useState("Friday Corporate Platters");
  const [sampleMessage, setSampleMessage] = useState(
    "Hi! We want to book Friday lunch platters for 25 people. How much is it and can I speak to a manager?"
  );
  const [useUnsavedEdits, setUseUnsavedEdits] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);

  const runSimulation = async () => {
    setRunning(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        audienceTrack: activeTrack,
        sampleMessage,
        contactName,
        businessName,
        campaignName,
        currentStage,
      };
      if (useUnsavedEdits) {
        payload.templateOverride = {
          audienceTrack: activeTrack,
          name: template.name,
          isActive: template.isActive,
          ignoreUnknownSenders: template.ignoreUnknownSenders,
          endEmoji: template.endEmoji,
          replyMode: template.replyMode,
          systemInstructions: template.systemInstructions,
          templateBody: template.templateBody,
          touch2TemplateBody: template.touch2TemplateBody,
          touch3TemplateBody: template.touch3TemplateBody,
          touch2DelayDays: template.touch2DelayDays,
          touch3DelayDays: template.touch3DelayDays,
          stageDefinitions: template.stageDefinitions,
          flagRules: template.flagRules,
          maxAutoRepliesPerThread: template.maxAutoRepliesPerThread,
          autoReplyCooldownSeconds: template.autoReplyCooldownSeconds,
          alertWebhookUrl: template.alertWebhookUrl,
          alertWhatsAppPhoneE164: template.alertWhatsAppPhoneE164,
        };
      }
      const data = await sameOriginJson<SimulationResult>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/pipeline/simulate`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <Card className="surface-card rounded-2xl border-0 py-5 gap-4">
        <CardHeader className="px-5">
          <CardTitle className="text-sm font-semibold">Simulator</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="px-5 flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Audience Track</Label>
              <Select
                value={activeTrack}
                onValueChange={(v) => onTrackChange(v as PipelineAudienceTrack)}
              >
                <SelectTrigger className="w-full h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="B2B_BUSINESS">{TRACK_LABELS.B2B_BUSINESS}</SelectItem>
                  <SelectItem value="VIP_NFC_DINER">{TRACK_LABELS.VIP_NFC_DINER}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Campaign</Label>
              <Input
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Stage</Label>
              <Select
                value={currentStage}
                onValueChange={(v) => setCurrentStage(v as PipelineStage)}
              >
                <SelectTrigger className="w-full h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SIM_STAGES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {STAGE_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Contact</Label>
              <Input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Business</Label>
              <Input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Sample Reply</Label>
            <Textarea
              rows={5}
              value={sampleMessage}
              onChange={(e) => setSampleMessage(e.target.value)}
              className="text-xs leading-relaxed"
              placeholder="Type a sample client WhatsApp message..."
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="sim-unsaved"
              checked={useUnsavedEdits}
              onCheckedChange={(checked) => setUseUnsavedEdits(checked === true)}
            />
            <Label htmlFor="sim-unsaved" className="text-xs font-normal cursor-pointer">
              Include unsaved editor edits
            </Label>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <Button
            type="button"
            size="sm"
            disabled={running || !sampleMessage.trim()}
            onClick={() => void runSimulation()}
            className="rounded-full bg-foreground text-background hover:bg-foreground/90 w-fit font-semibold px-4"
          >
            {running ? "Running..." : "Run Simulation"}
          </Button>
        </CardContent>
      </Card>

      <Card className="surface-card rounded-2xl border-0 py-5 gap-4">
        <CardHeader className="px-5">
          <CardTitle className="text-sm font-semibold">Output</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="px-5">
          {!result ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              Run a simulation to inspect flags and reply output.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-md border border-border/60 bg-background/50 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Stage</p>
                  <p className="font-semibold text-foreground mt-1">
                    {STAGE_LABELS[result.suggestedStage] ?? result.suggestedStage}
                  </p>
                </div>
                <div className="rounded-md border border-border/60 bg-background/50 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Source</p>
                  <p className="font-mono font-semibold text-foreground mt-1">
                    {result.generationSource}
                  </p>
                </div>
              </div>

              {result.summary && <p className="text-xs text-muted-foreground">{result.summary}</p>}

              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-foreground">
                  Flags ({result.flags.length})
                </p>
                {result.flags.length === 0 ? (
                  <p className="text-xs text-muted-foreground">None triggered.</p>
                ) : (
                  result.flags.map((f) => (
                    <div
                      key={f.code}
                      className="rounded-md border border-border/60 bg-background/50 p-3 space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${SEVERITY_BADGE_CLASSES[f.severity]}`}
                        >
                          {f.severity}
                        </Badge>
                        <span className="text-xs font-semibold text-foreground">{f.label}</span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {f.source}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">{f.reason}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-md border border-border/60 bg-background/50 p-3 space-y-1.5">
                <p className="text-xs font-semibold text-foreground">
                  Auto-Send:{" "}
                  <span
                    className={
                      result.autoSendDecision.allowed ? "text-emerald-600" : "text-amber-600"
                    }
                  >
                    {result.autoSendDecision.allowed ? "ALLOWED" : "HELD"}
                  </span>
                </p>
                {result.autoSendDecision.reasons.length > 0 && (
                  <ul className="list-disc pl-4 text-xs text-muted-foreground space-y-0.5">
                    {result.autoSendDecision.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>

              {result.outboundPreview && result.outboundPreview.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    3-Touch Outbound Preview
                  </p>
                  {result.outboundPreview.map((t) => (
                    <div
                      key={t.touchNumber}
                      className="rounded-md border border-border/60 bg-background/50 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-foreground">
                          Touch {t.touchNumber} · {t.delayLabel}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          Dashes: {t.styleChecks.hasAiDashes ? "FAIL" : "0"} · End emoji:{" "}
                          {t.styleChecks.endsWithSingleEmoji ? "OK" : "CHECK"}
                        </span>
                      </div>
                      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                        {t.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    Optional Reply Draft (Meta handles live replies in Passive Mode)
                  </p>
                  {result.styleChecks && (
                    <span className="text-[10px] font-mono text-muted-foreground">
                      Dashes: {result.styleChecks.hasAiDashes ? "FAIL" : "0"} · End emoji:{" "}
                      {result.styleChecks.endsWithSingleEmoji ? "OK" : "CHECK"}
                    </span>
                  )}
                </div>
                <div className="rounded-md border border-border/60 bg-background/50 p-3 text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                  {result.replyText || "(none)"}
                </div>
                {result.aiError && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Fallback used: {result.aiError}
                  </p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
