"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, Home, Search, Sparkles, UtensilsCrossed, X } from "lucide-react";
import type { VenueMenuItem, VenueMicrositeConfig } from "@/lib/server/microsite";
import { getVenueTheme } from "./venueThemes";

export interface PublicQrPayload {
  code: string;
  label: string;
  workspaceName: string;
  countryCode: string;
  perkTitle: string;
  perkDescription: string | null;
  termsText: string | null;
  consentTextVersion: string;
  googleReviewUrl: string | null;
  microsite: VenueMicrositeConfig;
}

interface OptInResult {
  workspaceName: string;
  firstName: string;
  perkTitle: string;
  termsText: string | null;
  voucherCode: string;
  alreadyIssued: boolean;
  welcomeQueued: boolean;
  googleReviewUrl: string | null;
}

interface SlideItem {
  imageUrl: string | null;
  eyebrow: string;
  title: string;
  subtitle: string | null;
  href?: string;
}

type AppTab = "menu" | "events" | "info";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const PHONE_HREF_RE = /^[+\d\s()-]{6,32}$/;
const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

function safeImageSrc(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (MEDIA_PATH_RE.test(trimmed)) return trimmed;
  return safeHttpsHref(trimmed);
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "V";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function safeHttpsHref(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function safeTelHref(phone: string | null | undefined): string | null {
  if (!phone || !PHONE_HREF_RE.test(phone.trim())) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  return digits.length >= 6 ? `tel:${digits}` : null;
}

export function VipTapCard({
  card,
  initialFavoriteDish,
}: {
  card: PublicQrPayload;
  initialFavoriteDish?: string;
}) {
  const storageKey = `vip_pass:${card.code}`;
  const theme = getVenueTheme(card.microsite.themePreset);

  const [activeTab, setActiveTab] = useState<AppTab>("menu");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [slideIdx, setSlideIdx] = useState(0);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [dish1, setDish1] = useState(initialFavoriteDish || "");
  const [dish2, setDish2] = useState("");
  const [dish3, setDish3] = useState("");
  const [reviewRating, setReviewRating] = useState<number | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [birthdayMonth, setBirthdayMonth] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<OptInResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const menuSections = card.microsite.menuSections;
  const events = card.microsite.events;
  const socials = card.microsite.socials;

  const flatDishes = useMemo(() => {
    const list: Array<{ sectionTitle: string; item: VenueMenuItem }> = [];
    for (const section of menuSections) {
      for (const item of section.items) {
        list.push({ sectionTitle: section.title, item });
      }
    }
    return list;
  }, [menuSections]);

  const slides = useMemo<SlideItem[]>(() => {
    const list: SlideItem[] = [];
    const seenImgs = new Set<string>();

    for (const rawUrl of card.microsite.heroImages) {
      const safe = safeImageSrc(rawUrl);
      if (safe && !seenImgs.has(safe)) {
        seenImgs.add(safe);
        list.push({
          imageUrl: safe,
          eyebrow: card.label,
          title: card.workspaceName,
          subtitle: card.microsite.tagline || card.perkTitle,
        });
      }
    }

    const featuredWithImages = flatDishes.filter(
      (entry) => entry.item.featured && safeImageSrc(entry.item.imageUrl)
    );
    const otherWithImages = flatDishes.filter(
      (entry) => !entry.item.featured && safeImageSrc(entry.item.imageUrl)
    );

    for (const entry of [...featuredWithImages, ...otherWithImages]) {
      if (list.length >= 5) break;
      const safe = safeImageSrc(entry.item.imageUrl);
      if (!safe || seenImgs.has(safe)) continue;
      seenImgs.add(safe);
      list.push({
        imageUrl: safe,
        eyebrow: entry.item.tag || entry.sectionTitle,
        title: entry.item.name,
        subtitle: entry.item.price || entry.item.description,
        href: `/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(entry.item.slug)}`,
      });
    }

    if (list.length === 0) {
      list.push({
        imageUrl: null,
        eyebrow: card.label,
        title: card.workspaceName,
        subtitle: card.microsite.tagline || card.perkTitle,
      });
    }

    return list;
  }, [card.code, card.label, card.microsite.heroImages, card.microsite.tagline, card.perkTitle, card.workspaceName, flatDishes]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const quickDishSuggestions = useMemo(() => {
    return flatDishes.slice(0, 8).map((entry) => entry.item.name);
  }, [flatDishes]);

  const visibleDishes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return flatDishes.filter(({ sectionTitle, item }) => {
      if (selectedCategory !== "ALL" && sectionTitle !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        sectionTitle.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.tag?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [flatDishes, searchQuery, selectedCategory]);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Partial<OptInResult>;
      if (parsed && typeof parsed.voucherCode === "string" && typeof parsed.firstName === "string") {
        setResult({
          workspaceName: parsed.workspaceName || card.workspaceName,
          firstName: parsed.firstName,
          perkTitle: parsed.perkTitle || card.perkTitle,
          termsText: parsed.termsText ?? card.termsText,
          voucherCode: parsed.voucherCode,
          alreadyIssued: Boolean(parsed.alreadyIssued),
          welcomeQueued: Boolean(parsed.welcomeQueued),
          googleReviewUrl: safeHttpsHref(parsed.googleReviewUrl ?? card.googleReviewUrl),
        });
      }
    } catch {
      // sessionStorage may be unavailable in private browsing modes.
    }
  }, [storageKey, card.workspaceName, card.perkTitle, card.termsText, card.googleReviewUrl]);

  useEffect(() => {
    if (initialFavoriteDish && !result) {
      setDish1(initialFavoriteDish);
      setSheetOpen(true);
    }
  }, [initialFavoriteDish, result]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  const fillNextDishSlot = (dishName: string) => {
    const existing = [dish1, dish2, dish3].map((d) => d.trim().toLowerCase());
    if (existing.includes(dishName.toLowerCase())) return;
    if (!dish1.trim()) setDish1(dishName);
    else if (!dish2.trim()) setDish2(dishName);
    else if (!dish3.trim()) setDish3(dishName);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!consentAccepted) {
      setSubmitError("Please tick the box to agree to receive WhatsApp updates.");
      return;
    }

    const favoriteDishes = [dish1, dish2, dish3]
      .map((d) => d.trim())
      .filter((d) => d.length > 0);

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/qr/${encodeURIComponent(card.code)}/opt-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          favoriteDishes,
          reviewRating,
          reviewNote: reviewNote.trim() || null,
          birthdayMonth: birthdayMonth ? Number(birthdayMonth) : null,
          consentAccepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data?.error || "Could not complete sign-up. Please check your details.");
        return;
      }

      const issued = data as OptInResult;
      const sanitized: OptInResult = {
        ...issued,
        googleReviewUrl: safeHttpsHref(issued.googleReviewUrl),
      };
      setResult(sanitized);
      setShowPass(true);
      setSheetOpen(false);

      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(sanitized));
      } catch {
        // Ignore storage errors.
      }
    } catch {
      setSubmitError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    if (!result?.voucherCode) return;
    try {
      await navigator.clipboard.writeText(result.voucherCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleReset = () => {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors.
    }
    setResult(null);
    setShowPass(false);
    setFullName("");
    setPhone("");
    setDish1("");
    setDish2("");
    setDish3("");
    setReviewRating(null);
    setReviewNote("");
    setBirthdayMonth("");
    setConsentAccepted(false);
    setSubmitError(null);
    setCopiedCode(false);
  };

  const initials = getInitials(card.workspaceName);
  const phonePlaceholder =
    card.countryCode.toUpperCase() === "ZW" ? "e.g. 077 123 4567" : "e.g. +263 77 123 4567";
  const cardReviewUrl = safeHttpsHref(card.googleReviewUrl);

  const socialLinks = [
    { label: "Instagram", href: safeHttpsHref(socials.instagram), external: true },
    { label: "Facebook", href: safeHttpsHref(socials.facebook), external: true },
    { label: "TikTok", href: safeHttpsHref(socials.tiktok), external: true },
    { label: "Website", href: safeHttpsHref(socials.website), external: true },
    { label: "Call", href: safeTelHref(socials.phone), external: false },
  ].filter((link): link is { label: string; href: string; external: boolean } => Boolean(link.href));

  if (result && showPass) {
    const passReviewUrl = safeHttpsHref(result.googleReviewUrl);

    return (
      <main
        className="min-h-screen flex items-center justify-center px-4 py-8"
        style={{ backgroundColor: theme.pageBg, color: theme.text }}
      >
        <div
          className="w-full max-w-md overflow-hidden border rounded-2xl shadow-sm"
          style={{ backgroundColor: theme.surface, borderColor: theme.border }}
        >
          <div className="p-7 text-center space-y-3">
            <div
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border text-sm font-bold tracking-wider"
              style={{
                backgroundColor: theme.surfaceMuted,
                borderColor: theme.border,
                color: theme.text,
              }}
              aria-hidden="true"
            >
              {initials}
            </div>
            <div className="space-y-1">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: theme.textMuted }}
              >
                {result.workspaceName}
              </p>
              <h1 className="text-2xl font-bold tracking-tight">Welcome, {result.firstName}</h1>
              <p className="text-sm" style={{ color: theme.textMuted }}>
                {result.alreadyIssued
                  ? "Your active VIP pass is ready below."
                  : "Show this pass to your server to redeem."}
              </p>
            </div>
          </div>

          <div className="border-t border-dashed" style={{ borderColor: theme.border }} />

          <div className="p-7 space-y-5">
            <div
              className="rounded-xl border p-5 text-center space-y-3"
              style={{ backgroundColor: theme.surfaceMuted, borderColor: theme.border }}
            >
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: theme.textMuted }}
              >
                VIP Voucher Code
              </p>
              <p className="text-3xl font-mono font-bold tracking-widest tabular-nums select-all">
                {result.voucherCode}
              </p>
              <p className="text-sm font-semibold">{result.perkTitle}</p>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex h-9 items-center justify-center rounded-md border px-4 text-xs font-semibold transition-colors cursor-pointer"
                style={{
                  backgroundColor: theme.surface,
                  borderColor: theme.border,
                  color: theme.text,
                }}
              >
                {copiedCode ? "Copied" : "Copy Code"}
              </button>
            </div>

            {result.welcomeQueued && (
              <p className="text-xs text-center leading-relaxed" style={{ color: theme.textMuted }}>
                We have also queued a confirmation to your WhatsApp. Reply STOP anytime to opt out.
              </p>
            )}

            {result.termsText && (
              <p className="text-xs text-center leading-relaxed" style={{ color: theme.textMuted }}>
                {result.termsText}
              </p>
            )}

            {passReviewUrl && (
              <div className="border-t pt-5 space-y-2.5 text-center" style={{ borderColor: theme.border }}>
                <p className="text-sm" style={{ color: theme.textMuted }}>
                  Enjoyed your visit? Share an honest Google review.
                </p>
                <a
                  href={passReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-semibold shadow-sm transition-opacity hover:opacity-95"
                  style={{ background: theme.accentBg, color: theme.accentText }}
                >
                  Leave a Google Review
                </a>
              </div>
            )}

            <div className="flex flex-col items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPass(false)}
                className="text-xs font-semibold underline underline-offset-4 hover:opacity-80 cursor-pointer"
                style={{ color: theme.text }}
              >
                Back to Menu &amp; Venue
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs underline underline-offset-4 hover:opacity-80 cursor-pointer"
                style={{ color: theme.textMuted }}
              >
                Register another guest
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const currentSlide = slides[slideIdx % slides.length];

  const handleOpenVip = () => {
    if (result) {
      setShowPass(true);
    } else {
      setSheetOpen(true);
    }
  };

  return (
    <div
      className="min-h-screen"
      style={{ backgroundColor: theme.pageBg, color: theme.text }}
    >
      <div
        className="mx-auto min-h-screen w-full max-w-lg flex flex-col shadow-sm"
        style={{ backgroundColor: theme.surface }}
      >
        {/* Top Hero Meal Slideshow */}
        <header
          className="relative h-72 w-full overflow-hidden shrink-0"
          style={{ backgroundImage: theme.heroGradient }}
        >
          {currentSlide.imageUrl && (
            <img
              src={currentSlide.imageUrl}
              alt={currentSlide.title}
              className="h-full w-full object-cover transition-all duration-700"
            />
          )}

          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.18) 45%, rgba(0,0,0,0.78) 100%)",
            }}
          />

          {/* Top Bar */}
          <div className="absolute top-4 inset-x-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-bold text-white">
                {initials}
              </div>
              <span className="text-xs font-semibold tracking-wide text-white truncate drop-shadow-sm">
                {card.workspaceName}
              </span>
            </div>
            <span className="shrink-0 rounded-full bg-white/15 backdrop-blur-md border border-white/25 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-white">
              {card.label}
            </span>
          </div>

          {/* Slide Copy */}
          <div className="absolute bottom-10 inset-x-5 text-white space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/80">
              {currentSlide.eyebrow}
            </p>
            {currentSlide.href ? (
              <Link href={currentSlide.href} className="block group">
                <h1 className="text-2xl font-bold tracking-tight leading-tight text-white group-hover:underline">
                  {currentSlide.title}
                </h1>
              </Link>
            ) : (
              <h1 className="text-2xl font-bold tracking-tight leading-tight text-white">
                {currentSlide.title}
              </h1>
            )}
            {currentSlide.subtitle && (
              <p className="text-xs text-white/85 line-clamp-2 max-w-sm">
                {currentSlide.subtitle}
              </p>
            )}
          </div>

          {/* Slideshow Dots */}
          {slides.length > 1 && (
            <div className="absolute bottom-8 right-5 flex items-center gap-1.5">
              {slides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  aria-label={`Show slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === slideIdx ? "w-5 bg-white" : "w-1.5 bg-white/45"
                  }`}
                />
              ))}
            </div>
          )}
        </header>

        {/* Overlapping Rounded App Sheet */}
        <main
          className="relative -mt-6 flex-1 rounded-t-3xl px-5 pt-5 pb-28 space-y-5"
          style={{ backgroundColor: theme.surface }}
        >
          {/* Search Bar */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: theme.textMuted }}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== "menu") setActiveTab("menu");
              }}
              placeholder="Search dishes..."
              aria-label="Search menu dishes"
              className="w-full h-11 rounded-full border pl-10 pr-4 text-sm focus:outline-none"
              style={{
                backgroundColor: theme.surfaceMuted,
                borderColor: theme.border,
                color: theme.text,
              }}
            />
          </div>

          {/* Main Section Tabs */}
          <div className="flex items-center border-b gap-6" style={{ borderColor: theme.border }}>
            {(
              [
                { key: "menu", label: "Menu" },
                { key: "events", label: "Events" },
                { key: "info", label: "Reviews & Info" },
              ] as const
            ).map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className="relative pb-2.5 text-sm font-bold transition-colors cursor-pointer"
                  style={{ color: active ? theme.text : theme.textMuted }}
                >
                  {t.label}
                  {active && (
                    <span
                      className="absolute bottom-0 inset-x-0 h-0.5 rounded-full"
                      style={{ background: theme.accentBg }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* TAB: MENU */}
          {activeTab === "menu" && (
            <div className="space-y-5">
              {menuSections.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory("ALL")}
                    className="shrink-0 h-8 px-3.5 rounded-full border text-xs font-semibold transition-all cursor-pointer"
                    style={
                      selectedCategory === "ALL"
                        ? { background: theme.accentBg, color: theme.accentText, borderColor: "transparent" }
                        : { backgroundColor: theme.surfaceMuted, color: theme.textMuted, borderColor: theme.border }
                    }
                  >
                    All
                  </button>
                  {menuSections.map((section) => {
                    const active = selectedCategory === section.title;
                    return (
                      <button
                        key={section.title}
                        type="button"
                        onClick={() => setSelectedCategory(section.title)}
                        className="shrink-0 h-8 px-3.5 rounded-full border text-xs font-semibold transition-all cursor-pointer"
                        style={
                          active
                            ? { background: theme.accentBg, color: theme.accentText, borderColor: "transparent" }
                            : { backgroundColor: theme.surfaceMuted, color: theme.textMuted, borderColor: theme.border }
                        }
                      >
                        {section.title}
                      </button>
                    );
                  })}
                </div>
              )}

              {visibleDishes.length > 0 ? (
                <div className="grid grid-cols-2 gap-3.5">
                  {visibleDishes.map(({ sectionTitle, item }) => {
                    const img = safeImageSrc(item.imageUrl);
                    return (
                      <Link
                        key={item.slug}
                        href={`/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(item.slug)}`}
                        className="group overflow-hidden rounded-2xl border flex flex-col transition-transform active:scale-[0.98]"
                        style={{
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                        }}
                      >
                        <div
                          className="relative aspect-[4/3] w-full overflow-hidden shrink-0"
                          style={{ backgroundImage: img ? undefined : theme.heroGradient }}
                        >
                          {img ? (
                            <img
                              src={img}
                              alt={item.name}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center p-3 text-center">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-white/85">
                                {sectionTitle}
                              </span>
                            </div>
                          )}
                          {item.tag && (
                            <span
                              className="absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-semibold shadow-sm"
                              style={{ background: theme.accentBg, color: theme.accentText }}
                            >
                              {item.tag}
                            </span>
                          )}
                        </div>
                        <div className="p-3 flex flex-col gap-1 flex-1">
                          <h3 className="text-sm font-bold leading-snug line-clamp-1">
                            {item.name}
                          </h3>
                          {item.description && (
                            <p
                              className="text-[11px] leading-snug line-clamp-2 flex-1"
                              style={{ color: theme.textMuted }}
                            >
                              {item.description}
                            </p>
                          )}
                          {item.price && (
                            <p className="text-sm font-bold tabular-nums pt-0.5">
                              {item.price}
                            </p>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="rounded-2xl border border-dashed p-6 text-center text-xs"
                  style={{ borderColor: theme.border, color: theme.textMuted }}
                >
                  {menuSections.length === 0
                    ? "Menu coming soon. Tap VIP below to claim your perk."
                    : "No dishes match your search."}
                </div>
              )}

              {/* Featured VIP Club Promo Banner */}
              <div
                className="rounded-2xl border p-4 space-y-3"
                style={{ backgroundColor: theme.surfaceMuted, borderColor: theme.border }}
              >
                <div className="space-y-0.5">
                  <p
                    className="text-[10px] font-bold uppercase tracking-[0.16em]"
                    style={{ color: theme.textMuted }}
                  >
                    VIP Club Perk
                  </p>
                  <h2 className="text-base font-bold tracking-tight">{card.perkTitle}</h2>
                  {card.perkDescription && (
                    <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                      {card.perkDescription}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleOpenVip}
                  className="w-full h-11 rounded-xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-95 cursor-pointer"
                  style={{ background: theme.accentBg, color: theme.accentText }}
                >
                  {result ? `View My VIP Pass (${result.voucherCode})` : "Claim VIP Perk"}
                </button>
              </div>
            </div>
          )}

          {/* TAB: EVENTS */}
          {activeTab === "events" && (
            <div className="space-y-3">
              {events.length > 0 ? (
                events.map((event, idx) => (
                  <div
                    key={`${event.title}-${idx}`}
                    className="rounded-2xl border p-4 space-y-1.5"
                    style={{ backgroundColor: theme.surfaceMuted, borderColor: theme.border }}
                  >
                    {event.dateLabel && (
                      <p
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: theme.textMuted }}
                      >
                        {event.dateLabel}
                      </p>
                    )}
                    <h3 className="text-base font-bold tracking-tight">{event.title}</h3>
                    {event.description && (
                      <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                        {event.description}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <div
                  className="rounded-2xl border border-dashed p-6 text-center text-xs"
                  style={{ borderColor: theme.border, color: theme.textMuted }}
                >
                  No upcoming events posted yet.
                </div>
              )}
            </div>
          )}

          {/* TAB: REVIEWS & INFO */}
          {activeTab === "info" && (
            <div className="space-y-4">
              {(card.microsite.tagline || card.microsite.address || card.microsite.openingHours) && (
                <div
                  className="rounded-2xl border p-5 space-y-2"
                  style={{ backgroundColor: theme.surfaceMuted, borderColor: theme.border }}
                >
                  <h2 className="text-base font-bold tracking-tight">{card.workspaceName}</h2>
                  {card.microsite.tagline && (
                    <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                      {card.microsite.tagline}
                    </p>
                  )}
                  {card.microsite.address && (
                    <p className="text-xs font-medium">{card.microsite.address}</p>
                  )}
                  {card.microsite.openingHours && (
                    <p className="text-xs" style={{ color: theme.textMuted }}>
                      {card.microsite.openingHours}
                    </p>
                  )}
                </div>
              )}

              {cardReviewUrl && (
                <a
                  href={cardReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-95"
                  style={{ background: theme.accentBg, color: theme.accentText }}
                >
                  Leave an Honest Google Review
                </a>
              )}

              {socialLinks.length > 0 && (
                <div className="space-y-2.5">
                  <p
                    className="text-[10px] font-bold uppercase tracking-[0.16em]"
                    style={{ color: theme.textMuted }}
                  >
                    Connect With Us
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {socialLinks.map((link) => (
                      <a
                        key={link.label}
                        href={link.href}
                        {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        className="inline-flex h-10 items-center justify-center rounded-full border px-4 text-xs font-semibold transition-colors"
                        style={{
                          backgroundColor: theme.surfaceMuted,
                          borderColor: theme.border,
                          color: theme.text,
                        }}
                      >
                        {link.label}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {card.termsText && (
                <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                  {card.termsText}
                </p>
              )}
            </div>
          )}
        </main>

        {/* Fixed Bottom Mobile App Navbar */}
        <nav
          aria-label="Venue navigation"
          className="fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-md"
          style={{ backgroundColor: theme.dockBg, borderColor: theme.border }}
        >
          <div className="mx-auto w-full max-w-lg grid grid-cols-4 items-center px-2 py-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("menu");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="flex flex-col items-center gap-0.5 py-1 text-[10px] font-semibold cursor-pointer"
              style={{ color: activeTab === "menu" ? theme.text : theme.textMuted }}
            >
              <Home className="h-4 w-4" />
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("menu");
                setSelectedCategory("ALL");
              }}
              className="flex flex-col items-center gap-0.5 py-1 text-[10px] font-semibold cursor-pointer"
              style={{ color: activeTab === "menu" ? theme.text : theme.textMuted }}
            >
              <UtensilsCrossed className="h-4 w-4" />
              <span>Menu</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("events")}
              className="flex flex-col items-center gap-0.5 py-1 text-[10px] font-semibold cursor-pointer"
              style={{ color: activeTab === "events" ? theme.text : theme.textMuted }}
            >
              <Calendar className="h-4 w-4" />
              <span>Events</span>
            </button>

            <button
              type="button"
              onClick={handleOpenVip}
              className="mx-auto flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold shadow-sm cursor-pointer"
              style={{ background: theme.accentBg, color: theme.accentText }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>VIP</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Slide-Up VIP Opt-In Sheet */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Claim VIP Perk"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border shadow-2xl p-6 space-y-5"
            style={{
              backgroundColor: theme.surface,
              borderColor: theme.border,
              color: theme.text,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="mx-auto h-1 w-10 rounded-full sm:hidden"
              style={{ backgroundColor: theme.border }}
              aria-hidden="true"
            />

            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <p
                  className="text-[11px] font-semibold uppercase tracking-[0.14em]"
                  style={{ color: theme.textMuted }}
                >
                  {card.workspaceName}
                </p>
                <h2 className="text-lg font-bold tracking-tight">{card.perkTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-md cursor-pointer"
                style={{ color: theme.textMuted }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="fullName"
                  className="text-xs font-semibold block"
                  style={{ color: theme.textMuted }}
                >
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  maxLength={120}
                  autoComplete="name"
                  autoCapitalize="words"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Rudo Moyo"
                  className="w-full h-11 rounded-md border px-3.5 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.surfaceMuted,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="phone"
                  className="text-xs font-semibold block"
                  style={{ color: theme.textMuted }}
                >
                  WhatsApp Number
                </label>
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  maxLength={24}
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={phonePlaceholder}
                  className="w-full h-11 rounded-md border px-3.5 text-sm tabular-nums focus:outline-none"
                  style={{
                    backgroundColor: theme.surfaceMuted,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold block" style={{ color: theme.textMuted }}>
                  Top 3 Favourite Dishes <span className="font-normal opacity-80">(optional)</span>
                </span>
                <div className="space-y-2">
                  {[
                    { val: dish1, set: setDish1, ph: "Favourite dish 1" },
                    { val: dish2, set: setDish2, ph: "Favourite dish 2" },
                    { val: dish3, set: setDish3, ph: "Favourite dish 3" },
                  ].map((field, idx) => (
                    <input
                      key={idx}
                      type="text"
                      maxLength={60}
                      value={field.val}
                      onChange={(e) => field.set(e.target.value)}
                      placeholder={field.ph}
                      aria-label={field.ph}
                      className="w-full h-10 rounded-md border px-3.5 text-sm focus:outline-none"
                      style={{
                        backgroundColor: theme.surfaceMuted,
                        borderColor: theme.border,
                        color: theme.text,
                      }}
                    />
                  ))}
                </div>
                {quickDishSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {quickDishSuggestions.map((dish) => (
                      <button
                        key={dish}
                        type="button"
                        onClick={() => fillNextDishSlot(dish)}
                        className="rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                        style={{
                          backgroundColor: theme.surfaceMuted,
                          borderColor: theme.border,
                          color: theme.textMuted,
                        }}
                      >
                        + {dish}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold block" style={{ color: theme.textMuted }}>
                  Quick Rating &amp; Review <span className="font-normal opacity-80">(optional)</span>
                </span>
                <div className="flex items-center gap-2" role="group" aria-label="Experience rating">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const active = reviewRating === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setReviewRating(active ? null : value)}
                        aria-pressed={active}
                        className="flex-1 h-10 rounded-md border text-sm font-semibold tabular-nums cursor-pointer"
                        style={
                          active
                            ? { background: theme.accentBg, color: theme.accentText, borderColor: "transparent" }
                            : { backgroundColor: theme.surfaceMuted, borderColor: theme.border, color: theme.textMuted }
                        }
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Share a quick thought about your visit..."
                  aria-label="Review note"
                  className="w-full rounded-md border px-3.5 py-2.5 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.surfaceMuted,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="birthdayMonth"
                  className="text-xs font-semibold block"
                  style={{ color: theme.textMuted }}
                >
                  Birthday Month <span className="font-normal opacity-80">(optional)</span>
                </label>
                <select
                  id="birthdayMonth"
                  value={birthdayMonth}
                  onChange={(e) => setBirthdayMonth(e.target.value)}
                  className="w-full h-11 rounded-md border px-3 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.surfaceMuted,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                >
                  <option value="">Prefer not to say</option>
                  {MONTHS.map((name, idx) => (
                    <option key={name} value={String(idx + 1)}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <label
                className="flex items-start gap-2.5 text-xs leading-relaxed cursor-pointer pt-1"
                style={{ color: theme.textMuted }}
              >
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 rounded"
                  required
                />
                <span>
                  I agree to receive personalised WhatsApp messages, offers, and updates from{" "}
                  {card.workspaceName}. I can reply STOP at any time to unsubscribe.
                </span>
              </label>

              {submitError && (
                <p className="text-xs text-red-500 border border-red-500/30 rounded-md p-3 bg-red-500/10">
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl px-4 text-sm font-semibold shadow-sm disabled:opacity-50 cursor-pointer"
                style={{ background: theme.accentBg, color: theme.accentText }}
              >
                {submitting ? "Generating VIP Pass..." : "Get My VIP Pass"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
