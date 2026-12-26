"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Search, ExternalLink, ArrowRight, Plus, Users, Radio } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { CurrentUserInfo } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface ClientWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  industry: string;
  timezone: string;
  countryCode: string;
  isActive: boolean;
  logoUrl?: string | null;
  monthlyB2bTarget: number;
  dailyLeadLimit: number;
  leadsPerCycle: number;
  autoDiscoveryEnabled: boolean;
  owner: { id: string; email: string | null };
  primaryQr: {
    id: string;
    code: string;
    label: string;
    perkTitle: string;
    publicUrl: string;
  } | null;
  connectedWhatsAppCount: number;
  optedInSubscriberCount: number;
  _count: {
    campaigns: number;
    qrCodes: number;
    subscribers: number;
    vouchers: number;
  };
  viewerRole: "ADMIN" | "CLIENT";
}

const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

function safeLogoSrc(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (MEDIA_PATH_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function venueInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "V";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function ClientsPage() {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<ClientWorkspaceSummary[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "PAUSED">("ALL");
  const [createOpen, setCreateOpen] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [me, list] = await Promise.all([
        sameOriginJson<CurrentUserInfo>("/api/me"),
        sameOriginJson<ClientWorkspaceSummary[]>("/api/workspaces/mine"),
      ]);
      setCurrentUser(me);
      setWorkspaces(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load client workspaces.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  const isAdmin = currentUser?.role === "ADMIN";
  const activeCount = workspaces.filter((w) => w.isActive).length;
  const pausedCount = workspaces.length - activeCount;

  const normalized = query.trim().toLowerCase();
  const filtered = workspaces.filter((ws) => {
    if (statusFilter === "ACTIVE" && !ws.isActive) return false;
    if (statusFilter === "PAUSED" && ws.isActive) return false;
    if (!normalized) return true;
    return (
      ws.name.toLowerCase().includes(normalized) ||
      ws.slug.toLowerCase().includes(normalized) ||
      ws.industry.toLowerCase().includes(normalized) ||
      (ws.owner.email?.toLowerCase().includes(normalized) ?? false)
    );
  });

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-[28px] font-bold tracking-[-0.03em] text-foreground">Clients</h1>
          <Badge variant="secondary" className="rounded-full px-2.5 tabular-nums">
            {workspaces.length}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadWorkspaces}
            disabled={loading}
            className="h-9 rounded-full px-3.5 bg-card shadow-none text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          {isAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold shadow-sm"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Client</span>
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <div className="surface-card px-4 py-2.5 text-xs text-foreground flex items-center justify-between gap-3 border-emerald-500/30">
          <span>{notice}</span>
          <Button type="button" variant="link" size="xs" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Segmented Status Tabs + Pill Search (Offers Img 3 pattern) */}
      {workspaces.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Tabs
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as "ALL" | "ACTIVE" | "PAUSED")}
          >
            <TabsList className="h-10 rounded-full bg-card border border-border/70 p-1">
              <TabsTrigger value="ALL" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
                <span>All</span>
                <span className="text-[10px] opacity-75 tabular-nums">{workspaces.length}</span>
              </TabsTrigger>
              <TabsTrigger value="ACTIVE" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
                <span>Active</span>
                <span className="text-[10px] opacity-75 tabular-nums">{activeCount}</span>
              </TabsTrigger>
              <TabsTrigger value="PAUSED" className="rounded-full px-3.5 text-xs gap-1.5 data-[state=active]:bg-foreground data-[state=active]:text-background">
                <span>Paused</span>
                <span className="text-[10px] opacity-75 tabular-nums">{pausedCount}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search clients..."
              className="h-10 rounded-full pl-9 bg-card shadow-none text-xs"
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card py-16 px-6 flex flex-col items-center justify-center gap-3 text-center">
          <p className="text-sm font-semibold text-foreground">
            {workspaces.length === 0
              ? isAdmin
                ? "No client workspaces yet"
                : "No workspace assigned"
              : "No matching clients"}
          </p>
          {isAdmin && workspaces.length === 0 && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="h-9 rounded-full px-4 bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold"
            >
              Create First Client
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((ws) => (
            <div
              key={ws.id}
              className="surface-card p-5 flex flex-col justify-between gap-4 transition-all hover:border-foreground/20"
            >
              {/* Top Row: Monogram + Title + Status Pill */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {safeLogoSrc(ws.logoUrl) ? (
                    <img
                      src={safeLogoSrc(ws.logoUrl)!}
                      alt={`${ws.name} logo`}
                      className="h-10 w-10 shrink-0 rounded-full object-cover border border-border bg-card"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background text-xs font-bold">
                      {venueInitials(ws.name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
                      {ws.name}
                    </h2>
                    <p className="text-[11.5px] text-muted-foreground truncate">
                      {ws.industry} · {ws.countryCode}
                    </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    ws.isActive
                      ? "rounded-full border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10.5px] shrink-0"
                      : "rounded-full text-muted-foreground text-[10.5px] shrink-0"
                  }
                >
                  {ws.isActive ? "Active" : "Paused"}
                </Badge>
              </div>

              {/* Nested Soft-Stone Info Tiles (Offers Img 3 pattern) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="surface-subtle p-3 flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                    <Users className="h-3 w-3" />
                    <span>VIP Club</span>
                  </span>
                  <p className="text-sm font-bold tabular-nums text-foreground">
                    {ws.optedInSubscriberCount}
                    <span className="text-[11px] font-normal text-muted-foreground ml-1">
                      · {ws._count.vouchers} vch
                    </span>
                  </p>
                </div>

                <div className="surface-subtle p-3 flex flex-col gap-1">
                  <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                    <Radio className="h-3 w-3" />
                    <span>Channels</span>
                  </span>
                  <p className="text-sm font-bold tabular-nums text-foreground">
                    {ws.connectedWhatsAppCount} WA
                    <span className="text-[11px] font-normal text-muted-foreground ml-1">
                      · {ws._count.campaigns} camp
                    </span>
                  </p>
                </div>
              </div>

              {/* Dual-Pill Footer Actions (Offers Img 3 pattern) */}
              <div className="flex items-center gap-2 pt-1">
                {ws.primaryQr ? (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="flex-1 h-9 rounded-full bg-background/60 shadow-none text-xs font-medium"
                  >
                    <a href={ws.primaryQr.publicUrl} target="_blank" rel="noreferrer">
                      <span>Live Site</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled
                    className="flex-1 h-9 rounded-full shadow-none text-xs"
                  >
                    No Site
                  </Button>
                )}

                <Button
                  asChild
                  size="sm"
                  className="flex-1 h-9 rounded-full bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold shadow-sm"
                >
                  <Link href={`/clients/${ws.id}`}>
                    <span>Open Hub</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {isAdmin && currentUser && (
        <WorkspaceOnboardingModal
          open={createOpen}
          defaultOwnerId={currentUser.id}
          defaultOwnerEmail={currentUser.email || null}
          onClose={() => setCreateOpen(false)}
          onCreated={async (name, workspaceId) => {
            setCreateOpen(false);
            if (workspaceId) {
              router.push(`/clients/${workspaceId}`);
              return;
            }
            setNotice(`Created "${name}".`);
            await loadWorkspaces();
          }}
        />
      )}
    </div>
  );
}
