"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Search, ExternalLink, ArrowRight, Plus, Loader2 } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { WorkspaceOnboardingModal } from "@/components/admin/WorkspaceOnboardingModal";
import type { CurrentUserInfo } from "@/components/admin/types";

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
    <div className="space-y-6 font-sans">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Clients</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Restaurant workspaces, microsites, NFC/QR cards, VIP clubs, and WhatsApp numbers.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadWorkspaces}
            disabled={loading}
            className="h-9 px-3 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-brand h-9 px-3.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Client</span>
            </button>
          )}
        </div>
      </header>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {workspaces.length > 0 && (
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by client name, slug, or owner..."
            className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center space-y-2">
          <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Loading client workspaces...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-foreground">
            {workspaces.length === 0
              ? isAdmin
                ? "No client workspaces yet"
                : "No workspace assigned yet"
              : "No matching clients"}
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {workspaces.length === 0
              ? isAdmin
                ? "Create your first restaurant workspace to configure its microsite, NFC/QR cards, VIP club, and WhatsApp sender."
                : "Your account has not been assigned to a restaurant workspace yet. Contact CreatVate Solutions for access."
              : "Try clearing your search filter."}
          </p>
          {isAdmin && workspaces.length === 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="btn-brand h-9 px-4 rounded-md text-xs font-semibold cursor-pointer"
              >
                Create First Client
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((ws) => (
            <div
              key={ws.id}
              className="rounded-lg border border-border bg-card p-5 flex flex-col justify-between gap-4 hover:border-border/80 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold tracking-tight text-foreground truncate">
                      {ws.name}
                    </h2>
                    <p className="text-xs text-muted-foreground font-mono truncate">
                      {ws.slug} · {ws.industry}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      ws.isActive
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    {ws.isActive ? "Active" : "Paused"}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 text-xs">
                  <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <span className="block text-[10px] text-muted-foreground">VIPs</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {ws.optedInSubscriberCount}
                    </span>
                  </div>
                  <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <span className="block text-[10px] text-muted-foreground">Vouchers</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {ws._count.vouchers}
                    </span>
                  </div>
                  <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <span className="block text-[10px] text-muted-foreground">Cards</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {ws._count.qrCodes}
                    </span>
                  </div>
                  <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <span className="block text-[10px] text-muted-foreground">WhatsApp</span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {ws.connectedWhatsAppCount}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Campaigns: {ws._count.campaigns} · {ws.timezone} ({ws.countryCode})
                  {isAdmin && ws.owner.email ? ` · ${ws.owner.email}` : ""}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                {ws.primaryQr ? (
                  <a
                    href={ws.primaryQr.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
                  >
                    <span>Preview /c/{ws.primaryQr.code}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="text-[11px] text-muted-foreground">No QR card yet</span>
                )}

                <Link
                  href={`/clients/${ws.id}`}
                  className="btn-brand h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Open Workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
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
          onCreated={async (name) => {
            setCreateOpen(false);
            setNotice(`Created client workspace "${name}".`);
            await loadWorkspaces();
          }}
        />
      )}
    </div>
  );
}
