"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Home,
  Store,
  MessageSquare,
  Compass,
  Shield,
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
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const adminNavItems = [
  { name: "Overview", href: "/dashboard", icon: Home },
  { name: "Clients", href: "/clients", icon: Store },
  { name: "Pipeline", href: "/pipeline", icon: MessageSquare },
  { name: "Campaigns", href: "/campaigns", icon: Compass },
  { name: "Leads", href: "/leads", icon: Shield },
  { name: "Operations", href: "/admin", icon: SlidersHorizontal },
];

const clientNavItems = [
  { name: "My Venue", href: "/clients", icon: Store },
  { name: "Pipeline", href: "/pipeline", icon: MessageSquare },
];

export function Sidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>("CLIENT");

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
      })
      .catch(() => {
        supabase.auth.getUser().then(({ data }) => {
          if (active && data.user?.email) {
            setUserEmail(data.user.email);
          }
        });
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  const isAdmin = userRole === "ADMIN";
  const navItems = isAdmin ? adminNavItems : clientNavItems;
  const homeHref = isAdmin ? "/dashboard" : "/clients";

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

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav className="flex flex-col gap-1">
      {navItems.map((item) => {
        const isActive =
          pathname === item.href ||
          (item.href !== "/dashboard" && pathname.startsWith(item.href));
        const Icon = item.icon;
        return (
          <Button
            key={item.href}
            asChild
            variant={isActive ? "default" : "ghost"}
            className={cn(
              "w-full justify-start gap-3 h-9 px-3 text-sm font-medium",
              isActive
                ? "btn-brand font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Link href={item.href} onClick={onNavigate}>
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.name}</span>
            </Link>
          </Button>
        );
      })}
    </nav>
  );

  const renderFooter = () => (
    <div className="flex flex-col gap-3">
      <Separator />
      {userEmail && (
        <div className="px-2">
          <p className="text-xs text-muted-foreground truncate" title={userEmail}>
            {userEmail}
          </p>
          <p className="text-[11px] font-medium text-foreground mt-0.5">
            {isAdmin ? "Administrator" : "Client"}
          </p>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 px-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleSignOut}
          className="flex-1 justify-start gap-2.5 text-muted-foreground hover:text-foreground"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Sign Out</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={toggleTheme}
          title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          aria-label="Toggle theme"
          className="shrink-0"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Frosted Top Bar */}
      <header className="lg:hidden fixed top-0 left-0 right-0 h-14 border-b app-glass px-4 flex items-center justify-between z-40">
        <Link href={homeHref} className="font-bold text-sm tracking-tight text-foreground">
          HyprLead
        </Link>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="icon-sm" aria-label="Toggle navigation">
                <Menu className="h-4 w-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="app-glass w-64 p-5 flex flex-col justify-between">
              <div className="flex flex-col gap-6">
                <SheetHeader className="p-0 text-left">
                  <SheetTitle className="text-base font-bold tracking-tight">HyprLead</SheetTitle>
                </SheetHeader>
                {renderNavLinks(() => setMobileOpen(false))}
              </div>
              {renderFooter()}
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* Desktop Frosted Sidebar */}
      <aside className="hidden lg:flex w-60 flex-col border-r app-glass shrink-0 h-screen sticky top-0 justify-between p-4 selection:bg-primary/20">
        <div className="flex flex-col gap-6">
          <div className="px-3 pt-1">
            <Link href={homeHref} className="inline-flex flex-col">
              <span className="font-bold text-base tracking-tight text-foreground">HyprLead</span>
              <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground mt-0.5">
                CreatVate Solutions
              </span>
            </Link>
          </div>
          {renderNavLinks()}
        </div>
        {renderFooter()}
      </aside>
    </>
  );
}
