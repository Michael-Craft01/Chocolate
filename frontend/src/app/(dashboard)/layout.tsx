"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Sidebar } from "@/components/sidebar";
import { AuthGuard } from "@/components/auth-guard";
import { CommandPalette } from "@/components/CommandPalette";
import { ActiveCycleListener } from "@/components/dashboard/ActiveCycleListener";
import { Button } from "@/components/ui/button";

function TopUtilityBar() {
  const [dateLabel, setDateLabel] = useState("");

  useEffect(() => {
    setDateLabel(
      new Date().toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
      })
    );
  }, []);

  const triggerSearch = () => {
    const ev = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      metaKey: true,
      bubbles: true,
    });
    document.dispatchEvent(ev);
  };

  return (
    <div className="hidden lg:flex items-center justify-between h-14 px-8 border-b border-border/60 app-glass sticky top-0 z-30 shrink-0">
      <span className="text-xs font-medium text-muted-foreground">{dateLabel}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={triggerSearch}
        className="h-8 w-64 justify-between rounded-full bg-background/70 px-3 text-xs font-normal text-muted-foreground shadow-none hover:bg-background"
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" />
          <span>Search clients, pages...</span>
        </span>
        <kbd className="rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
          ⌘K
        </kbd>
      </Button>
    </div>
  );
}

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthGuard>
      <ActiveCycleListener />
      <div className="app-canvas flex h-screen text-foreground selection:bg-primary/20 font-sans overflow-hidden">
        <CommandPalette />
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          <TopUtilityBar />
          <main className="flex-1 overflow-y-auto pt-20 lg:pt-7 pb-12 px-5 sm:px-8 custom-scrollbar">
            <div className="w-full max-w-[1200px] mx-auto">{children}</div>
          </main>
        </div>
      </div>
    </AuthGuard>
  );
}
