"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import {
  SEQUENCE_STATUS_BADGE_CLASSES,
  SEQUENCE_STATUS_LABELS,
  SEVERITY_BADGE_CLASSES,
  TRACK_LABELS,
  TRACK_SHORT_LABELS,
  type EnrollOptionCampaign,
  type EnrollOptionMetaTemplate,
  type OutboundSequenceRow,
  type OutboundSequenceStatus,
} from "./types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

interface OutboundSequencesTabProps {
  workspaceId: string;
  onOpenConversation: (conversationId: string) => void;
  onDataChanged: () => void;
}

interface SequenceKpis {
  totalEnrolled: number;
  activeCount: number;
  repliedHandedOffCount: number;
  completedCount: number;
  optedOutCount: number;
  hotSignalCount: number;
}

interface EnrollSummary {
  campaignName: string;
  accountPhone: string;
  metaTemplateName: string;
  enrolledCount: number;
  skippedAlreadyEnrolled: number;
  skippedSuppressed: number;
  skippedReplied: number;
  skippedInvalidPhone: number;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "ALL", label: "All Statuses" },
  { value: "ACTIVE", label: "Active" },
  { value: "REPLIED_HANDED_OFF", label: "Replied (Meta)" },
  { value: "COMPLETED", label: "Completed" },
  { value: "PAUSED", label: "Paused" },
  { value: "STOPPED_MANUAL", label: "Stopped" },
  { value: "OPTED_OUT", label: "Opted Out" },
];

