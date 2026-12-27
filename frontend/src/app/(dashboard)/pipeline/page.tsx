"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, Loader2 } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { OutboundSequencesTab } from "@/components/pipeline/OutboundSequencesTab";
import { TemplateEditorTab } from "@/components/pipeline/TemplateEditorTab";
import { SimulatorTab } from "@/components/pipeline/SimulatorTab";
import {
  CONVERSATION_STATUS_LABELS,
  SEVERITY_BADGE_CLASSES,
  STAGE_LABELS,
  TRACK_LABELS,
  TRACK_SHORT_LABELS,
  type ConversationDetailResponse,
  type ConversationFlagRow,
  type ConversationListRow,
  type ConversationStatus,
  type FlagSeverity,
  type FlagStatus,
  type MergeVariableDoc,
  type PipelineAudienceTrack,
  type PipelineFlagRule,
  type PipelineStage,
  type PipelineStageDefinition,
  type PipelineTemplateConfig,
  type WorkspacePipelineSummary,
} from "@/components/pipeline/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type PipelineTab = "sequences" | "inbox" | "template" | "simulator";

const ALL_STAGES: PipelineStage[] = [
  "NEW_INBOUND",
  "ENGAGED",
  "QUALIFYING",
  "PROPOSAL_SENT",
  "BOOKING_INTENT",
  "WON",
  "LOST",
  "HUMAN_HANDOFF",
  "OPTED_OUT",
];

const ALL_STATUSES: ConversationStatus[] = [
  "OPEN",
  "NEEDS_ATTENTION",
  "WAITING_CLIENT",
  "RESOLVED",
  "ARCHIVED",
];

