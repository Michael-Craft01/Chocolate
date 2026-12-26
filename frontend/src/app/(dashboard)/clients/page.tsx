"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Search, ExternalLink, ArrowRight, Plus, Loader2 } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { CurrentUserInfo } from "@/components/admin/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";

interface ClientWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  industry: string;
  timezone: string;
  countryCode: string;
  isActive: boolean;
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

export default function ClientsPage() {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<ClientWorkspaceSummary[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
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
  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? workspaces.filter(
        (ws) =>
          ws.name.toLowerCase().includes(normalized) ||
          ws.slug.toLowerCase().includes(normalized) ||
          ws.industry.toLowerCase().includes(normalized) ||
          (ws.owner.email?.toLowerCase().includes(normalized) ?? false)
      )
    : workspaces;

  return (
    <div className="flex flex-col gap-6 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Clients</h1>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadWorkspaces}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          {isAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="btn-brand font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Client</span>
            </Button>
          )}
        </div>
      </header>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => setNotice(null)}
            className="text-emerald-700 dark:text-emerald-300"
          >
            Dismiss
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {workspaces.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search clients..."
              className="h-9 pl-9 text-xs app-glass"
            />
          </div>
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">
            {filtered.length} {filtered.length === 1 ? "workspace" : "workspaces"}
          </span>
        </div>
      )}

      {loading ? (
        <div className="py-20 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <Card className="app-glass border shadow-none py-14">
          <CardContent className="flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm font-semibold text-foreground">
              {workspaces.length === 0
                ? isAdmin
                  ? "No clients yet"
                  : "No workspace assigned"
                : "No matching clients"}
            </p>
            {isAdmin && workspaces.length === 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => setCreateOpen(true)}
                className="btn-brand font-semibold"
              >
                New Client
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((ws) => (
            <Card
              key={ws.id}
              className="app-glass border shadow-none py-5 gap-4 flex flex-col justify-between hover:border-foreground/25 transition-colors"
            >
              <CardHeader className="px-5 flex-row items-start justify-between gap-3 space-y-0">
                <div className="min-w-0">
                  <CardTitle className="text-base font-semibold tracking-tight text-foreground truncate">
                    {ws.name}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">
                    {ws.slug} · {ws.industry}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    ws.isActive
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 shrink-0"
                      : "text-muted-foreground shrink-0"
                  }
                >
                  {ws.isActive ? "Active" : "Paused"}
                </Badge>
              </CardHeader>

              <CardContent className="px-5 grid grid-cols-4 gap-2 text-center">
                <div className="rounded-md border border-border/60 bg-background/50 py-2 px-1">
                  <span className="block text-[10px] text-muted-foreground">VIPs</span>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {ws.optedInSubscriberCount}
                  </span>
                </div>
                <div className="rounded-md border border-border/60 bg-background/50 py-2 px-1">
                  <span className="block text-[10px] text-muted-foreground">Vouchers</span>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {ws._count.vouchers}
                  </span>
                </div>
                <div className="rounded-md border border-border/60 bg-background/50 py-2 px-1">
                  <span className="block text-[10px] text-muted-foreground">Campaigns</span>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {ws._count.campaigns}
                  </span>
                </div>
                <div className="rounded-md border border-border/60 bg-background/50 py-2 px-1">
                  <span className="block text-[10px] text-muted-foreground">WhatsApp</span>
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {ws.connectedWhatsAppCount}
                  </span>
                </div>
              </CardContent>

              <Separator />

              <CardFooter className="px-5 flex items-center justify-between gap-2">
                {ws.primaryQr ? (
                  <Button asChild variant="ghost" size="sm" className="px-2 text-xs text-muted-foreground">
                    <a href={ws.primaryQr.publicUrl} target="_blank" rel="noreferrer">
                      <span>/c/{ws.primaryQr.code}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}

                <Button asChild size="sm" className="btn-brand font-semibold">
                  <Link href={`/clients/${ws.id}`}>
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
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
