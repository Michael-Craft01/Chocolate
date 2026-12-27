"use client";

import { useState } from "react";
import type {
  ConversationReplyMode,
  FlagSeverity,
  MergeVariableDoc,
  PipelineAudienceTrack,
  PipelineFlagRule,
  PipelineStage,
  PipelineTemplateConfig,
} from "./types";
import { STAGE_LABELS, TRACK_LABELS } from "./types";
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

interface TemplateEditorTabProps {
  activeTrack: PipelineAudienceTrack;
  template: PipelineTemplateConfig;
  mergeVariables: MergeVariableDoc[];
  saving: boolean;
  onTrackChange: (track: PipelineAudienceTrack) => void;
  onChange: (next: PipelineTemplateConfig) => void;
  onSave: () => Promise<void>;
  onResetDefaults: () => void;
}

const TARGET_STAGE_OPTIONS: PipelineStage[] = [
  "NEW_INBOUND",
  "ENGAGED",
  "QUALIFYING",
  "PROPOSAL_SENT",
  "BOOKING_INTENT",
  "WON",
  "LOST",
  "HUMAN_HANDOFF",
];

const SEVERITY_OPTIONS: FlagSeverity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export function TemplateEditorTab({
  activeTrack,
  template,
  mergeVariables,
  saving,
  onTrackChange,
  onChange,
  onSave,
  onResetDefaults,
}: TemplateEditorTabProps) {
  const visibleVariables = mergeVariables.filter(
    (v) => !v.tracks || v.tracks.includes(activeTrack)
  );
  const [newRuleCode, setNewRuleCode] = useState("");
  const [newRuleLabel, setNewRuleLabel] = useState("");
  const [newRuleSeverity, setNewRuleSeverity] = useState<FlagSeverity>("MEDIUM");
  const [newRuleKeywords, setNewRuleKeywords] = useState("");
  const [newRuleError, setNewRuleError] = useState<string | null>(null);

  const insertVariable = (token: string) => {
    const nextBody = template.templateBody
      ? `${template.templateBody}${template.templateBody.endsWith(" ") || template.templateBody.endsWith("\n") ? "" : " "}${token}`
      : token;
    onChange({ ...template, templateBody: nextBody });
  };

  const updateStageField = (
    idx: number,
    field: "label" | "goal" | "guidance",
    value: string
  ) => {
    const next = template.stageDefinitions.map((s, i) =>
      i === idx ? { ...s, [field]: value } : s
    );
    onChange({ ...template, stageDefinitions: next });
  };

  const updateFlagRule = (idx: number, patch: Partial<PipelineFlagRule>) => {
    const next = template.flagRules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({ ...template, flagRules: next });
  };

  const removeFlagRule = (idx: number) => {
    onChange({
      ...template,
      flagRules: template.flagRules.filter((_, i) => i !== idx),
    });
  };

  const addCustomFlagRule = () => {
    setNewRuleError(null);
    const cleanedCode = newRuleCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(cleanedCode)) {
      setNewRuleError("Use uppercase A-Z, 0-9, or _ (starting with a letter).");
      return;
    }
    if (template.flagRules.some((r) => r.code === cleanedCode)) {
      setNewRuleError(`"${cleanedCode}" already exists.`);
      return;
    }
    const keywords = newRuleKeywords
      .split(",")
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2);
    const created: PipelineFlagRule = {
      code: cleanedCode,
      label: newRuleLabel.trim() || cleanedCode.replace(/_/g, " "),
      description: "",
      severity: newRuleSeverity,
      keywords,
      pauseAutomation: newRuleSeverity === "HIGH" || newRuleSeverity === "CRITICAL",
      notifyAdmin: newRuleSeverity === "HIGH" || newRuleSeverity === "CRITICAL",
      targetStage: null,
      enabled: true,
    };
    onChange({ ...template, flagRules: [...template.flagRules, created] });
    setNewRuleCode("");
    setNewRuleLabel("");
    setNewRuleKeywords("");
    setNewRuleSeverity("MEDIUM");
  };

  return (
    <div className="flex flex-col gap-6">
      <Card className="surface-card rounded-2xl border-0 py-5 gap-4">
        <CardHeader className="px-5 flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
          <div className="flex flex-wrap items-center gap-2">
            {(["B2B_BUSINESS", "VIP_NFC_DINER"] as PipelineAudienceTrack[]).map((track) => (
              <Button
                key={track}
                type="button"
                variant={activeTrack === track ? "default" : "outline"}
                size="sm"
                onClick={() => onTrackChange(track)}
                className={
                  activeTrack === track
                    ? "rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold"
                    : "rounded-full"
                }
              >
                {TRACK_LABELS[track]}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={onResetDefaults} className="rounded-full">
              Reset
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void onSave()}
              className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
            >
              {saving ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardHeader>
        <Separator />
        <CardContent className="px-5 flex flex-col gap-4">
          <div className="flex items-start gap-2.5 rounded-md border border-border/60 bg-background/50 p-3">
            <Checkbox
              id="ignore-unknown-senders"
              className="mt-0.5"
              checked={template.ignoreUnknownSenders}
              onCheckedChange={(checked) =>
                onChange({ ...template, ignoreUnknownSenders: checked === true })
              }
            />
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="ignore-unknown-senders" className="text-xs font-semibold cursor-pointer">
                Ignore unknown numbers
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Skip numbers not on our B2B Lead or NFC Card lists so the restaurant handles them manually.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Name</Label>
              <Input
                type="text"
                value={template.name}
                onChange={(e) => onChange({ ...template, name: e.target.value })}
                className="h-9 text-xs"
                maxLength={100}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Reply Mode</Label>
              <Select
                value={template.replyMode}
                onValueChange={(v) =>
                  onChange({ ...template, replyMode: v as ConversationReplyMode })
                }
              >
                <SelectTrigger className="w-full h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PASSIVE_FLAG_ONLY">Passive: Stop &amp; Flag Only (Recommended)</SelectItem>
                  <SelectItem value="DRAFT_ONLY">Draft for Approval</SelectItem>
                  <SelectItem value="AUTO_SEND_UNFLAGGED">Auto-Send Unflagged</SelectItem>
                  <SelectItem value="MANUAL_ONLY">Manual Only</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Max Auto (1-3)</Label>
              <Input
                type="number"
                min={1}
                max={3}
                value={template.maxAutoRepliesPerThread}
                onChange={(e) =>
                  onChange({
                    ...template,
                    maxAutoRepliesPerThread: Math.max(1, Math.min(3, Number(e.target.value) || 3)),
                  })
                }
                className="h-9 text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Cooldown (sec)</Label>
              <Input
                type="number"
                min={0}
                max={3600}
                value={template.autoReplyCooldownSeconds}
                onChange={(e) =>
                  onChange({
                    ...template,
                    autoReplyCooldownSeconds: Math.max(
                      0,
                      Math.min(3600, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="h-9 text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">End Emoji</Label>
              <Input
                type="text"
                value={template.endEmoji}
                onChange={(e) => onChange({ ...template, endEmoji: e.target.value })}
                className="h-9 text-xs"
                maxLength={12}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Alert Webhook (HTTPS)</Label>
              <Input
                type="url"
                placeholder="https://hooks.example.com/alerts"
                value={template.alertWebhookUrl ?? ""}
                onChange={(e) =>
                  onChange({ ...template, alertWebhookUrl: e.target.value || null })
                }
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Admin WhatsApp Alert</Label>
              <Input
                type="text"
                placeholder="+263771234567"
                value={template.alertWhatsAppPhoneE164 ?? ""}
                onChange={(e) =>
                  onChange({ ...template, alertWhatsAppPhoneE164: e.target.value || null })
                }
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="pipeline-template-body" className="text-xs text-muted-foreground">
                Template Body
              </Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleVariables.map((v) => (
                  <Button
                    key={v.key}
                    type="button"
                    variant="outline"
                    size="xs"
                    title={v.description}
                    onClick={() => insertVariable(v.key)}
                    className="font-mono text-[10px] h-6"
                  >
                    {v.key}
                  </Button>
                ))}
              </div>
            </div>
            <Textarea
              id="pipeline-template-body"
              rows={5}
              value={template.templateBody}
              onChange={(e) => onChange({ ...template, templateBody: e.target.value })}
              className="text-xs font-mono leading-relaxed"
              placeholder="Touch 1 outbound invitation (Day 0)..."
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="pipeline-touch2-body" className="text-xs text-muted-foreground">
                  Touch 2 Follow-Up (If No Reply)
                </Label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Delay (days)</span>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    value={template.touch2DelayDays}
                    onChange={(e) =>
                      onChange({
                        ...template,
                        touch2DelayDays: Math.max(1, Math.min(30, Number(e.target.value) || 2)),
                      })
                    }
                    className="h-7 w-16 text-xs tabular-nums"
                  />
                </div>
              </div>
              <Textarea
                id="pipeline-touch2-body"
                rows={4}
                value={template.touch2TemplateBody}
                onChange={(e) => onChange({ ...template, touch2TemplateBody: e.target.value })}
                className="text-xs font-mono leading-relaxed"
                placeholder="Touch 2 follow-up script..."
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="pipeline-touch3-body" className="text-xs text-muted-foreground">
                  Touch 3 Final Invite (Then Stop)
                </Label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Delay (days)</span>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    value={template.touch3DelayDays}
                    onChange={(e) =>
                      onChange({
                        ...template,
                        touch3DelayDays: Math.max(1, Math.min(30, Number(e.target.value) || 3)),
                      })
                    }
                    className="h-7 w-16 text-xs tabular-nums"
                  />
                </div>
              </div>
              <Textarea
                id="pipeline-touch3-body"
                rows={4}
                value={template.touch3TemplateBody}
                onChange={(e) => onChange({ ...template, touch3TemplateBody: e.target.value })}
                className="text-xs font-mono leading-relaxed"
                placeholder="Touch 3 final invitation script..."
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pipeline-system-instructions" className="text-xs text-muted-foreground">
              System Guardrails
            </Label>
            <Textarea
              id="pipeline-system-instructions"
              rows={4}
              value={template.systemInstructions}
              onChange={(e) => onChange({ ...template, systemInstructions: e.target.value })}
              className="text-xs leading-relaxed"
              placeholder="Tone, forbidden claims, escalation rules..."
            />
          </div>
        </CardContent>
      </Card>

      {/* Stage Playbook */}
      <Card className="surface-card rounded-2xl border-0 py-5 gap-4">
        <CardHeader className="px-5">
          <CardTitle className="text-sm font-semibold">Stage Playbook</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="px-5 flex flex-col gap-3">
          {template.stageDefinitions.map((stageDef, idx) => (
            <div
              key={stageDef.stage}
              className="rounded-lg border border-border/60 bg-background/50 p-4 flex flex-col gap-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <Badge variant="outline" className="w-fit font-mono text-[10px]">
                    {stageDef.stage}
                  </Badge>
                  <Input
                    type="text"
                    value={stageDef.label}
                    onChange={(e) => updateStageField(idx, "label", e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="md:col-span-2 flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Goal</Label>
                  <Input
                    type="text"
                    value={stageDef.goal}
                    onChange={(e) => updateStageField(idx, "goal", e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-[11px] text-muted-foreground">Guidance</Label>
                <Textarea
                  rows={2}
                  value={stageDef.guidance}
                  onChange={(e) => updateStageField(idx, "guidance", e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Flag Rules */}
      <Card className="surface-card rounded-2xl border-0 py-5 gap-4">
        <CardHeader className="px-5">
          <CardTitle className="text-sm font-semibold">Flag Rules</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="px-5 flex flex-col gap-3">
          {template.flagRules.map((rule, idx) => (
            <div
              key={rule.code}
              className="rounded-lg border border-border/60 bg-background/50 p-4 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={rule.enabled}
                    onCheckedChange={(checked) => updateFlagRule(idx, { enabled: checked === true })}
                    aria-label={`Enable ${rule.code}`}
                  />
                  <span className="font-mono text-xs font-semibold text-foreground">
                    {rule.code}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => removeFlagRule(idx)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  Remove
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Label</Label>
                  <Input
                    type="text"
                    value={rule.label}
                    onChange={(e) => updateFlagRule(idx, { label: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Severity</Label>
                  <Select
                    value={rule.severity}
                    onValueChange={(v) => updateFlagRule(idx, { severity: v as FlagSeverity })}
                  >
                    <SelectTrigger className="w-full h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SEVERITY_OPTIONS.map((sev) => (
                        <SelectItem key={sev} value={sev}>
                          {sev}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Move Stage</Label>
                  <Select
                    value={rule.targetStage ?? "none"}
                    onValueChange={(v) =>
                      updateFlagRule(idx, {
                        targetStage: v === "none" ? null : (v as PipelineStage),
                      })
                    }
                  >
                    <SelectTrigger className="w-full h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Keep current</SelectItem>
                      {TARGET_STAGE_OPTIONS.map((st) => (
                        <SelectItem key={st} value={st}>
                          {STAGE_LABELS[st]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <Label className="text-[11px] text-muted-foreground">Keywords (comma-separated)</Label>
                <Input
                  type="text"
                  value={rule.keywords.join(", ")}
                  onChange={(e) =>
                    updateFlagRule(idx, {
                      keywords: e.target.value
                        .split(",")
                        .map((k) => k.trim().toLowerCase())
                        .filter(Boolean),
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-5">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`pause-${rule.code}`}
                    checked={rule.pauseAutomation}
                    onCheckedChange={(checked) =>
                      updateFlagRule(idx, { pauseAutomation: checked === true })
                    }
                  />
                  <Label htmlFor={`pause-${rule.code}`} className="text-xs font-normal cursor-pointer">
                    Pause auto-replies
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`notify-${rule.code}`}
                    checked={rule.notifyAdmin}
                    onCheckedChange={(checked) =>
                      updateFlagRule(idx, { notifyAdmin: checked === true })
                    }
                  />
                  <Label htmlFor={`notify-${rule.code}`} className="text-xs font-normal cursor-pointer">
                    Admin alert
                  </Label>
                </div>
              </div>
            </div>
          ))}

          {/* Add Custom Flag Rule */}
          <Separator />
          <div className="flex flex-col gap-3 pt-1">
            <p className="text-xs font-semibold text-foreground">Add Rule</p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <Input
                type="text"
                placeholder="CODE (e.g. VIP_EVENT)"
                value={newRuleCode}
                onChange={(e) => setNewRuleCode(e.target.value)}
                className="h-8 text-xs font-mono"
              />
              <Input
                type="text"
                placeholder="Label"
                value={newRuleLabel}
                onChange={(e) => setNewRuleLabel(e.target.value)}
                className="h-8 text-xs"
              />
              <Select
                value={newRuleSeverity}
                onValueChange={(v) => setNewRuleSeverity(v as FlagSeverity)}
              >
                <SelectTrigger className="w-full h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEVERITY_OPTIONS.map((sev) => (
                    <SelectItem key={sev} value={sev}>
                      {sev}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="text"
                placeholder="keywords, comma, separated"
                value={newRuleKeywords}
                onChange={(e) => setNewRuleKeywords(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            {newRuleError && <p className="text-xs text-red-600">{newRuleError}</p>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addCustomFlagRule}
              className="w-fit"
            >
              Add Flag Rule
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
