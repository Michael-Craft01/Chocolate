"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Search,
  Compass,
  Shield,
  Zap,
  Home,
  ChevronRight,
  SearchX,
  Store,
  SlidersHorizontal,
  MessageSquare,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { sameOriginJson } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";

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
            { name: "Pipeline", href: "/pipeline", icon: MessageSquare },
            { name: "Campaigns", href: "/campaigns", icon: Compass },
            { name: "New Campaign", href: "/campaigns/new", icon: Zap },
            { name: "Leads", href: "/leads", icon: Shield },
            { name: "Operations", href: "/admin", icon: SlidersHorizontal },
          ]
        : [
            { name: "My Venue", href: "/clients", icon: Store },
            { name: "Pipeline", href: "/pipeline", icon: MessageSquare },
          ],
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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl rounded-2xl p-0 gap-0 overflow-hidden" showCloseButton={false}>
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <div className="flex items-center px-4 h-14 gap-3 border-b border-border">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            autoFocus
            placeholder="Jump to a page or client..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 h-9 border-none bg-transparent shadow-none focus-visible:ring-0 px-0 text-sm"
          />
          <Badge variant="secondary" className="rounded-full text-[10px] font-mono text-muted-foreground px-2">
            ESC
          </Badge>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 custom-scrollbar flex flex-col gap-2">
          {filteredNav.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <p className="text-[11px] font-medium text-muted-foreground px-2 py-1">Pages</p>
              {filteredNav.map((item) => (
                <Button
                  key={item.href}
                  type="button"
                  variant="ghost"
                  onClick={() => navigate(item.href)}
                  className="w-full justify-start gap-3 h-9 text-sm font-medium"
                >
                  <item.icon className="h-4 w-4 text-muted-foreground" />
                  <span>{item.name}</span>
                </Button>
              ))}
            </div>
          )}

          {filteredWorkspaces.length > 0 && (
            <>
              <Separator />
              <div className="flex flex-col gap-0.5">
                <p className="text-[11px] font-medium text-muted-foreground px-2 py-1">Clients</p>
                {filteredWorkspaces.map((ws) => (
                  <Button
                    key={ws.id}
                    type="button"
                    variant="ghost"
                    onClick={() => navigate(`/clients/${ws.id}`)}
                    className="w-full justify-between h-11 px-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Store className="h-4 w-4 text-muted-foreground shrink-0" />
                      <div className="text-left min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{ws.name}</p>
                        <p className="text-[11px] text-muted-foreground font-mono truncate">
                          {ws.slug}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Button>
                ))}
              </div>
            </>
          )}

          {!hasResults && (
            <div className="py-12 flex flex-col items-center gap-2 text-center">
              <SearchX className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No matches</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