export function OutboundSequencesTab({
  workspaceId,
  onOpenConversation,
  onDataChanged,
}: OutboundSequencesTabProps) {
  const [sequences, setSequences] = useState<OutboundSequenceRow[]>([]);
  const [kpis, setKpis] = useState<SequenceKpis>({
    totalEnrolled: 0,
    activeCount: 0,
    repliedHandedOffCount: 0,
    completedCount: 0,
    optedOutCount: 0,
    hotSignalCount: 0,
  });
  const [campaigns, setCampaigns] = useState<EnrollOptionCampaign[]>([]);
  const [optedInCount, setOptedInCount] = useState(0);
  const [metaTemplates, setMetaTemplates] = useState<EnrollOptionMetaTemplate[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [trackFilter, setTrackFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Enroll form
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [selectedTrack, setSelectedTrack] = useState<"B2B_BUSINESS" | "VIP_NFC_DINER" | "BOTH">("BOTH");
  const [selectedMetaTplId, setSelectedMetaTplId] = useState("");
  const [maxTouches, setMaxTouches] = useState(3);
  const [enrolling, setEnrolling] = useState(false);

  const loadSequences = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (trackFilter !== "ALL") qs.set("audienceTrack", trackFilter);
      if (searchQuery.trim()) qs.set("search", searchQuery.trim());

      const data = await sameOriginJson<{
        sequences: OutboundSequenceRow[];
        kpis: SequenceKpis;
        options: {
          campaigns: EnrollOptionCampaign[];
          optedInSubscriberCount: number;
          metaTemplates: EnrollOptionMetaTemplate[];
        };
      }>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/pipeline/sequences?${qs.toString()}`
      );
      setSequences(data.sequences ?? []);
      setKpis(data.kpis);
      const cList = data.options?.campaigns ?? [];
      const tList = data.options?.metaTemplates ?? [];
      setCampaigns(cList);
      setOptedInCount(data.options?.optedInSubscriberCount ?? 0);
      setMetaTemplates(tList);
      setSelectedCampaignId((prev) => (prev && cList.some((c) => c.id === prev) ? prev : cList[0]?.id ?? ""));
      setSelectedMetaTplId((prev) => (prev && tList.some((t) => t.id === prev) ? prev : tList[0]?.id ?? ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load outbound sequences.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId, statusFilter, trackFilter, searchQuery]);

  useEffect(() => {
    void loadSequences();
  }, [loadSequences]);

  const handleEnroll = async () => {
    if (!selectedCampaignId || !selectedMetaTplId) return;
    setEnrolling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{ ok: boolean; summary: EnrollSummary }>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/pipeline/sequences`,
        {
          method: "POST",
          body: JSON.stringify({
            campaignId: selectedCampaignId,
            audienceTrack: selectedTrack,
            metaTemplateId: selectedMetaTplId,
            maxTouches,
          }),
        }
      );
      const s = res.summary;
      setNotice(
        `Enrolled ${s.enrolledCount} lead(s) into "${s.campaignName}" via ${s.accountPhone}. Skipped: ${s.skippedAlreadyEnrolled} already enrolled, ${s.skippedSuppressed} suppressed, ${s.skippedReplied} already replied, ${s.skippedInvalidPhone} invalid phone.`
      );
      await loadSequences();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrollment failed.");
    } finally {
      setEnrolling(false);
    }
  };

  const handleAction = async (seqId: string, action: "PAUSE" | "RESUME" | "STOP") => {
    setError(null);
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/pipeline/sequences/${encodeURIComponent(seqId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action }),
        }
      );
      setNotice(`Sequence ${action.toLowerCase()}d.`);
      await loadSequences();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Active Outbound</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">{kpis.activeCount}</p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Replied to Meta</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {kpis.repliedHandedOffCount}
            </p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Hot ROI Signals</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">{kpis.hotSignalCount}</p>
          </CardContent>
        </Card>
        <Card className="app-glass border shadow-none py-4 gap-1">
          <CardContent className="px-5 flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Completed (3/3)</span>
            <p className="text-2xl font-bold tabular-nums text-foreground">{kpis.completedCount}</p>
          </CardContent>
        </Card>
      </div>

      {/* Enroll Campaign Card */}
      <Card className="app-glass border shadow-none py-5 gap-4">
        <CardHeader className="px-5">
          <CardTitle className="text-sm font-semibold">
            Launch 3-Touch Outbound Invitation Sequence
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            HyprLead sends up to 3 spaced invitations per lead. The moment a lead replies, follow-ups cancel automatically so Meta Business Suite handles the conversation.
          </p>
        </CardHeader>
        <Separator />
        <CardContent className="px-5 flex flex-col gap-4">
          {campaigns.length === 0 || metaTemplates.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {campaigns.length === 0
                ? "Link an active campaign to this workspace first."
                : "Connect a WhatsApp Cloud API account and sync at least one APPROVED Meta template first."}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Campaign</Label>
                <Select value={selectedCampaignId} onValueChange={setSelectedCampaignId}>
                  <SelectTrigger className="w-full h-9 text-xs">
                    <SelectValue placeholder="Select campaign" />
                  </SelectTrigger>
                  <SelectContent>
                    {campaigns.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} ({c.leadCount} leads)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Audience</Label>
                <Select
                  value={selectedTrack}
                  onValueChange={(v) =>
                    setSelectedTrack(v as "B2B_BUSINESS" | "VIP_NFC_DINER" | "BOTH")
                  }
                >
                  <SelectTrigger className="w-full h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOTH">B2B + NFC ({optedInCount} VIP)</SelectItem>
                    <SelectItem value="B2B_BUSINESS">B2B Businesses Only</SelectItem>
                    <SelectItem value="VIP_NFC_DINER">
                      NFC Card Diners ({optedInCount})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Approved Meta Template</Label>
                <Select value={selectedMetaTplId} onValueChange={setSelectedMetaTplId}>
                  <SelectTrigger className="w-full h-9 text-xs">
                    <SelectValue placeholder="Select template" />
                  </SelectTrigger>
                  <SelectContent>
                    {metaTemplates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name} ({t.whatsappAccount.displayPhoneNumber})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex flex-col gap-1.5 w-20">
                  <Label className="text-xs text-muted-foreground">Touches</Label>
                  <Input
                    type="number"
                    min={1}
                    max={3}
                    value={maxTouches}
                    onChange={(e) =>
                      setMaxTouches(Math.max(1, Math.min(3, Number(e.target.value) || 3)))
                    }
                    className="h-9 text-xs tabular-nums"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={enrolling || !selectedCampaignId || !selectedMetaTplId}
                  onClick={() => void handleEnroll()}
                  className="btn-brand h-9 flex-1 font-semibold"
                >
                  {enrolling ? "Enrolling..." : "Enroll & Queue"}
                </Button>
              </div>
            </div>
          )}

          {notice && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {notice}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          placeholder="Search enrolled leads..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="h-9 flex-1 min-w-[200px] text-xs app-glass"
        />
        <Select value={trackFilter} onValueChange={setTrackFilter}>
          <SelectTrigger className="h-9 w-[155px] text-xs app-glass">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Lists</SelectItem>
            <SelectItem value="B2B_BUSINESS">{TRACK_LABELS.B2B_BUSINESS}</SelectItem>
            <SelectItem value="VIP_NFC_DINER">{TRACK_LABELS.VIP_NFC_DINER}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-[160px] text-xs app-glass">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Sequences List */}
      <Card className="app-glass border shadow-none py-0 gap-0 overflow-hidden">
        <CardHeader className="px-5 py-3 border-b border-border/60">
          <CardTitle className="text-xs font-semibold">
            Enrolled Leads ({sequences.length} / {kpis.totalEnrolled} total)
          </CardTitle>
        </CardHeader>
        {loading ? (
          <div className="p-10 flex justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : sequences.length === 0 ? (
          <p className="p-10 text-center text-xs text-muted-foreground">
            No leads enrolled yet. Pick a campaign and Meta template above to start your 3-touch invitation sequence.
          </p>
        ) : (
          <div className="divide-y divide-border/60 max-h-[600px] overflow-y-auto">
            {sequences.map((seq) => (
              <div
                key={seq.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-foreground truncate">
                      {seq.contactName || seq.contactPhoneE164}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {TRACK_SHORT_LABELS[seq.audienceTrack]}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${SEQUENCE_STATUS_BADGE_CLASSES[seq.status as OutboundSequenceStatus]}`}
                    >
                      {SEQUENCE_STATUS_LABELS[seq.status as OutboundSequenceStatus] ?? seq.status}
                    </Badge>
                    <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                      Touch {seq.touchesSent}/{seq.maxTouches}
                    </span>
                    {seq.conversation && seq.conversation.openFlagCount > 0 && seq.conversation.highestFlagSeverity && (
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${SEVERITY_BADGE_CLASSES[seq.conversation.highestFlagSeverity]}`}
                      >
                        {seq.conversation.openFlagCount} flag{seq.conversation.openFlagCount > 1 ? "s" : ""}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground font-mono truncate">
                    {seq.contactPhoneE164} · {seq.campaign.name}
                    {seq.nextTouchDueAt && seq.status === "ACTIVE"
                      ? ` · Next touch: ${new Date(seq.nextTouchDueAt).toLocaleString()}`
                      : seq.stopReason
                        ? ` · ${seq.stopReason}`
                        : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {seq.conversation && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onOpenConversation(seq.conversation!.id)}
                    >
                      View Signal
                    </Button>
                  )}
                  {seq.status === "ACTIVE" && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleAction(seq.id, "PAUSE")}
                      >
                        Pause
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleAction(seq.id, "STOP")}
                      >
                        Stop
                      </Button>
                    </>
                  )}
                  {seq.status === "PAUSED" && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleAction(seq.id, "RESUME")}
                      >
                        Resume
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleAction(seq.id, "STOP")}
                      >
                        Stop
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
