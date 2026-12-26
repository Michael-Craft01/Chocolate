"use client";

import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import {
  ExternalLink,
  MessageSquare,
  FileDown,
  Phone,
  Globe,
  Calendar,
  Building2,
  Check,
  Trash2,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Zap,
  Search,
  RefreshCw,
  BarChart3,
  Users,
  Mail,
  Brain,
  Send,
  Copy,
  ArrowUpRight,
  Sparkles,
  Target,
  AlertCircle,
  TrendingUp,
  Lightbulb,
  X,
  ArrowLeft,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { EmptyState } from "@/components/empty-state";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { ElaborateButton } from "@/components/ElaborateButton";
import { authJson, getApiBaseUrl } from "@/lib/api";
import { createClient } from "@/lib/supabase";
import type { Lead, PaginationMeta, Campaign } from "@/lib/types";
import { fetchLeads as fetchLeadList } from "@/lib/services/leads";
import { fetchCampaigns } from "@/lib/services/campaigns";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

type SalesIntel = {
  summary: string;
  opportunityScore: number;
  whyThisLead: string;
  salesApproach: string;
  talkingPoints: string[];
  likelyObjection: string;
  objectionResponse: string;
  nextBestAction: string;
  urgencySignal: string;
};

function safeHttpsHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getInitials(name?: string | null): string {
  const parts = (name || "L")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "L";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

// Group leads by calendar day, then by discovery cycle within that day
function groupLeadsByDayAndSweep(leads: Lead[]) {
  const dayMap: Record<
    string,
    {
      date: string;
      sweeps: Record<
        string,
        {
          sweepId: string;
          time: string;
          leads: Lead[];
          status?: string;
          maxLeads?: number;
          triggerType?: string;
        }
      >;
    }
  > = {};

  for (const lead of leads) {
    const d = new Date(lead.cycleRun?.startedAt || lead.sweepDate || lead.createdAt);
    const dayKey = d.toISOString().slice(0, 10);
    const sweepKey = lead.cycleRunId || lead.sweepId || "legacy";

    if (!dayMap[dayKey]) dayMap[dayKey] = { date: d.toISOString(), sweeps: {} };
    if (!dayMap[dayKey].sweeps[sweepKey]) {
      dayMap[dayKey].sweeps[sweepKey] = {
        sweepId: sweepKey,
        time: d.toISOString(),
        leads: [],
        status: lead.cycleRun?.status,
        maxLeads: lead.cycleRun?.maxLeads,
        triggerType: lead.cycleRun?.triggerType,
      };
    }
    dayMap[dayKey].sweeps[sweepKey].leads.push(lead);
  }

  return Object.entries(dayMap)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dayKey, { date, sweeps }]) => ({
      dayKey,
      date,
      sweeps: Object.values(sweeps).sort(
        (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()
      ),
      total: Object.values(sweeps).reduce((n, s) => n + s.leads.length, 0),
    }));
}

