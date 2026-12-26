"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { VenueMenuItem, VenueThemePreset } from "@/lib/server/microsite";
import { formatEditorialTitle, getVenueTheme } from "./venueThemes";

interface DishDetailViewProps {
  cardCode: string;
  workspaceName: string;
  sectionTitle: string;
  themePreset: VenueThemePreset;
  item: VenueMenuItem;
}

const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

function safeImageSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (MEDIA_PATH_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function DishDetailView({
  cardCode,
  workspaceName,
  sectionTitle,
  themePreset,
  item,
}: DishDetailViewProps) {
  const theme = getVenueTheme(themePreset);
  const [selectedPortion, setSelectedPortion] = useState<string>(item.portions[0] || "");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);

  const toggleExtra = (extra: string) => {
    setSelectedExtras((prev) =>
      prev.includes(extra) ? prev.filter((e) => e !== extra) : [...prev, extra]
    );
  };

  const imageUrl = safeImageSrc(item.imageUrl);
  const backHref = `/c/${encodeURIComponent(cardCode)}`;
  const claimHref = `/c/${encodeURIComponent(cardCode)}?favorite=${encodeURIComponent(item.name)}`;
  const venueDisplayName = formatEditorialTitle(workspaceName);
  const sectionDisplayName = formatEditorialTitle(sectionTitle);
  const dishDisplayName = formatEditorialTitle(item.name);

  const rootVars = {
    background: theme.pageBackdrop,
    color: theme.text,
    ["--background" as string]: theme.surface,
    ["--foreground" as string]: theme.text,
    ["--card" as string]: theme.glassBg,
    ["--card-foreground" as string]: theme.text,
    ["--primary" as string]: theme.accentBg,
    ["--primary-foreground" as string]: theme.accentText,
    ["--secondary" as string]: theme.surfaceMuted,
    ["--secondary-foreground" as string]: theme.text,
    ["--muted" as string]: theme.surfaceMuted,
    ["--muted-foreground" as string]: theme.textMuted,
    ["--accent" as string]: theme.accentSoft,
    ["--accent-foreground" as string]: theme.text,
    ["--border" as string]: theme.border,
    ["--input" as string]: theme.border,
    ["--ring" as string]: theme.accentBg,
    ["--venue-glass-bg" as string]: theme.glassBg,
    ["--venue-glass-border" as string]: theme.glassBorder,
    ["--venue-glass-dark-bg" as string]: theme.glassDarkBg,
    ["--venue-glass-dark-border" as string]: theme.glassDarkBorder,
    ["--venue-dock-bg" as string]: theme.dockBg,
  } as React.CSSProperties;

  return (
    <main className="min-h-screen" style={rootVars}>
      <div
        className="mx-auto min-h-screen w-full max-w-[440px] flex flex-col sm:shadow-[0_24px_80px_-24px_rgba(0,0,0,0.16)]"
        style={{ background: theme.pageBackdrop }}
      >
        {/* Full-bleed dish hero */}
        <div
          className="relative h-[340px] w-full overflow-hidden shrink-0"
          style={{ backgroundImage: theme.heroGradient }}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={dishDisplayName}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.22em] text-white/75">
                {venueDisplayName}
              </p>
              <p
                className="mt-2 font-venue-serif text-[34px] font-semibold leading-tight"
                style={{ color: theme.heroTitle }}
              >
                {dishDisplayName}
              </p>
            </div>
          )}

          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(10,9,8,0.40) 0%, transparent 42%, rgba(10,9,8,0.48) 100%)",
            }}
          />

          <Button
            asChild
            size="icon"
            variant="outline"
            className="glass-panel absolute top-4 left-4 h-10 w-10 rounded-full border shadow-sm"
          >
            <Link href={backHref} aria-label="Back to menu">
              <ChevronLeft className="h-5 w-5" strokeWidth={1.75} />
            </Link>
          </Button>

          {item.tag && (
            <Badge
              variant="outline"
              className="glass-dark absolute top-4 right-4 rounded-full px-3 py-1 text-[10.5px] font-medium tracking-wide"
              style={{ color: theme.heroTitle }}
            >
              {item.tag}
            </Badge>
          )}
        </div>

        {/* Overlapping frosted-glass detail sheet */}
        <div className="glass-panel relative -mt-6 flex-1 rounded-t-[28px] border-t px-5 pt-7 pb-28 space-y-6">
          <div className="space-y-2">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              {venueDisplayName} · {sectionDisplayName}
            </p>
            <div className="flex items-start justify-between gap-4">
              <h1
                className="font-venue-serif text-[32px] font-semibold leading-[1.08] tracking-[-0.01em]"
                style={{ color: theme.text }}
              >
                {dishDisplayName}
              </h1>
              {item.price && (
                <span className="shrink-0 text-[20px] font-bold tabular-nums pt-1 text-foreground">
                  {item.price}
                </span>
              )}
            </div>
            {item.description && (
              <p className="text-[14px] leading-relaxed pt-1 text-muted-foreground">
                {item.description}
              </p>
            )}
          </div>

          {item.portions.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-foreground">
                  Portion Options
                </p>
                <div className="flex flex-wrap gap-2">
                  {item.portions.map((portion) => {
                    const active = selectedPortion === portion;
                    return (
                      <Button
                        key={portion}
                        type="button"
                        variant={active ? "default" : "outline"}
                        size="sm"
                        aria-pressed={active}
                        onClick={() => setSelectedPortion(portion)}
                        className="rounded-full px-4 text-xs shadow-none"
                      >
                        {portion}
                      </Button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {item.extras.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-foreground">
                Extras
              </p>
              <div className="flex flex-wrap gap-2">
                {item.extras.map((extra) => {
                  const active = selectedExtras.includes(extra);
                  return (
                    <Button
                      key={extra}
                      type="button"
                      variant={active ? "secondary" : "outline"}
                      size="sm"
                      aria-pressed={active}
                      onClick={() => toggleExtra(extra)}
                      className={`rounded-full px-4 text-xs shadow-none ${
                        active ? "border-foreground/50 text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {active ? "✓ " : "+ "}
                      {extra}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          <Card className="glass-panel rounded-[20px] border py-4 gap-0 shadow-none">
            <CardContent className="px-4 text-xs leading-relaxed text-muted-foreground">
              Save this dish to your VIP Club profile for tailored specials and member perks.
            </CardContent>
          </Card>
        </div>

        {/* Sticky frosted-glass bottom CTA bar */}
        <div className="glass-dock fixed bottom-0 inset-x-0 z-40 border-t">
          <div className="mx-auto w-full max-w-[440px] px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center gap-2.5">
            <Button
              asChild
              variant="outline"
              className="h-12 px-5 rounded-full text-xs font-semibold shrink-0 shadow-none"
            >
              <Link href={backHref}>Menu</Link>
            </Button>
            <Button
              asChild
              className="h-12 flex-1 rounded-full text-[13.5px] font-semibold"
            >
              <Link href={claimHref}>
                Save &amp; Join VIP{item.price ? ` · ${item.price}` : ""}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}