function SalesPipelinePageContent() {
  const searchParams = useSearchParams();
  const initialWsParam = searchParams.get("workspaceId");
  const initialConvParam = searchParams.get("conversationId");

  const [tab, setTab] = useState<PipelineTab>(initialConvParam ? "inbox" : "sequences");
  const [workspaces, setWorkspaces] = useState<WorkspacePipelineSummary[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [conversations, setConversations] = useState<ConversationListRow[]>([]);
  const [kpis, setKpis] = useState({
    openThreads: 0,
    openFlags: 0,
    pendingDrafts: 0,
    bookingOrWonCount: 0,
  });
  const [loadingList, setLoadingList] = useState(false);
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [trackFilter, setTrackFilter] = useState<string>("ALL");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConvParam);

  const [detail, setDetail] = useState<ConversationDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [composerText, setComposerText] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const [showFlagForm, setShowFlagForm] = useState(false);
  const [manualFlagCode, setManualFlagCode] = useState("FOLLOW_UP_URGENT");
  const [manualFlagLabel, setManualFlagLabel] = useState("");
  const [manualFlagSeverity, setManualFlagSeverity] = useState<FlagSeverity>("HIGH");
  const [manualFlagReason, setManualFlagReason] = useState("");
  const [manualFlagPause, setManualFlagPause] = useState(true);

  const [activeTrack, setActiveTrack] = useState<PipelineAudienceTrack>("B2B_BUSINESS");
  const [templates, setTemplates] = useState<Record<PipelineAudienceTrack, PipelineTemplateConfig> | null>(null);
  const [mergeVariables, setMergeVariables] = useState<MergeVariableDoc[]>([]);
  const [defaultsByTrack, setDefaultsByTrack] = useState<
    Record<
      PipelineAudienceTrack,
      { stageDefinitions: PipelineStageDefinition[]; flagRules: PipelineFlagRule[] }
    > | null
  >(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const template = templates?.[activeTrack] ?? null;

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    setError(null);
    try {
      const data = await sameOriginJson<{ workspaces: WorkspacePipelineSummary[] }>(
        "/api/pipeline/summary"
      );
      const list = data.workspaces ?? [];
      setWorkspaces(list);
      setSelectedWorkspaceId((prev) => {
        if (prev && list.some((w) => w.id === prev)) return prev;
        if (initialWsParam && list.some((w) => w.id === initialWsParam)) return initialWsParam;
        return list[0]?.id ?? "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pipeline workspaces.");
    } finally {
      setLoadingSummary(false);
    }
  }, [initialWsParam]);

  const loadConversations = useCallback(async () => {
    if (!selectedWorkspaceId) return;
    setLoadingList(true);
    try {
      const qs = new URLSearchParams();
      if (trackFilter !== "ALL") qs.set("audienceTrack", trackFilter);
      if (stageFilter !== "ALL") qs.set("stage", stageFilter);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (flaggedOnly) qs.set("flaggedOnly", "true");
      if (searchQuery.trim()) qs.set("search", searchQuery.trim());
      qs.set("limit", "50");

      const data = await sameOriginJson<{
        conversations: ConversationListRow[];
        kpis: typeof kpis;
      }>(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations?${qs.toString()}`
      );
      const rows = data.conversations ?? [];
      setConversations(rows);
      if (data.kpis) setKpis(data.kpis);
      setSelectedConvId((prev) => {
        if (prev && rows.some((r) => r.id === prev)) return prev;
        return rows[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversations.");
    } finally {
      setLoadingList(false);
    }
  }, [selectedWorkspaceId, trackFilter, stageFilter, statusFilter, flaggedOnly, searchQuery]);

  const loadConversationDetail = useCallback(
    async (convId: string) => {
      if (!selectedWorkspaceId) return;
      setLoadingDetail(true);
      try {
        const data = await sameOriginJson<ConversationDetailResponse>(
          `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(convId)}`
        );
        setDetail(data);
        setNotesDraft(data.conversation.notes ?? "");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load conversation.");
        setDetail(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [selectedWorkspaceId]
  );

  const loadTemplate = useCallback(async () => {
    if (!selectedWorkspaceId) return;
    try {
      const data = await sameOriginJson<{
        templates: Record<PipelineAudienceTrack, PipelineTemplateConfig>;
        mergeVariables: MergeVariableDoc[];
        defaultsByTrack: Record<
          PipelineAudienceTrack,
          { stageDefinitions: PipelineStageDefinition[]; flagRules: PipelineFlagRule[] }
        >;
      }>(`/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/template`);
      setTemplates(data.templates);
      setMergeVariables(data.mergeVariables ?? []);
      setDefaultsByTrack(data.defaultsByTrack ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load templates.");
    }
  }, [selectedWorkspaceId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!selectedWorkspaceId) return;
    void loadConversations();
    void loadTemplate();
  }, [selectedWorkspaceId, loadConversations, loadTemplate]);

  useEffect(() => {
    if (selectedConvId && selectedWorkspaceId) {
      void loadConversationDetail(selectedConvId);
    } else {
      setDetail(null);
    }
  }, [selectedConvId, selectedWorkspaceId, loadConversationDetail]);

  const patchConversation = async (patch: Record<string, unknown>, message?: string) => {
    if (!selectedWorkspaceId || !selectedConvId) return;
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(selectedConvId)}`,
        { method: "PATCH", body: JSON.stringify(patch) }
      );
      if (message) setNotice(message);
      await Promise.all([loadConversationDetail(selectedConvId), loadConversations()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update conversation.");
    }
  };

  const handleSendReply = async (
    bodyText: string,
    draftId: string | null,
    nextStage?: PipelineStage | null
  ) => {
    if (!selectedWorkspaceId || !selectedConvId || !bodyText.trim()) return;
    setSendingReply(true);
    setError(null);
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(selectedConvId)}/reply`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "SEND_REPLY",
            bodyText: bodyText.trim(),
            draftId,
            nextStage: nextStage || undefined,
          }),
        }
      );
      setComposerText("");
      setNotice(draftId ? "Draft sent." : "Reply sent.");
      await Promise.all([loadConversationDetail(selectedConvId), loadConversations(), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reply.");
    } finally {
      setSendingReply(false);
    }
  };

  const handleDismissDraft = async (draftId: string) => {
    if (!selectedWorkspaceId || !selectedConvId) return;
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(selectedConvId)}/reply`,
        { method: "POST", body: JSON.stringify({ action: "DISMISS_DRAFT", draftId }) }
      );
      setNotice("Draft dismissed.");
      await Promise.all([loadConversationDetail(selectedConvId), loadConversations()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to dismiss draft.");
    }
  };

  const handleRaiseManualFlag = async () => {
    if (!selectedWorkspaceId || !selectedConvId || !manualFlagReason.trim()) return;
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(selectedConvId)}/flags`,
        {
          method: "POST",
          body: JSON.stringify({
            code: manualFlagCode,
            label: manualFlagLabel || manualFlagCode.replace(/_/g, " "),
            severity: manualFlagSeverity,
            reason: manualFlagReason.trim(),
            pauseAutomation: manualFlagPause,
          }),
        }
      );
      setShowFlagForm(false);
      setManualFlagLabel("");
      setManualFlagReason("");
      setNotice("Flag raised.");
      await Promise.all([loadConversationDetail(selectedConvId), loadConversations(), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to raise flag.");
    }
  };

  const handleUpdateFlagStatus = async (
    flag: ConversationFlagRow,
    status: FlagStatus,
    resumeAutomation = false
  ) => {
    if (!selectedWorkspaceId || !selectedConvId) return;
    try {
      await sameOriginJson(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/flags/${encodeURIComponent(flag.id)}`,
        { method: "PATCH", body: JSON.stringify({ status, resumeAutomation }) }
      );
      setNotice(`${flag.code} marked ${status}.`);
      await Promise.all([loadConversationDetail(selectedConvId), loadConversations(), loadSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update flag.");
    }
  };

  const handleSaveTemplate = async () => {
    if (!selectedWorkspaceId || !template || !templates) return;
    setSavingTemplate(true);
    setError(null);
    try {
      const saved = await sameOriginJson<{ template: PipelineTemplateConfig }>(
        `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/template`,
        { method: "PUT", body: JSON.stringify(template) }
      );
      setTemplates({
        B2B_BUSINESS: {
          ...templates.B2B_BUSINESS,
          ignoreUnknownSenders: saved.template.ignoreUnknownSenders,
        },
        VIP_NFC_DINER: {
          ...templates.VIP_NFC_DINER,
          ignoreUnknownSenders: saved.template.ignoreUnknownSenders,
        },
        [activeTrack]: saved.template,
      });
      setNotice(`${TRACK_LABELS[activeTrack]} template saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save template.");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleResetTemplateDefaults = () => {
    if (!template || !templates || !defaultsByTrack) return;
    const trackDefaults = defaultsByTrack[activeTrack];
    setTemplates({
      ...templates,
      [activeTrack]: {
        ...template,
        stageDefinitions: trackDefaults.stageDefinitions.map((s) => ({ ...s })),
        flagRules: trackDefaults.flagRules.map((r) => ({ ...r, keywords: [...r.keywords] })),
      },
    });
    setNotice("Defaults loaded. Click Save to apply.");
  };

  const handleTemplateChange = (next: PipelineTemplateConfig) => {
    if (!templates) return;
    setTemplates({ ...templates, [activeTrack]: next });
  };

  const pendingDraft = detail?.draftReplies.find((d) => d.status === "PENDING_APPROVAL") ?? null;

  return (
    <div className="flex flex-col gap-6 font-sans pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground leading-none">
            Pipeline
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage automated WhatsApp threads, flags, and reply templates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={selectedWorkspaceId || "none"}
            onValueChange={(v) => {
              setSelectedWorkspaceId(v === "none" ? "" : v);
              setSelectedConvId(null);
            }}
            disabled={loadingSummary || workspaces.length === 0}
          >
            <SelectTrigger className="h-9 min-w-[200px] rounded-full text-xs bg-card" aria-label="Workspace">
              <SelectValue placeholder="Select client" />
            </SelectTrigger>
            <SelectContent>
              {workspaces.length === 0 && (
                <SelectItem value="none" disabled>
                  No workspaces
                </SelectItem>
              )}
              {workspaces.map((ws) => (
                <SelectItem key={ws.id} value={ws.id}>
                  {ws.name} ({ws.openFlagCount})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full h-9 px-3.5 text-xs bg-card"
            onClick={() => {
              void loadSummary();
              void loadConversations();
              if (selectedConvId) void loadConversationDetail(selectedConvId);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </header>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <Button type="button" variant="link" size="xs" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <Button type="button" variant="link" size="xs" onClick={() => setError(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as PipelineTab)} className="gap-5">
        <TabsList className="surface-subtle rounded-full p-1 h-auto w-fit gap-1 flex-wrap">
          <TabsTrigger value="sequences" className="rounded-full px-4 py-1.5 text-xs font-semibold data-[state=active]:bg-foreground data-[state=active]:text-background">
            Sequences
          </TabsTrigger>
          <TabsTrigger value="inbox" className="rounded-full px-4 py-1.5 text-xs font-semibold data-[state=active]:bg-foreground data-[state=active]:text-background">
            Reply Signals ({kpis.openFlags})
          </TabsTrigger>
          <TabsTrigger value="template" className="rounded-full px-4 py-1.5 text-xs font-semibold data-[state=active]:bg-foreground data-[state=active]:text-background">
            Scripts &amp; Rules
          </TabsTrigger>
          <TabsTrigger value="simulator" className="rounded-full px-4 py-1.5 text-xs font-semibold data-[state=active]:bg-foreground data-[state=active]:text-background">
            Simulator
          </TabsTrigger>
        </TabsList>

        {!selectedWorkspaceId ? (
          <Card className="surface-card rounded-2xl border-0 py-14">
            <CardContent className="text-center text-xs text-muted-foreground">
              {loadingSummary ? "Loading..." : "Create a client workspace first."}
            </CardContent>
          </Card>
        ) : (
          <>
            <TabsContent value="sequences">
              <OutboundSequencesTab
                workspaceId={selectedWorkspaceId}
                onOpenConversation={(convId) => {
                  setSelectedConvId(convId);
                  setTab("inbox");
                }}
                onDataChanged={() => {
                  void loadSummary();
                  void loadConversations();
                }}
              />
            </TabsContent>

            <TabsContent value="template">
              {template ? (
                <TemplateEditorTab
                  activeTrack={activeTrack}
                  template={template}
                  mergeVariables={mergeVariables}
                  saving={savingTemplate}
                  onTrackChange={setActiveTrack}
                  onChange={handleTemplateChange}
                  onSave={handleSaveTemplate}
                  onResetDefaults={handleResetTemplateDefaults}
                />
              ) : (
                <div className="py-12 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              )}
            </TabsContent>

            <TabsContent value="simulator">
              {template ? (
                <SimulatorTab
                  workspaceId={selectedWorkspaceId}
                  activeTrack={activeTrack}
                  onTrackChange={setActiveTrack}
                  template={template}
                />
              ) : (
                <div className="py-12 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              )}
            </TabsContent>

            <TabsContent value="inbox" className="flex flex-col gap-5">
              {/* KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="surface-card rounded-2xl p-5 flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Open Threads</span>
                  <p className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-foreground">
                    {kpis.openThreads}
                  </p>
                </div>
                <div className="surface-obsidian rounded-2xl p-5 flex flex-col gap-2">
                  <span className="text-xs font-medium opacity-70">Open Flags</span>
                  <p className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight">
                    {kpis.openFlags}
                  </p>
                </div>
                <div className="surface-card rounded-2xl p-5 flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Drafts</span>
                  <p className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-foreground">
                    {kpis.pendingDrafts}
                  </p>
                </div>
                <div className="surface-card rounded-2xl p-5 flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Booking / Won</span>
                  <p className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-foreground">
                    {kpis.bookingOrWonCount}
                  </p>
                </div>
              </div>

              {/* Unified Shadcn Mail Split-Pane Surface */}
              <section className="surface-card rounded-2xl overflow-hidden">
              {/* Filters */}
              <div className="px-4 py-3 border-b border-border flex flex-wrap items-center gap-2">
                <Input
                  type="search"
                  placeholder="Search conversations..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 flex-1 min-w-[200px] rounded-full text-xs bg-muted/50 border-transparent focus-visible:bg-card focus-visible:border-border"
                />
                <Select value={trackFilter} onValueChange={setTrackFilter}>
                  <SelectTrigger className="h-9 w-[155px] rounded-full text-xs bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Lists</SelectItem>
                    <SelectItem value="B2B_BUSINESS">{TRACK_LABELS.B2B_BUSINESS}</SelectItem>
                    <SelectItem value="VIP_NFC_DINER">{TRACK_LABELS.VIP_NFC_DINER}</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={stageFilter} onValueChange={setStageFilter}>
                  <SelectTrigger className="h-9 w-[150px] rounded-full text-xs bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Stages</SelectItem>
                    {ALL_STAGES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {STAGE_LABELS[st]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-9 w-[150px] rounded-full text-xs bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    {ALL_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {CONVERSATION_STATUS_LABELS[st]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-2 h-9 px-3.5 rounded-full border border-border bg-card">
                  <Checkbox
                    id="flagged-only"
                    checked={flaggedOnly}
                    onCheckedChange={(checked) => setFlaggedOnly(checked === true)}
                  />
                  <Label htmlFor="flagged-only" className="text-xs font-medium cursor-pointer">
                    Flagged
                  </Label>
                </div>
              </div>

              {/* Split Pane */}
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[620px]">
                <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-border flex flex-col">
                  <div className="px-4 py-2.5 border-b border-border/60">
                    <span className="text-xs font-semibold text-foreground">
                      Threads ({conversations.length})
                    </span>
                  </div>
                  {loadingList ? (
                    <div className="p-8 flex justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : conversations.length === 0 ? (
                    <p className="p-6 text-center text-xs text-muted-foreground">No conversations</p>
                  ) : (
                    <div className="divide-y divide-border/50 max-h-[640px] overflow-y-auto custom-scrollbar">
                      {conversations.map((conv) => {
                        const selected = conv.id === selectedConvId;
                        return (
                          <button
                            key={conv.id}
                            type="button"
                            onClick={() => {
                              setSelectedConvId(conv.id);
                              if (conv.unreadCount > 0) {
                                void sameOriginJson(
                                  `/api/workspaces/${encodeURIComponent(selectedWorkspaceId)}/pipeline/conversations/${encodeURIComponent(conv.id)}`,
                                  { method: "PATCH", body: JSON.stringify({ markRead: true }) }
                                ).catch(() => {});
                              }
                            }}
                            className={`w-full text-left px-4 py-3 space-y-1.5 transition-colors cursor-pointer ${
                              selected ? "bg-muted/70" : "hover:bg-muted/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-foreground truncate">
                                {conv.contactName || conv.contactPhoneE164}
                              </span>
                              <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                                {STAGE_LABELS[conv.stage]}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {conv.lastMessagePreview || "—"}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {TRACK_SHORT_LABELS[conv.audienceTrack]}
                              </Badge>
                              {conv.openFlagCount > 0 && conv.highestFlagSeverity && (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${SEVERITY_BADGE_CLASSES[conv.highestFlagSeverity]}`}
                                >
                                  {conv.openFlagCount} flag{conv.openFlagCount > 1 ? "s" : ""}
                                </Badge>
                              )}
                              {conv.pendingDraft && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Draft
                                </Badge>
                              )}
                              {conv.automationPaused && (
                                <Badge variant="outline" className="text-[10px] text-amber-600">
                                  Paused
                                </Badge>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-8 py-5 flex flex-col gap-5 min-h-[400px]">
                  <div className="px-5 flex flex-col gap-5">
                    {!selectedConvId ? (
                      <p className="py-16 text-center text-xs text-muted-foreground">
                        Select a conversation
                      </p>
                    ) : loadingDetail || !detail ? (
                      <div className="py-16 flex justify-center">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-base font-bold text-foreground">
                                {detail.conversation.contactName || detail.conversation.contactPhoneE164}
                              </h2>
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {TRACK_SHORT_LABELS[detail.conversation.audienceTrack]}
                              </Badge>
                              <Badge variant="outline" className="text-[10px] font-mono">
                                Auto: {detail.conversation.automatedMessageCount}/3
                              </Badge>
                              <Badge
                                variant="outline"
                                className={
                                  detail.conversation.careWindow.isOpen
                                    ? "text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                    : "text-[10px] text-muted-foreground"
                                }
                              >
                                {detail.conversation.careWindow.isOpen ? "24h open" : "24h closed"}
                              </Badge>
                            </div>
                            <p className="text-xs font-mono text-muted-foreground">
                              {detail.conversation.contactPhoneE164}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Select
                              value={detail.conversation.audienceTrack}
                              onValueChange={(v) =>
                                void patchConversation({ audienceTrack: v }, "Track updated.")
                              }
                            >
                              <SelectTrigger className="h-8 w-[140px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="B2B_BUSINESS">{TRACK_LABELS.B2B_BUSINESS}</SelectItem>
                                <SelectItem value="VIP_NFC_DINER">{TRACK_LABELS.VIP_NFC_DINER}</SelectItem>
                              </SelectContent>
                            </Select>
                            <Select
                              value={detail.conversation.stage}
                              onValueChange={(v) => void patchConversation({ stage: v }, "Stage updated.")}
                            >
                              <SelectTrigger className="h-8 w-[150px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {ALL_STAGES.map((st) => (
                                  <SelectItem key={st} value={st}>
                                    {STAGE_LABELS[st]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                void patchConversation(
                                  { automationPaused: !detail.conversation.automationPaused },
                                  detail.conversation.automationPaused
                                    ? "Automation resumed."
                                    : "Automation paused."
                                )
                              }
                            >
                              {detail.conversation.automationPaused ? "Resume" : "Pause"}
                            </Button>
                          </div>
                        </div>

                        <Separator />

                        {/* Flags */}
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold text-foreground">
                              Flags ({detail.flags.length})
                            </h3>
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              onClick={() => setShowFlagForm((v) => !v)}
                            >
                              {showFlagForm ? "Cancel" : "+ Raise Flag"}
                            </Button>
                          </div>

                          {showFlagForm && (
                            <div className="rounded-lg border border-border/60 bg-background/50 p-3 flex flex-col gap-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <Input
                                  placeholder="CODE"
                                  value={manualFlagCode}
                                  onChange={(e) => setManualFlagCode(e.target.value)}
                                  className="h-8 text-xs font-mono"
                                />
                                <Input
                                  placeholder="Label"
                                  value={manualFlagLabel}
                                  onChange={(e) => setManualFlagLabel(e.target.value)}
                                  className="h-8 text-xs"
                                />
                                <Select
                                  value={manualFlagSeverity}
                                  onValueChange={(v) => setManualFlagSeverity(v as FlagSeverity)}
                                >
                                  <SelectTrigger className="h-8 text-xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="LOW">LOW</SelectItem>
                                    <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                                    <SelectItem value="HIGH">HIGH</SelectItem>
                                    <SelectItem value="CRITICAL">CRITICAL</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <Input
                                placeholder="Reason..."
                                value={manualFlagReason}
                                onChange={(e) => setManualFlagReason(e.target.value)}
                                className="h-8 text-xs"
                              />
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id="flag-pause"
                                    checked={manualFlagPause}
                                    onCheckedChange={(checked) => setManualFlagPause(checked === true)}
                                  />
                                  <Label htmlFor="flag-pause" className="text-xs font-normal cursor-pointer">
                                    Pause auto
                                  </Label>
                                </div>
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={!manualFlagReason.trim()}
                                  onClick={() => void handleRaiseManualFlag()}
                                  className="btn-brand font-semibold"
                                >
                                  Save
                                </Button>
                              </div>
                            </div>
                          )}

                          {detail.flags.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No flags.</p>
                          ) : (
                            detail.flags.map((flag) => (
                              <div
                                key={flag.id}
                                className="rounded-lg border border-border/60 bg-background/50 p-3 space-y-1.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className={`text-[10px] ${SEVERITY_BADGE_CLASSES[flag.severity]}`}
                                    >
                                      {flag.severity}
                                    </Badge>
                                    <span className="text-xs font-semibold text-foreground">
                                      {flag.label}
                                    </span>
                                    <span className="text-[10px] font-mono text-muted-foreground">
                                      {flag.status}
                                    </span>
                                  </div>
                                  {(flag.status === "OPEN" || flag.status === "ACKNOWLEDGED") && (
                                    <div className="flex items-center gap-1">
                                      {flag.status === "OPEN" && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="xs"
                                          onClick={() => void handleUpdateFlagStatus(flag, "ACKNOWLEDGED")}
                                        >
                                          Ack
                                        </Button>
                                      )}
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="xs"
                                        onClick={() => void handleUpdateFlagStatus(flag, "RESOLVED", true)}
                                        className="text-emerald-700 dark:text-emerald-300"
                                      >
                                        Resolve
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="xs"
                                        onClick={() => void handleUpdateFlagStatus(flag, "DISMISSED", true)}
                                      >
                                        Dismiss
                                      </Button>
                                    </div>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground">{flag.reason}</p>
                              </div>
                            ))
                          )}
                        </div>

                        <Separator />

                        {/* Timeline */}
                        <div className="flex flex-col gap-2">
                          <h3 className="text-xs font-semibold text-foreground">Timeline</h3>
                          <div className="rounded-lg border border-border/60 bg-background/50 p-3 flex flex-col gap-2 max-h-[280px] overflow-y-auto">
                            {detail.timeline.length === 0 ? (
                              <p className="text-xs text-muted-foreground text-center py-6">
                                No messages yet.
                              </p>
                            ) : (
                              detail.timeline.map((msg) => (
                                <div
                                  key={msg.id}
                                  className={`flex ${msg.direction === "OUTBOUND" ? "justify-end" : "justify-start"}`}
                                >
                                  <div
                                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 ${
                                      msg.direction === "OUTBOUND"
                                        ? "bg-foreground text-background"
                                        : "surface-subtle text-foreground"
                                    }`}
                                  >
                                    <p className="whitespace-pre-wrap leading-relaxed">
                                      {msg.bodyText}
                                    </p>
                                    <p className={`text-[10px] font-mono ${msg.direction === "OUTBOUND" ? "opacity-65" : "text-muted-foreground"}`}>
                                      {msg.status} · {new Date(msg.timestamp).toLocaleString()}
                                    </p>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        {pendingDraft && (
                          <Card className="border border-amber-500/30 bg-amber-500/5 py-3.5 gap-2.5 shadow-none">
                            <CardContent className="px-4 flex flex-col gap-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  Draft Reply
                                </span>
                                {pendingDraft.suggestedStage && (
                                  <Badge variant="outline" className="text-[10px]">
                                    {STAGE_LABELS[pendingDraft.suggestedStage]}
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs whitespace-pre-wrap leading-relaxed">
                                {pendingDraft.bodyText}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={sendingReply || !detail.conversation.careWindow.isOpen}
                                  onClick={() =>
                                    void handleSendReply(
                                      pendingDraft.bodyText,
                                      pendingDraft.id,
                                      pendingDraft.suggestedStage
                                    )
                                  }
                                  className="btn-brand font-semibold"
                                >
                                  Approve &amp; Send
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() => setComposerText(pendingDraft.bodyText)}
                                >
                                  Edit
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => void handleDismissDraft(pendingDraft.id)}
                                >
                                  Dismiss
                                </Button>
                              </div>
                            </CardContent>
                          </Card>
                        )}

                        <div className="flex flex-col gap-2">
                          <Label htmlFor="pipeline-composer" className="text-xs font-semibold">
                            Reply
                          </Label>
                          <Textarea
                            id="pipeline-composer"
                            rows={3}
                            value={composerText}
                            onChange={(e) => setComposerText(e.target.value)}
                            placeholder={
                              detail.conversation.careWindow.isOpen
                                ? "Write reply..."
                                : "24h window closed — use an approved template."
                            }
                            className="text-xs"
                          />
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {composerText.length}/4096
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              disabled={
                                sendingReply ||
                                !composerText.trim() ||
                                !detail.conversation.careWindow.isOpen
                              }
                              onClick={() => void handleSendReply(composerText, null, null)}
                              className="btn-brand font-semibold"
                            >
                              {sendingReply ? "Sending..." : "Send"}
                            </Button>
                          </div>
                        </div>

                        <Separator />

                        <div className="flex flex-col gap-2">
                          <Label htmlFor="pipeline-notes" className="text-xs font-semibold">
                            Notes
                          </Label>
                          <Textarea
                            id="pipeline-notes"
                            rows={2}
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                            placeholder="Internal notes..."
                            className="text-xs"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void patchConversation({ notes: notesDraft }, "Notes saved.")}
                            className="w-fit"
                          >
                            Save Notes
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
              </section>
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

export default function SalesPipelinePage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <SalesPipelinePageContent />
    </Suspense>
  );
}
