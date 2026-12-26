"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Sparkles, Sun, Moon } from "lucide-react";

const TOUR_PATHS = ["/dashboard", "/campaigns", "/leads"];

export function TopControls() {
  const pathname = usePathname();
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    const activeTheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    setTheme(activeTheme);
  }, []);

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

  const restartTour = () => {
    localStorage.removeItem("has_seen_dashboard_tour");
    localStorage.removeItem("has_seen_campaigns_tour");
    localStorage.removeItem("has_seen_leads_tour");
    window.location.reload();
  };

  const showTour = TOUR_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  return (
    <div className="flex items-center justify-end gap-2 mb-4">
      {showTour && (
        <button
          type="button"
          onClick={restartTour}
          className="h-8 px-2.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors cursor-pointer"
          title="Restart Tour"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Tour</span>
        </button>
      )}

      <button
        type="button"
        onClick={toggleTheme}
        className="h-8 w-8 rounded-md border border-border bg-background hover:bg-muted text-foreground flex items-center justify-center transition-colors cursor-pointer"
        title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
        aria-label="Toggle theme"
      >
        {theme === "dark" ? (
          <Sun className="h-3.5 w-3.5" />
        ) : (
          <Moon className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
