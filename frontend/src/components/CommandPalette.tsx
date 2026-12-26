"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Search,
  Compass,
  Shield,
  Zap,
  Settings,
  Home,
  X,
  ChevronRight,
  SearchX,
  Store,
  SlidersHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { sameOriginJson } from "@/lib/api";

interface QuickWorkspace {
  id: string;
  name: string;
  slug: string;
  viewerRole?: string;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [workspaces, setWorkspaces] = useState<QuickWorkspace[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    sameOriginJson<QuickWorkspace[]>("/api/workspaces/mine")
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        setWorkspaces(rows);
        if (rows[0]?.viewerRole === "ADMIN") {
          setIsAdmin(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  const navItems = useMemo(
    () =>
      isAdmin
        ? [
            { name: "Overview", href: "/dashboard", icon: Home },
            { name: "Clients", href: "/clients", icon: Store },
            { name: "Campaigns", href: "/campaigns", icon: Compass },
            { name: "New Campaign", href: "/campaigns/new", icon: Zap },
            { name: "Leads", href: "/leads", icon: Shield },
            { name: "Settings", href: "/settings", icon: Settings },
            { name: "Operations", href: "/admin", icon: SlidersHorizontal },
          ]
        : [{ name: "My Venue", href: "/clients", icon: Store }],
    [isAdmin]
  );

  const normalized = query.trim().toLowerCase();
  const filteredNav = normalized
    ? navItems.filter((item) => item.name.toLowerCase().includes(normalized))
    : navItems;
  const filteredWorkspaces = normalized
    ? workspaces.filter(
        (ws) =>
          ws.name.toLowerCase().includes(normalized) ||
          ws.slug.toLowerCase().includes(normalized)
      )
    : workspaces.slice(0, 5);

  const navigate = (href: string) => {
    router.push(href);
    setOpen(false);
    setQuery("");
  };

  const hasResults = filteredNav.length > 0 || filteredWorkspaces.length > 0;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-background/80 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -10 }}
            className="relative w-full max-w-xl bg-card border border-border rounded-lg overflow-hidden shadow-xl"
          >
            <div className="flex items-center px-4 h-12 border-b border-border gap-3">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                autoFocus
                placeholder="Jump to a page or client workspace..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="flex-1 bg-transparent border-none outline-none text-sm text-foreground placeholder:text-muted-foreground"
              />
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground bg-muted">
                ESC
              </kbd>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close command palette"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[55vh] overflow-y-auto p-2 custom-scrollbar space-y-3">
              {filteredNav.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground px-2 pt-1">Navigation</p>
                  {filteredNav.map((item) => (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => navigate(item.href)}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-md hover:bg-muted text-sm font-medium text-foreground transition-colors cursor-pointer"
                    >
                      <item.icon className="h-4 w-4 text-muted-foreground" />
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {filteredWorkspaces.length > 0 && (
                <div className="space-y-1 border-t border-border pt-2">
                  <p className="text-xs font-medium text-muted-foreground px-2">
                    Client Workspaces
                  </p>
                  {filteredWorkspaces.map((ws) => (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => navigate(`/clients/${ws.id}`)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-md hover:bg-muted text-sm transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <Store className="h-4 w-4 text-muted-foreground" />
                        <div className="text-left">
                          <p className="font-medium text-foreground">{ws.name}</p>
                          <p className="text-xs text-muted-foreground">{ws.slug}</p>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}

              {!hasResults && (
                <div className="py-12 text-center space-y-2">
                  <SearchX className="h-6 w-6 text-muted-foreground mx-auto" />
                  <p className="text-sm font-medium text-foreground">No results found</p>
                  <p className="text-xs text-muted-foreground">Try a different search term.</p>
                </div>
              )}
            </div>

            <div className="px-4 py-2 border-t border-border bg-muted/40 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Press Ctrl+K / Cmd+K anytime</span>
              <span>ESC to close</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
