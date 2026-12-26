"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  LayoutGrid,
  Store,
  MessageSquare,
  Compass,
  Users,
  SlidersHorizontal,
  LogOut,
  Sun,
  Moon,
  Menu,
} from "lucide-react";
import { useState, useEffect, useMemo } from "react";
import { createClient } from "@/lib/supabase";
import { sameOriginJson } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badgeKey?: "activeCampaigns" | "totalLeads" | "openFlags";
}

const adminGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Operations",
    items: [
      { name: "Overview", href: "/dashboard", icon: LayoutGrid },
      { name: "Clients", href: "/clients", icon: Store },
      { name: "Pipeline", href: "/pipeline", icon: MessageSquare, badgeKey: "openFlags" },
    ],
  },
  {
    label: "Growth",
    items: [
      { name: "Campaigns", href: "/campaigns", icon: Compass, badgeKey: "activeCampaigns" },
      { name: "Leads", href: "/leads", icon: Users, badgeKey: "totalLeads" },
      { name: "Console", href: "/admin", icon: SlidersHorizontal },
    ],
  },
];

const clientGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Workspace",
    items: [
      { name: "My Venue", href: "/clients", icon: Store },
      { name: "Pipeline", href: "/pipeline", icon: MessageSquare, badgeKey: "openFlags" },
    ],
  },
];

function getEmailInitials(email: string | null): string {
  if (!email) return "CV";
  const prefix = email.split("@")[0] || "CV";
  const parts = prefix.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return prefix.slice(0, 2).toUpperCase();
}

export function Sidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>("CLIENT");
  const [counts, setCounts] = useState<{
    activeCampaigns?: number;
    totalLeads?: number;
    openFlags?: number;
  }>({});

  useEffect(() => {
    const activeTheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    setTheme(activeTheme);
  }, []);

  useEffect(() => {
    let active = true;
    sameOriginJson<{ email?: string | null; role?: string }>("/api/me")
      .then((me) => {
        if (!active) return;
        setUserEmail(me.email ?? null);
        if (me.role) setUserRole(me.role);
        if (me.role === "ADMIN") {
          sameOriginJson<{ activeCampaigns?: number; totalLeads?: number }>("/api/stats")
            .then((s) => {
              if (!active) return;
              setCounts((prev) => ({
                ...prev,
                activeCampaigns: s.activeCampaigns,
                totalLeads: s.totalLeads,
              }));
            })
            .catch(() => undefined);
        }
      })
      .catch(() => {
        supabase.auth.getUser().then(({ data }) => {
          if (active && data.user?.email) {
            setUserEmail(data.user.email);
          }
        });
      });

    sameOriginJson<{ workspaces?: Array<{ openFlagCount?: number }> }>("/api/pipeline/summary")
      .then((data) => {
        if (!active || !Array.isArray(data.workspaces)) return;
        const totalFlags = data.workspaces.reduce((acc, w) => acc + (w.openFlagCount || 0), 0);
        setCounts((prev) => ({ ...prev, openFlags: totalFlags }));
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [supabase]);

  const isAdmin = userRole === "ADMIN";
  const groups = isAdmin ? adminGroups : clientGroups;
  const homeHref = isAdmin ? "/dashboard" : "/clients";
  const initials = getEmailInitials(userEmail);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    localStorage.setItem("theme", nextTheme);
    if (nextTheme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
      router.replace("/login");
      router.refresh();
    } catch (err) {
      console.error("Sign out failed:", err);
    }
  };

  const renderBrand = (onClick?: () => void) => (
    <Link
      href={homeHref}
      onClick={onClick}
      className="flex items-center gap-2.5 px-2 py-1 group"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-foreground text-background text-xs font-bold tracking-tight shadow-sm">
        H.
      </div>
      <div className="min-w-0 leading-tight">
        <span className="block text-[14px] font-bold tracking-tight text-foreground truncate">
          HyprLead
        </span>
        <span className="block text-[10.5px] text-muted-foreground truncate">
          CreatVate Studio
        </span>
      </div>
    </Link>
  );

  const renderGroups = (onNavigate?: () => void) => (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-1">
          <span className="px-3 pb-1 text-[10.5px] font-medium tracking-wide text-muted-foreground/80">
            {group.label}
          </span>
          <nav className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href));
              const Icon = item.icon;
              const badgeVal = item.badgeKey ? counts[item.badgeKey] : undefined;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center justify-between gap-2.5 h-9 px-3 rounded-full text-[13px] transition-all",
                    isActive
                      ? "bg-foreground text-background font-semibold shadow-sm"
                      : "text-muted-foreground hover:bg-muted/80 hover:text-foreground font-medium"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={isActive ? 2.1 : 1.75} />
                    <span className="truncate">{item.name}</span>
                  </span>
                  {typeof badgeVal === "number" && badgeVal > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none shrink-0",
                        isActive
                          ? "bg-background/20 text-background"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {badgeVal > 999 ? "999+" : badgeVal}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
    </div>
  );

  const renderFooter = () => (
    <div className="flex flex-col gap-2">
      <div className="surface-subtle p-2.5 flex items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background text-[11px] font-semibold">
          {initials}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[11.5px] font-semibold text-foreground truncate" title={userEmail || undefined}>
            {userEmail ? userEmail.split("@")[0] : isAdmin ? "Admin" : "Client"}
          </p>
          <p className="text-[10px] text-muted-foreground truncate">
            {isAdmin ? "Administrator" : "Venue Partner"}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={theme === "dark" ? "Light mode" : "Dark mode"}
          className="rounded-full text-muted-foreground hover:text-foreground"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </Button>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={handleSignOut}
        className="w-full justify-start gap-2.5 h-8 px-3 rounded-full text-xs text-muted-foreground hover:text-foreground"
      >
        <LogOut className="h-3.5 w-3.5 shrink-0" />
        <span>Sign Out</span>
      </Button>
    </div>
  );

  return (
    <>
      {/* Mobile Frosted Header */}
      <header className="lg:hidden fixed top-0 left-0 right-0 h-14 border-b app-glass px-4 flex items-center justify-between z-40">
        {renderBrand()}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-full"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Toggle navigation"
                className="rounded-full"
              >
                <Menu className="h-4 w-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[248px] bg-sidebar p-4 flex flex-col justify-between">
              <div className="flex flex-col gap-6">
                <SheetHeader className="p-0 text-left">
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  {renderBrand(() => setMobileOpen(false))}
                </SheetHeader>
                {renderGroups(() => setMobileOpen(false))}
              </div>
              {renderFooter()}
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* Desktop Rail */}
      <aside className="hidden lg:flex w-[236px] flex-col border-r border-border/70 bg-sidebar shrink-0 h-screen sticky top-0 justify-between p-4 selection:bg-primary/20">
        <div className="flex flex-col gap-7">
          {renderBrand()}
          {renderGroups()}
        </div>
        {renderFooter()}
      </aside>
    </>
  );
}
