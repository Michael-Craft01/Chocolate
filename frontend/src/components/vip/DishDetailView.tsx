"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { VenueMenuItem, VenueThemePreset } from "@/lib/server/microsite";
import { getVenueTheme } from "./venueThemes";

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

  return (
    <main
      className="min-h-screen"
      style={{ backgroundColor: theme.pageBg, color: theme.text }}
    >
      <div className="mx-auto min-h-screen w-full max-w-lg flex flex-col" style={{ backgroundColor: theme.surface }}>
        {/* Full-bleed dish photo hero */}
        <div className="relative h-80 w-full overflow-hidden shrink-0" style={{ backgroundImage: theme.heroGradient }}>
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={item.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center text-white">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] opacity-80">
                {workspaceName}
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight">{item.name}</p>
            </div>
          )}

          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0) 40%, rgba(0,0,0,0.35) 100%)",
            }}
          />

          <Link
            href={backHref}
            aria-label="Back to menu"
            className="absolute top-4 left-4 flex h-10 w-10 items-center justify-center rounded-full shadow-md transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surface,
              color: theme.text,
            }}
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>

          {item.tag && (
            <span
              className="absolute top-4 right-4 rounded-full px-3 py-1 text-[11px] font-semibold shadow-sm"
              style={{
                background: theme.accentBg,
                color: theme.accentText,
              }}
            >
              {item.tag}
            </span>
          )}
        </div>

        {/* Overlapping rounded detail sheet */}
        <div
          className="relative -mt-6 flex-1 rounded-t-3xl px-6 pt-7 pb-28 space-y-6"
          style={{ backgroundColor: theme.surface }}
        >
          <div className="space-y-2">
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: theme.textMuted }}
            >
              {workspaceName} · {sectionTitle}
            </p>
            <div className="flex items-start justify-between gap-4">
              <h1 className="text-2xl font-bold tracking-tight leading-tight">
                {item.name}
              </h1>
              {item.price && (
                <span className="shrink-0 text-xl font-bold tabular-nums">
                  {item.price}
                </span>
              )}
            </div>
            {item.description && (
              <p
                className="text-sm leading-relaxed pt-1"
                style={{ color: theme.textMuted }}
              >
                {item.description}
              </p>
            )}
          </div>

          {item.portions.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.text }}>
                Portion Options
              </p>
              <div className="flex flex-wrap gap-2">
                {item.portions.map((portion) => {
                  const active = selectedPortion === portion;
                  return (
                    <button
                      key={portion}
                      type="button"
                      onClick={() => setSelectedPortion(portion)}
                      className="h-9 px-4 rounded-full border text-xs font-semibold transition-all cursor-pointer"
                      style={
                        active
                          ? {
                              background: theme.accentBg,
                              color: theme.accentText,
                              borderColor: "transparent",
                            }
                          : {
                              backgroundColor: theme.surfaceMuted,
                              color: theme.text,
                              borderColor: theme.border,
                            }
                      }
                    >
                      {portion}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {item.extras.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.text }}>
                Extras
              </p>
              <div className="flex flex-wrap gap-2">
                {item.extras.map((extra) => {
                  const active = selectedExtras.includes(extra);
                  return (
                    <button
                      key={extra}
                      type="button"
                      onClick={() => toggleExtra(extra)}
                      className="h-9 px-4 rounded-full border text-xs font-medium transition-all cursor-pointer"
                      style={
                        active
                          ? {
                              backgroundColor: theme.accentSoft,
                              color: theme.text,
                              borderColor: theme.text,
                            }
                          : {
                              backgroundColor: theme.surfaceMuted,
                              color: theme.textMuted,
                              borderColor: theme.border,
                            }
                      }
                    >
                      {active ? "✓ " : "+ "}
                      {extra}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div
            className="rounded-xl border p-4 text-xs leading-relaxed"
            style={{
              backgroundColor: theme.surfaceMuted,
              borderColor: theme.border,
              color: theme.textMuted,
            }}
          >
            Love this dish? Save it as one of your favourites in our VIP Club for personalised specials and instant rewards.
          </div>
        </div>

        {/* Sticky bottom CTA bar */}
        <div
          className="fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-md"
          style={{
            backgroundColor: theme.dockBg,
            borderColor: theme.border,
          }}
        >
          <div className="mx-auto w-full max-w-lg px-5 py-3.5 flex items-center gap-3">
            <Link
              href={backHref}
              className="h-12 px-4 rounded-xl border text-xs font-semibold inline-flex items-center justify-center shrink-0"
              style={{
                borderColor: theme.border,
                color: theme.text,
                backgroundColor: theme.surface,
              }}
            >
              Menu
            </Link>
            <Link
              href={claimHref}
              className="h-12 flex-1 rounded-xl text-sm font-semibold inline-flex items-center justify-center px-4 shadow-md transition-opacity hover:opacity-95"
              style={{
                background: theme.accentBg,
                color: theme.accentText,
              }}
            >
              Save &amp; Claim VIP Perk{item.price ? ` · ${item.price}` : ""}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