function formatDay(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function cleanOutreachMessage(text: string) {
  let cleaned = (text || "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .replace(/```[\w-]*\n?/g, "")
    .replace(/<\/?email>/gi, "")
    .replace(/\*\*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\*\*:?/gi, "")
    .replace(/^\s*[-*]\s+\*\*[^*\n]+:\*\*\s*/gm, "")
    .replace(/^\s*[-*]\s*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\s*/gim, "")
    .replace(/^\s*`+\s*/gm, "")
    .replace(/\s*`+\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const firstGreeting = cleaned.search(/\b(hi|hello|good day|hey|greetings)\b/i);
  if (firstGreeting > 0) cleaned = cleaned.slice(firstGreeting).trim();

  return cleaned;
}

function contactStatusLabel(status?: Lead["business"]["contactStatus"]) {
  switch (status) {
    case "sales_ready":
      return "Sales Ready";
    case "contactable":
      return "Contactable";
    case "needs_person":
      return "Needs Person";
    case "weak_contact":
      return "Weak Contact";
    default:
      return "Contact Route";
  }
}

function contactStatusClass(status?: Lead["business"]["contactStatus"]) {
  switch (status) {
    case "sales_ready":
      return "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/20";
    case "contactable":
      return "text-primary bg-primary/10 border-primary/20";
    case "needs_person":
      return "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/20";
    case "weak_contact":
      return "text-orange-700 dark:text-orange-300 bg-orange-500/10 border-orange-500/20";
    default:
      return "text-muted-foreground bg-muted border-border";
  }
}

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("ALL");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    totalPages: 1,
    totalLeads: 0,
  });
  const [showExportOptions, setShowExportOptions] = useState(false);
  const [activeTab, setActiveTab] = useState<"timeline" | "all">("timeline");
  const [stats, setStats] = useState<{ leadsToday?: number } | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState<"sent" | "failed" | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "detail">("list");
  const [showContactedOnly, setShowContactedOnly] = useState(false);
  const [showEmailsOnly, setShowEmailsOnly] = useState(false);
  const [selectedSize, setSelectedSize] = useState<"ALL" | "SMALL" | "MEDIUM" | "LARGE">("ALL");

  const [intel, setIntel] = useState<SalesIntel | null>(null);
  const [loadingIntel, setLoadingIntel] = useState(false);
  const [intelError, setIntelError] = useState<string | null>(null);
  const [showIntelModal, setShowIntelModal] = useState(false);
  const [editedMessage, setEditedMessage] = useState("");

  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) {
        setShowExportOptions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchData = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        else setRefreshing(true);
        setError(null);
        const campaignFilter = selectedCampaignId === "ALL" ? undefined : selectedCampaignId;
        const [leadsData, campaignsData, statsData] = await Promise.all([
          fetchLeadList(page, 250, campaignFilter),
          fetchCampaigns(),
          authJson<{ leadsToday?: number }>("/api/stats"),
        ]);
        const fetchedLeads = leadsData.leads || [];
        setLeads(fetchedLeads);
        setCampaigns(campaignsData || []);
        setStats(statsData);
        setPagination(leadsData.pagination || { page: 1, totalPages: 1, totalLeads: 0 });

        const groups = groupLeadsByDayAndSweep(fetchedLeads);
        if (groups.length > 0) {
          setExpandedDays((prev) => (prev.size > 0 ? prev : new Set([groups[0].dayKey])));
        }

        if (fetchedLeads.length > 0 && !selectedLeadId) {
          const initialFiltered = fetchedLeads.filter((l) => {
            const matchesStatus = showContactedOnly
              ? l.status === "CONTACTED"
              : l.status !== "CONTACTED";
            const matchesPhone = showEmailsOnly ? Boolean(l.business.phone) : true;
            const leadSize = String(l.business.companySize || "Small").toUpperCase();
            const matchesSize = selectedSize === "ALL" ? true : leadSize === selectedSize;
            return matchesStatus && matchesPhone && matchesSize;
          });
          if (initialFiltered.length > 0) {
            setSelectedLeadId(initialFiltered[0].id);
            setEditedMessage(cleanOutreachMessage(initialFiltered[0].suggestedMessage || ""));
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to connect to your collection.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, selectedCampaignId, selectedLeadId, showContactedOnly, showEmailsOnly, selectedSize]
  );

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => {
      void fetchData(true);
    }, 30000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, selectedCampaignId]);

  const contactedCount = useMemo(() => leads.filter((l) => l.status === "CONTACTED").length, [leads]);
  const activeCount = useMemo(() => leads.filter((l) => l.status !== "CONTACTED").length, [leads]);

  const workspaceOptions = useMemo(
    () =>
      Array.from(
        new Map(
          campaigns
            .filter(
              (c): c is Campaign & { workspace: { id: string; name: string; slug: string } } =>
                Boolean(c.workspace?.id)
            )
            .map((c) => [c.workspace.id, c.workspace])
        ).values()
      ).sort((a, b) => a.name.localeCompare(b.name)),
    [campaigns]
  );

  const campaignWorkspaceMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of campaigns) {
      if (c.workspaceId) map.set(c.id, c.workspaceId);
    }
    return map;
  }, [campaigns]);

  const withPhoneCount = useMemo(
    () =>
      leads.filter(
        (l) =>
          (showContactedOnly ? l.status === "CONTACTED" : l.status !== "CONTACTED") &&
          Boolean(l.business.phone)
      ).length,
    [leads, showContactedOnly]
  );

  const displayedLeads = useMemo(() => {
    return leads.filter((l) => {
      const matchesStatus = showContactedOnly ? l.status === "CONTACTED" : l.status !== "CONTACTED";
      const matchesPhone = showEmailsOnly ? Boolean(l.business.phone) : true;
      const matchesWorkspace =
        selectedWorkspaceId === "ALL" ||
        campaignWorkspaceMap.get(l.campaignId || "") === selectedWorkspaceId;
      const leadSize = String(l.business.companySize || "Small").toUpperCase();
      const matchesSize = selectedSize === "ALL" ? true : leadSize === selectedSize;
      return matchesStatus && matchesPhone && matchesWorkspace && matchesSize;
    });
  }, [leads, showContactedOnly, showEmailsOnly, selectedSize, selectedWorkspaceId, campaignWorkspaceMap]);

  const filteredLeads = useMemo(() => {
    if (!searchQuery.trim()) return displayedLeads;
    const q = searchQuery.toLowerCase();
    return displayedLeads.filter(
      (l) =>
        l.business.name.toLowerCase().includes(q) ||
        l.industry?.toLowerCase().includes(q) ||
        l.painPoint?.toLowerCase().includes(q)
    );
  }, [displayedLeads, searchQuery]);

  const dayGroups = useMemo(() => groupLeadsByDayAndSweep(filteredLeads), [filteredLeads]);

  const activeLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) ?? null,
    [leads, selectedLeadId]
  );

  const activeCampaign = useMemo(() => {
    if (!activeLead) return null;
    return activeLead.campaign || campaigns.find((c) => c.id === activeLead.campaignId) || null;
  }, [activeLead, campaigns]);

  const selectLead = (lead: Lead) => {
    setSelectedLeadId(lead.id);
    setEditedMessage(cleanOutreachMessage(lead.suggestedMessage || ""));
    setIntel(null);
    setIntelError(null);
    setShowIntelModal(false);
    setMobileView("detail");
  };

  const autoAdvanceAfterStatus = (
    prev: Lead[],
    updated: Lead[],
    removedId: string,
    targetMode: "ACTIVE" | "CONTACTED"
  ) => {
    const remaining = updated.filter((l) => {
      const matchesStatus =
        targetMode === "ACTIVE" ? l.status !== "CONTACTED" : l.status === "CONTACTED";
      const matchesPhone = showEmailsOnly ? Boolean(l.business.phone) : true;
      const leadSize = String(l.business.companySize || "Small").toUpperCase();
      const matchesSize = selectedSize === "ALL" ? true : leadSize === selectedSize;
      return matchesStatus && matchesPhone && matchesSize;
    });
    if (remaining.length > 0) {
      const currentIndex = prev.findIndex((l) => l.id === removedId);
      const nextSelect = remaining[Math.min(Math.max(currentIndex, 0), remaining.length - 1)];
      setTimeout(() => {
        setSelectedLeadId(nextSelect.id);
        setEditedMessage(cleanOutreachMessage(nextSelect.suggestedMessage || ""));
      }, 0);
    } else {
      setTimeout(() => {
        setSelectedLeadId(null);
        setEditedMessage("");
      }, 0);
    }
  };

  const fetchIntel = async (leadId: string) => {
    setLoadingIntel(true);
    setIntelError(null);
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Authentication required");

      const response = await fetch(`/api/leads/${encodeURIComponent(leadId)}/analyze`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || data?.message || `Request failed (${response.status})`);
      }
      setIntel(data as SalesIntel);
    } catch (err) {
      setIntelError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setLoadingIntel(false);
    }
  };

  const openIntelModal = (lead: Lead) => {
    setShowIntelModal(true);
    if (!intel && !loadingIntel) {
      void fetchIntel(lead.id);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Remove this lead from your collection?")) return;
    try {
      await authJson(`/api/leads/${encodeURIComponent(id)}`, { method: "DELETE" });
      setLeads((prev) => prev.filter((l) => l.id !== id));
      if (selectedLeadId === id) {
        setSelectedLeadId(null);
        setEditedMessage("");
        setMobileView("list");
      }
    } catch {
      alert("Failed to remove lead.");
    }
  };

  const handleMarkContacted = async (id: string) => {
    try {
      await authJson(`/api/leads/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "CONTACTED" }),
      });
      setLeads((prev) => {
        const updated = prev.map((l) =>
          l.id === id ? { ...l, status: "CONTACTED" as Lead["status"] } : l
        );
        if (!showContactedOnly) {
          autoAdvanceAfterStatus(prev, updated, id, "ACTIVE");
        }
        return updated;
      });
    } catch (err) {
      alert("Failed to update lead status: " + (err instanceof Error ? err.message : "Unknown error"));
    }
  };

  const handleMarkActive = async (id: string) => {
    try {
      await authJson(`/api/leads/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "NEW" }),
      });
      setLeads((prev) => {
        const updated = prev.map((l) =>
          l.id === id ? { ...l, status: "NEW" as Lead["status"] } : l
        );
        if (showContactedOnly) {
          autoAdvanceAfterStatus(prev, updated, id, "CONTACTED");
        }
        return updated;
      });
    } catch (err) {
      alert("Failed to update lead status: " + (err instanceof Error ? err.message : "Unknown error"));
    }
  };

  const handleDispatch = async (id: string, markContacted = false) => {
    try {
      const result = await authJson<{
        emailSent: boolean;
        whatsappUrl: string | null;
        mailtoUrl: string | null;
        contactUrl: string | null;
        status: Lead["status"];
      }>(`/api/leads/${encodeURIComponent(id)}/dispatch`, {
        method: "POST",
        body: JSON.stringify({ customMessage: editedMessage, markContacted }),
      });
      setLeads((prev) => {
        const updated = prev.map((l) => (l.id === id ? { ...l, status: result.status } : l));
        if (result.status === "CONTACTED" && !showContactedOnly) {
          autoAdvanceAfterStatus(prev, updated, id, "ACTIVE");
        }
        return updated;
      });
      const targetUrl =
        safeHttpsHref(result.whatsappUrl) ||
        (result.mailtoUrl && result.mailtoUrl.startsWith("mailto:") ? result.mailtoUrl : null) ||
        safeHttpsHref(result.contactUrl);
      if (targetUrl) {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      alert("Failed to dispatch: " + (err instanceof Error ? err.message : "Unknown error"));
    }
  };

  const handleEmailDispatch = async (id: string) => {
    if (sendingEmail) return;
    setSendingEmail(true);
    setEmailResult(null);
    try {
      const result = await authJson<{
        whatsappQueued?: boolean;
        whatsappQueueError?: string | null;
        status: Lead["status"];
      }>(`/api/leads/${encodeURIComponent(id)}/dispatch`, {
        method: "POST",
        body: JSON.stringify({ customMessage: editedMessage, queueWhatsApp: true }),
      });
      setLeads((prev) => {
        const updated = prev.map((l) => (l.id === id ? { ...l, status: result.status } : l));
        if (result.status === "CONTACTED" && !showContactedOnly) {
          autoAdvanceAfterStatus(prev, updated, id, "ACTIVE");
        }
        return updated;
      });
      if (result.whatsappQueued) {
        setEmailResult("sent");
      } else {
        setEmailResult("failed");
        if (result.whatsappQueueError) alert(result.whatsappQueueError);
      }
      setTimeout(() => setEmailResult(null), 3000);
    } catch {
      setEmailResult("failed");
      setTimeout(() => setEmailResult(null), 3000);
    } finally {
      setSendingEmail(false);
    }
  };

  const copyField = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const copyAll = async () => {
    if (!activeLead) return;
    const lines = [
      `Company:    ${activeLead.business.name}`,
      `Industry:   ${activeLead.industry || "—"}`,
      `Phone:      ${activeLead.business.phone || "—"}`,
      `Email:      ${activeLead.business.email || "—"}`,
      `Website:    ${activeLead.business.website || "—"}`,
      `Pain Point: ${activeLead.painPoint || "—"}`,
      ``,
      `Message:`,
      editedMessage,
    ].join("\n");
    await navigator.clipboard.writeText(lines).catch(() => {});
    setCopied("all");
    setTimeout(() => setCopied(null), 2000);
  };

  const exportLeads = async (format: string) => {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;

    if (!token) {
      alert("Session expired. Please log in again.");
      return;
    }

    const filter =
      selectedCampaignId === "ALL"
        ? ""
        : `?campaignId=${encodeURIComponent(selectedCampaignId)}`;
    const baseUrl = getApiBaseUrl();
    const url = `${baseUrl}/api/leads/export${filter}${filter ? "&" : "?"}token=${encodeURIComponent(token)}&format=${encodeURIComponent(format)}`;

    window.open(url, "_blank", "noopener,noreferrer");
    setShowExportOptions(false);
  };

  const toggleDay = (key: string) => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyFirstMatch = (
    contactedMode: boolean,
    phoneOnly: boolean,
    size: "ALL" | "SMALL" | "MEDIUM" | "LARGE",
    workspaceId: string
  ) => {
    const nextList = leads.filter((l) => {
      const matchesStatus = contactedMode ? l.status === "CONTACTED" : l.status !== "CONTACTED";
      const matchesPhone = phoneOnly ? Boolean(l.business.phone) : true;
      const matchesWorkspace =
        workspaceId === "ALL" || campaignWorkspaceMap.get(l.campaignId || "") === workspaceId;
      const leadSize = String(l.business.companySize || "Small").toUpperCase();
      const matchesSize = size === "ALL" ? true : leadSize === size;
      return matchesStatus && matchesPhone && matchesWorkspace && matchesSize;
    });
    if (nextList.length > 0) {
      setSelectedLeadId(nextList[0].id);
      setEditedMessage(cleanOutreachMessage(nextList[0].suggestedMessage || ""));
    } else {
      setSelectedLeadId(null);
      setEditedMessage("");
    }
  };

  const handleViewModeChange = (contactedMode: boolean) => {
    if (showContactedOnly === contactedMode) return;
    setShowContactedOnly(contactedMode);
    applyFirstMatch(contactedMode, showEmailsOnly, selectedSize, selectedWorkspaceId);
  };

  const totalSweeps = dayGroups.reduce((n, d) => n + d.sweeps.length, 0);
  const hasFilters =
    selectedSize !== "ALL" ||
    selectedCampaignId !== "ALL" ||
    selectedWorkspaceId !== "ALL" ||
    showEmailsOnly;

  const activeWebsiteHref = safeHttpsHref(activeLead?.business.website);
  const activeWaHref = activeLead?.business.phone
    ? `https://wa.me/${activeLead.business.phone.replace(/\D/g, "")}?text=${encodeURIComponent(editedMessage)}`
    : null;
  const activeMailtoHref = activeLead?.business.email
    ? `mailto:${encodeURIComponent(activeLead.business.email)}?subject=${encodeURIComponent("Quick question")}&body=${encodeURIComponent(editedMessage)}`
    : null;

  return (
    <div className="space-y-6 pb-10 font-sans">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground leading-none">
              {showContactedOnly ? "Contacted Leads" : "Leads"}
            </h1>
            <Badge
              variant="secondary"
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums"
            >
              {showContactedOnly ? contactedCount : activeCount}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Prospect inbox and one-click WhatsApp outreach.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchData(true)}
            className="rounded-full h-9 px-3.5 text-xs bg-card"
            title="Refresh leads"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            <span>Sync</span>
          </Button>

          <div ref={exportRef} className="relative">
            <Button
              type="button"
              size="sm"
              onClick={() => setShowExportOptions((prev) => !prev)}
              className="rounded-full h-9 px-4 text-xs font-semibold bg-foreground text-background hover:bg-foreground/90"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Export</span>
            </Button>
            <AnimatePresence>
              {showExportOptions && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="surface-card absolute right-0 mt-2 w-44 rounded-2xl p-1.5 z-50"
                >
                  {["CSV", "Excel", "JSON"].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => void exportLeads(f.toLowerCase())}
                      className="w-full px-3 py-2 text-left text-xs font-medium text-foreground rounded-xl hover:bg-muted transition-colors cursor-pointer"
                    >
                      Export as {f}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs text-destructive flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void fetchData()}
            className="rounded-full text-destructive hover:text-destructive"
          >
            Retry
          </Button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="surface-obsidian rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium opacity-70">Total Leads</span>
            <Users className="h-4 w-4 opacity-60" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
            <AnimatedNumber value={pagination.totalLeads} />
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Today</span>
            <Zap className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
            <AnimatedNumber value={stats?.leadsToday || 0} />
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Search Runs</span>
            <RefreshCw className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
            <AnimatedNumber value={totalSweeps} />
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Days Active</span>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
            <AnimatedNumber value={dayGroups.length} />
          </p>
        </div>
      </div>

      {/* Unified Shadcn Mail Split-Pane Surface */}
      <section className="surface-card rounded-2xl overflow-hidden">
        {/* Top Filter Bar */}
        <div className="px-4 py-3 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Active / Contacted Segmented Pills */}
            <div className="surface-subtle rounded-full p-1 inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleViewModeChange(false)}
                className={cn(
                  "h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer",
                  !showContactedOnly
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>Active</span>
                <span className={cn("text-[10px] tabular-nums", !showContactedOnly ? "opacity-80" : "opacity-60")}>
                  {activeCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange(true)}
                className={cn(
                  "h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer",
                  showContactedOnly
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>Contacted</span>
                <span className={cn("text-[10px] tabular-nums", showContactedOnly ? "opacity-80" : "opacity-60")}>
                  {contactedCount}
                </span>
              </button>
            </div>

            {/* Has Phone Pill */}
            <button
              type="button"
              onClick={() => {
                const nextMode = !showEmailsOnly;
                setShowEmailsOnly(nextMode);
                applyFirstMatch(showContactedOnly, nextMode, selectedSize, selectedWorkspaceId);
              }}
              className={cn(
                "h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer",
                showEmailsOnly
                  ? "bg-primary/10 border-primary/30 text-primary"
                  : "bg-card border-border text-muted-foreground hover:text-foreground"
              )}
            >
              <Phone className="h-3 w-3" />
              <span>Has Phone</span>
              <span className="text-[10px] tabular-nums opacity-75">{withPhoneCount}</span>
            </button>

            {/* Timeline / Flat toggle */}
            <div className="surface-subtle rounded-full p-1 inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("timeline")}
                className={cn(
                  "h-6 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer",
                  activeTab === "timeline"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Calendar className="h-3 w-3" />
                <span>Timeline</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("all")}
                className={cn(
                  "h-6 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer",
                  activeTab === "all"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <BarChart3 className="h-3 w-3" />
                <span>List</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={selectedSize}
              onValueChange={(val) => {
                const nextSize = val as "ALL" | "SMALL" | "MEDIUM" | "LARGE";
                setSelectedSize(nextSize);
                applyFirstMatch(showContactedOnly, showEmailsOnly, nextSize, selectedWorkspaceId);
              }}
            >
              <SelectTrigger className="h-8 w-[120px] rounded-full text-xs bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Sizes</SelectItem>
                <SelectItem value="SMALL">Small</SelectItem>
                <SelectItem value="MEDIUM">Medium</SelectItem>
                <SelectItem value="LARGE">Large</SelectItem>
              </SelectContent>
            </Select>

            {workspaceOptions.length > 0 && (
              <Select
                value={selectedWorkspaceId}
                onValueChange={(val) => {
                  setSelectedWorkspaceId(val);
                  setSelectedCampaignId("ALL");
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[145px] rounded-full text-xs bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Clients</SelectItem>
                  {workspaceOptions.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select
              value={selectedCampaignId}
              onValueChange={(val) => {
                setSelectedCampaignId(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-[160px] rounded-full text-xs bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Campaigns</SelectItem>
                {campaigns
                  .filter(
                    (c) => selectedWorkspaceId === "ALL" || c.workspaceId === selectedWorkspaceId
                  )
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>

            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setSelectedSize("ALL");
                  setSelectedWorkspaceId("ALL");
                  setSelectedCampaignId("ALL");
                  setShowEmailsOnly(false);
                  setPage(1);
                }}
                className="rounded-full h-8 w-8 text-muted-foreground hover:text-destructive"
                title="Clear filters"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Split-Pane Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[680px]">
          {/* Left Pane: Lead List */}
          <aside
            className={cn(
              "lg:col-span-5 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-border flex flex-col min-w-0",
              mobileView === "detail" ? "hidden lg:flex" : "flex"
            )}
          >
            <div className="p-3 border-b border-border">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  type="search"
                  placeholder="Search leads..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 pl-9 pr-3 rounded-full text-xs bg-muted/50 border-transparent focus-visible:bg-card focus-visible:border-border"
                />
              </div>
            </div>

            <div className="flex-1 max-h-[600px] overflow-y-auto custom-scrollbar divide-y divide-border/50">
              {loading ? (
                <div className="p-3 space-y-2">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <Skeleton key={i} className="h-16 rounded-xl" />
                  ))}
                </div>
              ) : dayGroups.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No leads found"
                    description="Run a campaign discovery cycle or clear active filters."
                  />
                </div>
              ) : activeTab === "timeline" ? (
                dayGroups.map((day) => (
                  <div key={day.dayKey} className="p-2.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => toggleDay(day.dayKey)}
                      className="w-full px-2 py-1 flex items-center gap-2 text-left cursor-pointer group"
                    >
                      <span className="text-[11px] font-semibold text-foreground shrink-0">
                        {formatDay(day.date)}
                      </span>
                      <span className="h-px flex-1 bg-border/70" />
                      <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                        {day.total}
                      </span>
                      {expandedDays.has(day.dayKey) ? (
                        <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                    </button>

                    {expandedDays.has(day.dayKey) &&
                      day.sweeps.map((sweep) => (
                        <div key={sweep.sweepId} className="space-y-1">
                          <div className="px-2 pt-1 flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
                            <Zap className="h-2.5 w-2.5 text-primary" />
                            <span>
                              {sweep.leads.length} leads · {formatTime(sweep.time)}
                            </span>
                          </div>
                          {sweep.leads.map((lead) => (
                            <LeadListItem
                              key={lead.id}
                              lead={lead}
                              isSelected={selectedLeadId === lead.id}
                              onSelect={() => selectLead(lead)}
                              onToggleStatus={() =>
                                lead.status === "CONTACTED"
                                  ? void handleMarkActive(lead.id)
                                  : void handleMarkContacted(lead.id)
                              }
                            />
                          ))}
                        </div>
                      ))}
                  </div>
                ))
              ) : (
                <div className="p-2.5 space-y-1">
                  {filteredLeads.map((lead) => (
                    <LeadListItem
                      key={lead.id}
                      lead={lead}
                      isSelected={selectedLeadId === lead.id}
                      onSelect={() => selectLead(lead)}
                      onToggleStatus={() =>
                        lead.status === "CONTACTED"
                          ? void handleMarkActive(lead.id)
                          : void handleMarkContacted(lead.id)
                      }
                    />
                  ))}
                </div>
              )}
            </div>

            {pagination.totalPages > 1 && (
              <div className="px-3 py-2.5 border-t border-border flex items-center justify-between gap-2 bg-card">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="rounded-full"
                >
                  Prev
                </Button>
                <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                  {page} / {pagination.totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  disabled={page === pagination.totalPages}
                  className="rounded-full"
                >
                  Next
                </Button>
              </div>
            )}
          </aside>

          {/* Right Pane: Shadcn Mail Inspector & Composer */}
          <div
            className={cn(
              "lg:col-span-7 xl:col-span-8 flex flex-col min-w-0",
              mobileView === "list" ? "hidden lg:flex" : "flex"
            )}
          >
            {activeLead ? (
              <div className="flex flex-col flex-1 min-h-0">
                {/* Top Action Bar */}
                <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={() => setMobileView("list")}
                      className="lg:hidden rounded-full shrink-0"
                      aria-label="Back to leads"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </Button>
                    <div className="h-10 w-10 rounded-xl bg-foreground text-background flex items-center justify-center text-xs font-bold shrink-0">
                      {getInitials(activeLead.business.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
                          {activeLead.business.name}
                        </h2>
                        {activeLead.industry && (
                          <Badge
                            variant="secondary"
                            className="rounded-full text-[10px] font-medium shrink-0 hidden sm:inline-flex"
                          >
                            {activeLead.industry}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {activeLead.status === "CONTACTED"
                          ? "Contacted"
                          : activeLead.status === "CONTACT_ROUTE_OPENED"
                            ? "Route opened"
                            : "Active"}{" "}
                        · Added {new Date(activeLead.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => openIntelModal(activeLead)}
                      className="rounded-full h-8 px-3 text-xs"
                    >
                      <Sparkles className="h-3 w-3 text-primary" />
                      <span>Strategy</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void copyAll()}
                      className="rounded-full h-8 px-3 text-xs"
                    >
                      {copied === "all" ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copied === "all" ? "Copied" : "Copy"}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void handleDelete(activeLead.id)}
                      className="rounded-full h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      aria-label="Delete lead"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Scrollable Lead Context */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-5">
                  {/* Copyable Contact Chips */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      {
                        key: "phone",
                        label: "Phone",
                        icon: Phone,
                        value: activeLead.business.phone || "",
                        mono: true,
                      },
                      {
                        key: "email",
                        label: "Email",
                        icon: Mail,
                        value: activeLead.business.email || "",
                        mono: true,
                      },
                      {
                        key: "website",
                        label: "Website",
                        icon: Globe,
                        value: activeLead.business.website || "",
                        href: activeWebsiteHref,
                        mono: false,
                      },
                      {
                        key: "quality",
                        label: "Contact Route",
                        icon: ShieldCheck,
                        value: `${contactStatusLabel(activeLead.business.contactStatus)}${
                          activeLead.business.contactConfidence
                            ? ` · ${activeLead.business.contactConfidence}%`
                            : ""
                        }`,
                        badge: activeLead.business.bestContactChannel || undefined,
                        mono: false,
                      },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="surface-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <item.icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[10px] font-medium text-muted-foreground">
                              {item.label}
                            </p>
                            {item.value ? (
                              item.href ? (
                                <a
                                  href={item.href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 truncate max-w-full"
                                >
                                  <span className="truncate">
                                    {item.value.replace(/^https?:\/\/(www\.)?/, "")}
                                  </span>
                                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                                </a>
                              ) : (
                                <p
                                  className={cn(
                                    "text-xs font-medium text-foreground truncate",
                                    item.mono && "font-mono"
                                  )}
                                >
                                  {item.value}
                                </p>
                              )
                            ) : (
                              <p className="text-xs text-muted-foreground/60">—</p>
                            )}
                          </div>
                        </div>

                        {item.badge ? (
                          <span
                            className={cn(
                              "text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0",
                              contactStatusClass(activeLead.business.contactStatus)
                            )}
                          >
                            {item.badge.replace(/_/g, " ")}
                          </span>
                        ) : (
                          item.value && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => void copyField(item.key, item.value)}
                              className="rounded-full shrink-0 text-muted-foreground hover:text-foreground"
                              aria-label={`Copy ${item.label}`}
                            >
                              {copied === item.key ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </Button>
                          )
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Extra Routes & Decision Makers */}
                  {((activeLead.business.contactPages?.length || 0) > 0 ||
                    (activeLead.business.socialProfiles?.length || 0) > 0 ||
                    (activeLead.business.decisionMakers?.length || 0) > 0) && (
                    <div className="surface-subtle rounded-xl p-4 space-y-3">
                      {(activeLead.business.contactPages?.length || 0) > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Contact Pages
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {activeLead.business.contactPages?.slice(0, 4).map((url) => {
                              const href = safeHttpsHref(url);
                              if (!href) return null;
                              return (
                                <a
                                  key={url}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full bg-card border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors max-w-full"
                                >
                                  <span className="truncate max-w-[200px]">
                                    {url.replace(/^https?:\/\/(www\.)?/, "")}
                                  </span>
                                  <ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(activeLead.business.socialProfiles?.length || 0) > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Social Profiles
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {activeLead.business.socialProfiles?.slice(0, 4).map((url) => {
                              const href = safeHttpsHref(url);
                              if (!href) return null;
                              return (
                                <a
                                  key={url}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full bg-card border border-border px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors max-w-full"
                                >
                                  <span className="truncate max-w-[200px]">
                                    {url.replace(/^https?:\/\/(www\.)?/, "")}
                                  </span>
                                  <ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(activeLead.business.decisionMakers?.length || 0) > 0 && (
                        <div className="space-y-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Decision Makers
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {activeLead.business.decisionMakers?.slice(0, 4).map((person) => {
                              const profileHref = safeHttpsHref(person.profileUrl);
                              return (
                                <div
                                  key={`${person.name}-${person.profileUrl || person.role || ""}`}
                                  className="rounded-xl bg-card border border-border px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-foreground truncate">
                                      {person.name}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground truncate">
                                      {person.role || "Contact"}
                                      {person.confidence ? ` · ${person.confidence}%` : ""}
                                    </p>
                                  </div>
                                  {profileHref && (
                                    <a
                                      href={profileHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:bg-primary/10 rounded-full p-1 shrink-0"
                                      aria-label={`Open ${person.name} profile`}
                                    >
                                      <ArrowUpRight className="h-3.5 w-3.5" />
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Pain Point & Industry */}
                  <div className="surface-subtle rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                        <Brain className="h-3.5 w-3.5 text-primary" />
                        Pain Point &amp; Angle
                      </span>
                      {activeLead.painPoint && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => void copyField("painPoint", activeLead.painPoint || "")}
                          className="rounded-full h-6 px-2 text-[11px]"
                        >
                          {copied === "painPoint" ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copied === "painPoint" ? "Copied" : "Copy"}</span>
                        </Button>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
                      {activeLead.painPoint || "No pain point captured for this lead yet."}
                    </p>
                    {activeCampaign && (
                      <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                        Campaign: <span className="font-medium text-foreground">{activeCampaign.name}</span>
                        {activeCampaign.productName ? ` · ${activeCampaign.productName}` : ""}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom Shadcn Mail Composer Dock */}
                <div className="px-5 py-4 border-t border-border bg-card space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">Outreach Draft</span>
                      <ElaborateButton
                        field="Outreach Message"
                        currentValue={editedMessage}
                        context={{
                          companyName: activeCampaign?.companyName,
                          senderName: activeCampaign?.senderName,
                          senderRole: activeCampaign?.senderRole,
                          productName: activeCampaign?.productName,
                          productDescription: activeCampaign?.productDescription,
                          leadBusinessName: activeLead.business.name,
                          leadIndustry: activeLead.industry,
                          leadPainPoint: activeLead.painPoint,
                        }}
                        onElaborated={(val) => setEditedMessage(val)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => void copyField("message", editedMessage)}
                      disabled={!editedMessage}
                      className="rounded-full text-xs text-muted-foreground hover:text-foreground"
                    >
                      {copied === "message" ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copied === "message" ? "Copied" : "Copy Draft"}</span>
                    </Button>
                  </div>

                  <Textarea
                    value={editedMessage}
                    onChange={(e) => setEditedMessage(e.target.value)}
                    rows={4}
                    className="rounded-xl text-xs leading-relaxed resize-none bg-muted/40 border-border focus-visible:bg-card"
                    placeholder="Outreach message appears here..."
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    {activeWaHref && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="rounded-full h-8 px-3.5 text-xs border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <a
                          href={activeWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void handleDispatch(activeLead.id)}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      </Button>
                    )}

                    {activeLead.business.phone && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleEmailDispatch(activeLead.id)}
                        disabled={sendingEmail}
                        className={cn(
                          "rounded-full h-8 px-3.5 text-xs",
                          emailResult === "sent" &&
                            "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                          emailResult === "failed" &&
                            "border-destructive/25 bg-destructive/10 text-destructive"
                        )}
                      >
                        {sendingEmail ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : emailResult === "sent" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {sendingEmail
                            ? "Queueing..."
                            : emailResult === "sent"
                              ? "Queued"
                              : emailResult === "failed"
                                ? "Failed"
                                : "Queue WhatsApp"}
                        </span>
                      </Button>
                    )}

                    {activeMailtoHref && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="rounded-full h-8 px-3.5 text-xs"
                      >
                        <a
                          href={activeMailtoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void handleDispatch(activeLead.id)}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Email</span>
                        </a>
                      </Button>
                    )}

                    {activeLead.status !== "CONTACTED" ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleMarkContacted(activeLead.id)}
                        className="ml-auto rounded-full h-8 px-4 text-xs font-semibold bg-foreground text-background hover:bg-foreground/90"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Mark Contacted</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleMarkActive(activeLead.id)}
                        className="ml-auto rounded-full h-8 px-4 text-xs font-semibold"
                      >
                        Mark Active
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-10 space-y-3">
                <div className="h-12 w-12 rounded-2xl surface-subtle flex items-center justify-center">
                  <Building2 className="h-5 w-5 text-muted-foreground" />
                </div>
                <p className="text-sm font-semibold text-foreground">Select a lead</p>
                <p className="text-xs text-muted-foreground max-w-xs">
                  Choose any prospect on the left to review contact routes and dispatch outreach.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* AI Sales Strategy Dialog (Official shadcn/ui) */}
      <Dialog open={showIntelModal && Boolean(activeLead)} onOpenChange={setShowIntelModal}>
        <DialogContent className="sm:max-w-2xl rounded-2xl p-0 gap-0 overflow-hidden max-h-[85vh] flex flex-col">
          <DialogHeader className="px-6 py-5 border-b border-border space-y-1">
            <p className="text-[11px] font-semibold text-primary inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Sales Strategy Brief
            </p>
            <DialogTitle className="text-lg font-bold tracking-tight truncate">
              {activeLead?.business.name}
            </DialogTitle>
            {activeCampaign && (
              <p className="text-xs text-muted-foreground">
                {activeCampaign.name}
                {activeCampaign.productName ? ` · ${activeCampaign.productName}` : ""}
                {activeCampaign.outreachTone ? ` · ${activeCampaign.outreachTone.toLowerCase()}` : ""}
              </p>
            )}
          </DialogHeader>

          <div className="overflow-y-auto custom-scrollbar p-6 space-y-4">
            {loadingIntel ? (
              <div className="space-y-3">
                <Skeleton className="h-24 rounded-2xl" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Skeleton className="h-28 rounded-2xl" />
                  <Skeleton className="h-28 rounded-2xl" />
                </div>
                <p className="text-xs text-muted-foreground text-center pt-1">
                  Building strategy brief...
                </p>
              </div>
            ) : intelError ? (
              <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-5 flex items-start gap-3 text-destructive">
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Analysis failed</p>
                  <p className="text-xs">{intelError}</p>
                  {activeLead && (
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => void fetchIntel(activeLead.id)}
                      className="rounded-full bg-destructive text-white hover:bg-destructive/90"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Retry</span>
                    </Button>
                  )}
                </div>
              </div>
            ) : intel ? (
              <>
                <div className="surface-subtle rounded-2xl p-4 flex items-start gap-4">
                  <div className="h-12 w-12 rounded-2xl bg-foreground text-background flex items-center justify-center shrink-0">
                    <span className="text-base font-bold tabular-nums">
                      {intel.opportunityScore}
                    </span>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-[11px] font-semibold text-primary">Summary</p>
                    <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                      {intel.summary}
                    </p>
                    {intel.urgencySignal && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 font-medium inline-flex items-start gap-1.5 pt-1">
                        <Zap className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{intel.urgencySignal}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="surface-subtle rounded-2xl p-4 space-y-1.5">
                    <p className="text-[11px] font-semibold text-muted-foreground inline-flex items-center gap-1.5">
                      <Target className="h-3.5 w-3.5" />
                      Why It Matches
                    </p>
                    <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                      {intel.whyThisLead}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-1.5">
                    <p className="text-[11px] font-semibold text-primary inline-flex items-center gap-1.5">
                      <Send className="h-3.5 w-3.5" />
                      Sales Approach
                    </p>
                    <p className="text-xs sm:text-sm text-foreground font-medium leading-relaxed">
                      {intel.salesApproach}
                    </p>
                  </div>
                </div>

                {intel.talkingPoints.length > 0 && (
                  <div className="surface-subtle rounded-2xl p-4 space-y-2.5">
                    <p className="text-[11px] font-semibold text-muted-foreground inline-flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5" />
                      Talking Points
                    </p>
                    <ul className="space-y-2">
                      {intel.talkingPoints.map((point, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <span className="h-5 w-5 rounded-full bg-card border border-border text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                            {index + 1}
                          </span>
                          <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                            {point}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(intel.likelyObjection || intel.nextBestAction) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {intel.likelyObjection && (
                      <div className="surface-subtle rounded-2xl p-4 space-y-2">
                        <p className="text-[11px] font-semibold text-orange-700 dark:text-orange-300 inline-flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Likely Objection
                        </p>
                        <p className="text-xs text-foreground italic leading-relaxed">
                          &ldquo;{intel.likelyObjection}&rdquo;
                        </p>
                        {intel.objectionResponse && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium leading-relaxed">
                            {intel.objectionResponse}
                          </p>
                        )}
                      </div>
                    )}
                    {intel.nextBestAction && (
                      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-1.5">
                        <p className="text-[11px] font-semibold text-primary inline-flex items-center gap-1.5">
                          <Lightbulb className="h-3.5 w-3.5" />
                          Next Best Action
                        </p>
                        <p className="text-xs sm:text-sm text-foreground font-medium leading-relaxed">
                          {intel.nextBestAction}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface LeadListItemProps {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onToggleStatus?: () => void;
}

function LeadListItem({ lead, isSelected, onSelect, onToggleStatus }: LeadListItemProps) {
  const isContacted = lead.status === "CONTACTED";
  const isRouteOpened = lead.status === "CONTACT_ROUTE_OPENED";

  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "cursor-pointer rounded-xl px-3 py-2.5 text-left transition-all flex items-center justify-between gap-2.5 border",
        isSelected
          ? "bg-muted border-border shadow-sm"
          : "bg-transparent border-transparent hover:bg-muted/50"
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={cn(
            "h-8 w-8 rounded-xl flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors",
            isSelected
              ? "bg-foreground text-background"
              : "bg-muted text-foreground"
          )}
        >
          {getInitials(lead.business.name)}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground truncate leading-snug">
            {lead.business.name}
          </p>
          <p className="text-[11px] text-muted-foreground truncate">
            {lead.industry || "Business"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {lead.business.phone && (
          <span className="px-1.5 py-0.5 rounded-full bg-card border border-border text-[10px] font-medium text-muted-foreground">
            Cell
          </span>
        )}
        {!lead.business.phone && lead.business.email && (
          <span className="px-1.5 py-0.5 rounded-full bg-card border border-border text-[10px] font-medium text-muted-foreground">
            Email
          </span>
        )}
        {isContacted && (
          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium">
            Sent
          </span>
        )}
        {isRouteOpened && (
          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
            Opened
          </span>
        )}
        {onToggleStatus && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStatus();
            }}
            className={cn(
              "h-6 w-6 rounded-full flex items-center justify-center border transition-all cursor-pointer",
              isContacted
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300"
                : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-foreground/40"
            )}
            title={isContacted ? "Mark as Active" : "Mark as Contacted"}
            aria-label={isContacted ? "Mark as Active" : "Mark as Contacted"}
          >
            <Check className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
