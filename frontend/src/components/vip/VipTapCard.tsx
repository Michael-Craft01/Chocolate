"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Calendar, Clock, MapPin, Search, UtensilsCrossed } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { VenueMenuItem, VenueMicrositeConfig } from "@/lib/server/microsite";
import { formatEditorialTitle, getVenueTheme } from "./venueThemes";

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

function safeHttpsHref(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function safeImageSrc(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (MEDIA_PATH_RE.test(trimmed)) return trimmed;
  return safeHttpsHref(trimmed);
}

function safeTelHref(phone: string | null | undefined): string | null {
  if (!phone || !PHONE_HREF_RE.test(phone.trim())) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  return digits.length >= 6 ? `tel:${digits}` : null;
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

function renderSplitEditorialTitle(title: string) {
  const formatted = formatEditorialTitle(title);
  if (!formatted) return null;
  const spaceIdx = formatted.indexOf(" ");
  if (spaceIdx === -1) {
    return <span className="block">{formatted}</span>;
  }
  const firstWord = formatted.slice(0, spaceIdx);
  const rest = formatted.slice(spaceIdx + 1);
  return (
    <>
      <span className="block">{firstWord}</span>
      <span className="block italic font-medium">{rest}</span>
    </>
  );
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
  const venueDisplayName = formatEditorialTitle(card.workspaceName);
  const taglineDisplay = card.microsite.tagline
    ? formatEditorialTitle(card.microsite.tagline)
    : null;

  const [activeTab, setActiveTab] = useState<AppTab>("menu");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllMenu, setShowAllMenu] = useState(false);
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

  const touchStartX = useRef<number | null>(null);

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

  const firstSafeHeroImage = useMemo(() => {
    for (const rawUrl of card.microsite.heroImages) {
      const safe = safeImageSrc(rawUrl);
      if (safe) return safe;
    }
    return null;
  }, [card.microsite.heroImages]);

  const slides = useMemo<SlideItem[]>(() => {
    const list: SlideItem[] = [];
    const seenImgs = new Set<string>();
    const heroEyebrow =
      card.label.trim().toLowerCase() === "main card"
        ? "Signature Venue"
        : formatEditorialTitle(card.label);

    for (const rawUrl of card.microsite.heroImages) {
      const safe = safeImageSrc(rawUrl);
      if (safe && !seenImgs.has(safe)) {
        seenImgs.add(safe);
        list.push({
          imageUrl: safe,
          eyebrow: heroEyebrow,
          title: card.workspaceName,
          subtitle: taglineDisplay || card.perkTitle,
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
        eyebrow: formatEditorialTitle(entry.item.tag || entry.sectionTitle),
        title: entry.item.name,
        subtitle: entry.item.description || entry.item.price,
        href: `/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(entry.item.slug)}`,
      });
    }

    if (list.length === 0) {
      list.push({
        imageUrl: null,
        eyebrow: heroEyebrow,
        title: card.workspaceName,
        subtitle: taglineDisplay || card.perkTitle,
      });
    }

    return list;
  }, [
    card.code,
    card.label,
    card.microsite.heroImages,
    card.perkTitle,
    card.workspaceName,
    flatDishes,
    taglineDisplay,
  ]);

  useEffect(() => {
    if (slides.length <= 1 || sheetOpen || showPass) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [slides.length, sheetOpen, showPass]);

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

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    if (touchStartX.current === null || slides.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX !== "number") {
      touchStartX.current = null;
      return;
    }
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    setSlideIdx((prev) =>
      delta < 0 ? (prev + 1) % slides.length : (prev - 1 + slides.length) % slides.length
    );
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

  // Scope shadcn/ui & glass CSS variables to the venue theme so html.dark from the dashboard never leaks in.
  const rootVars = {
    background: theme.pageBackdrop,
    color: theme.text,
    ["--background" as string]: theme.surface,
    ["--foreground" as string]: theme.text,
    ["--card" as string]: theme.glassBg,
    ["--card-foreground" as string]: theme.text,
    ["--popover" as string]: theme.glassBg,
    ["--popover-foreground" as string]: theme.text,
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

  if (result && showPass) {
    const passReviewUrl = safeHttpsHref(result.googleReviewUrl);

    return (
      <main
        className="min-h-screen flex items-center justify-center px-4 py-8"
        style={rootVars}
      >
        <Card className="glass-panel w-full max-w-[400px] overflow-hidden rounded-[26px] border py-0 gap-0 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.22)]">
          <CardHeader
            className="glass-dark border-b p-7 text-center items-center gap-3"
            style={{ color: theme.cardDarkText }}
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full border font-venue-serif text-lg font-semibold"
              style={{
                borderColor: "rgba(223,192,134,0.45)",
                color: theme.heroTitle,
                backgroundColor: "rgba(255,255,255,0.05)",
              }}
              aria-hidden="true"
            >
              {initials}
            </div>
            <div className="space-y-1">
              <p
                className="text-[10.5px] font-medium uppercase tracking-[0.22em]"
                style={{ color: theme.ctaPillBg }}
              >
                {formatEditorialTitle(result.workspaceName)}
              </p>
              <CardTitle
                className="font-venue-serif text-[32px] font-semibold leading-tight"
                style={{ color: theme.cardDarkText }}
              >
                Welcome, <span className="italic font-medium">{result.firstName}</span>
              </CardTitle>
              <CardDescription
                className="text-xs leading-relaxed"
                style={{ color: theme.cardDarkMuted }}
              >
                {result.alreadyIssued
                  ? "Your active VIP pass is ready below."
                  : "Present this pass to your server to redeem."}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="p-6 space-y-5">
            <Card className="glass-panel rounded-[20px] border p-5 py-5 gap-3 text-center items-center shadow-none">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                VIP Voucher Code
              </p>
              <p className="text-3xl font-mono font-bold tracking-widest tabular-nums select-all text-foreground">
                {result.voucherCode}
              </p>
              <p className="text-sm font-semibold text-foreground">{result.perkTitle}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCode}
                className="rounded-full px-5"
              >
                {copiedCode ? "Copied" : "Copy Code"}
              </Button>
            </Card>

            {result.welcomeQueued && (
              <p className="text-xs text-center leading-relaxed text-muted-foreground">
                A confirmation has also been queued for your WhatsApp. Reply STOP anytime to opt out.
              </p>
            )}

            {result.termsText && (
              <p className="text-xs text-center leading-relaxed text-muted-foreground">
                {result.termsText}
              </p>
            )}

            {passReviewUrl && (
              <>
                <Separator />
                <div className="space-y-2.5 text-center">
                  <p className="text-xs text-muted-foreground">
                    Enjoyed your visit? Leave an honest Google review.
                  </p>
                  <Button
                    asChild
                    className="h-11 w-full rounded-full text-sm font-semibold"
                    style={{ backgroundColor: theme.ctaPillBg, color: theme.ctaPillText }}
                  >
                    <a href={passReviewUrl} target="_blank" rel="noopener noreferrer">
                      Leave a Google Review
                    </a>
                  </Button>
                </div>
              </>
            )}

            <div className="flex flex-col items-center gap-2 pt-1">
              <Button
                type="button"
                onClick={() => setShowPass(false)}
                className="h-11 w-full rounded-full text-sm font-semibold"
              >
                Back to Menu
              </Button>
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={handleReset}
                className="text-xs text-muted-foreground"
              >
                Register another guest
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  const currentSlide = slides[slideIdx % slides.length];
  const isSearching = searchQuery.trim().length > 0;
  const showRail = !isSearching && !showAllMenu;

  const handleOpenVip = () => {
    if (result) {
      setShowPass(true);
    } else {
      setSheetOpen(true);
    }
  };

  const renderDishCard = (sectionTitle: string, item: VenueMenuItem, className: string) => {
    const img = safeImageSrc(item.imageUrl);
    return (
      <Link
        key={item.slug}
        href={`/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(item.slug)}`}
        className={`group block ${className}`}
      >
        <Card className="glass-dark h-full overflow-hidden rounded-[20px] border py-0 gap-0 shadow-none transition-transform active:scale-[0.98]">
          <div className="relative aspect-[4/3] w-full overflow-hidden shrink-0">
            {img ? (
              <img
                src={img}
                alt={item.name}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center p-3 text-center"
                style={{ backgroundImage: theme.heroGradient }}
              >
                <span
                  className="font-venue-serif text-lg font-medium tracking-wide"
                  style={{ color: theme.heroTitle }}
                >
                  {formatEditorialTitle(sectionTitle)}
                </span>
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-12"
              style={{
                background:
                  "linear-gradient(180deg, transparent 0%, rgba(18, 18, 18, 0.72) 100%)",
              }}
            />
            {item.tag && (
              <Badge
                variant="secondary"
                className="absolute top-2.5 left-2.5 border border-white/15 bg-black/55 backdrop-blur-md text-[10px] font-medium tracking-wide"
                style={{ color: theme.heroTitle }}
              >
                {item.tag}
              </Badge>
            )}
          </div>

          <CardContent className="px-3.5 pt-2.5 pb-4 flex flex-col gap-1 flex-1">
            <h3
              className="text-[15px] font-semibold leading-snug line-clamp-1"
              style={{ color: theme.cardDarkText }}
            >
              {formatEditorialTitle(item.name)}
            </h3>
            {item.description && (
              <p
                className="text-[11.5px] leading-snug line-clamp-1 flex-1"
                style={{ color: theme.cardDarkMuted }}
              >
                {item.description}
              </p>
            )}
            {item.price && (
              <p
                className="text-[15.5px] font-bold tabular-nums pt-1"
                style={{ color: theme.cardDarkText }}
              >
                {item.price}
              </p>
            )}
          </CardContent>
        </Card>
      </Link>
    );
  };

  return (
    <div className="min-h-screen" style={rootVars}>
      <div
        className="mx-auto min-h-screen w-full max-w-[440px] flex flex-col sm:shadow-[0_24px_80px_-24px_rgba(0,0,0,0.16)]"
        style={{ background: theme.pageBackdrop }}
      >
        {/* Minimal Editorial Hero Slideshow */}
        <header
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative h-[340px] sm:h-[360px] w-full overflow-hidden shrink-0 select-none"
          style={{ backgroundImage: theme.heroGradient }}
        >
          {currentSlide.imageUrl && (
            <img
              src={currentSlide.imageUrl}
              alt={formatEditorialTitle(currentSlide.title)}
              className="h-full w-full object-cover transition-all duration-700"
            />
          )}

          {/* Directional scrim for effortless legibility */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(10,9,8,0.82) 0%, rgba(10,9,8,0.44) 54%, rgba(10,9,8,0.12) 100%)",
            }}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(10,9,8,0.28) 0%, transparent 32%, transparent 66%, rgba(10,9,8,0.70) 100%)",
            }}
          />

          {/* Single minimal frosted-glass venue label */}
          <div className="absolute top-5 left-5">
            <Badge
              variant="outline"
              className="glass-dark rounded-full px-3.5 py-1.5 text-[11px] font-medium tracking-[0.06em] text-white/95"
            >
              {venueDisplayName}
            </Badge>
          </div>

          {/* Left-Aligned Editorial Serif Headline */}
          <div className="absolute bottom-14 left-5 right-10 space-y-2">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.22em] text-white/75">
              {currentSlide.eyebrow}
            </p>
            {currentSlide.href ? (
              <Link href={currentSlide.href} className="block group">
                <h1
                  className="font-venue-serif text-[40px] sm:text-[44px] font-semibold leading-[0.98] tracking-[-0.01em] transition-opacity group-hover:opacity-90"
                  style={{ color: theme.heroTitle }}
                >
                  {renderSplitEditorialTitle(currentSlide.title)}
                </h1>
              </Link>
            ) : (
              <h1
                className="font-venue-serif text-[40px] sm:text-[44px] font-semibold leading-[0.98] tracking-[-0.01em]"
                style={{ color: theme.heroTitle }}
              >
                {renderSplitEditorialTitle(currentSlide.title)}
              </h1>
            )}
            {currentSlide.subtitle && (
              <p className="text-[12.5px] leading-relaxed text-white/75 max-w-[240px] line-clamp-2">
                {currentSlide.subtitle}
              </p>
            )}
          </div>

          {/* Minimal Slide Indicators */}
          {slides.length > 1 && (
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
              {slides.map((_, idx) => {
                const active = idx === slideIdx % slides.length;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSlideIdx(idx)}
                    aria-label={`Show slide ${idx + 1}`}
                    aria-current={active ? "true" : undefined}
                    className="h-1.5 rounded-full transition-all cursor-pointer"
                    style={{
                      width: active ? "18px" : "6px",
                      backgroundColor: active ? theme.heroTitle : "rgba(255,255,255,0.38)",
                    }}
                  />
                );
              })}
            </div>
          )}
        </header>

        {/* Overlapping Frosted-Glass Main Surface */}
        <main className="glass-panel relative -mt-6 flex-1 rounded-t-[28px] border-t px-5 pt-6 pb-24 space-y-5">
          {/* MENU TAB */}
          {activeTab === "menu" && (
            <div className="space-y-5">
              {flatDishes.length > 0 && (
                <div className="relative">
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes, drinks..."
                    aria-label="Search menu dishes"
                    className="h-11 rounded-full pl-4 pr-10 shadow-none"
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.glassBorder,
                    }}
                  />
                  <Search
                    className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                </div>
              )}

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h2
                    className="text-[24px] font-bold tracking-[-0.03em]"
                    style={{ color: theme.text }}
                  >
                    Menu
                  </h2>

                  {flatDishes.length > 4 && !isSearching && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllMenu((prev) => !prev)}
                      className="rounded-full text-xs text-muted-foreground hover:text-foreground"
                    >
                      {showAllMenu ? "Show rail" : `View all (${flatDishes.length})`}
                    </Button>
                  )}
                </div>

                {menuSections.length > 0 && (
                  <Tabs value={selectedCategory} onValueChange={setSelectedCategory}>
                    <TabsList
                      variant="line"
                      className="w-full justify-start overflow-x-auto no-scrollbar p-0 h-auto gap-4 border-b rounded-none pb-2"
                      style={{ borderColor: theme.glassBorder }}
                    >
                      <TabsTrigger
                        value="ALL"
                        className="flex-none px-0 py-1 text-[13px] font-medium data-[state=active]:text-foreground text-muted-foreground"
                      >
                        All
                      </TabsTrigger>
                      {menuSections.map((section) => (
                        <TabsTrigger
                          key={section.title}
                          value={section.title}
                          className="flex-none px-0 py-1 text-[13px] font-medium data-[state=active]:text-foreground text-muted-foreground"
                        >
                          {formatEditorialTitle(section.title)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}
              </div>

              {menuSections.length === 0 ? (
                <Card className="glass-panel rounded-[22px] border py-5 gap-4 shadow-none">
                  <CardHeader className="px-5 gap-1">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      House Details
                    </p>
                    <CardTitle
                      className="font-venue-serif text-[26px] font-semibold leading-tight"
                      style={{ color: theme.text }}
                    >
                      {venueDisplayName}
                    </CardTitle>
                    {taglineDisplay && (
                      <CardDescription className="text-[13px]">
                        {taglineDisplay}
                      </CardDescription>
                    )}
                  </CardHeader>

                  {(card.microsite.openingHours || card.microsite.address) && (
                    <>
                      <Separator />
                      <CardContent className="px-5 space-y-2.5 text-[13px] text-foreground">
                        {card.microsite.openingHours && (
                          <div className="flex items-start gap-2.5">
                            <Clock
                              className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                              strokeWidth={1.75}
                            />
                            <span>{formatEditorialTitle(card.microsite.openingHours)}</span>
                          </div>
                        )}
                        {card.microsite.address && (
                          <div className="flex items-start gap-2.5">
                            <MapPin
                              className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                              strokeWidth={1.75}
                            />
                            <span>{formatEditorialTitle(card.microsite.address)}</span>
                          </div>
                        )}
                      </CardContent>
                    </>
                  )}

                  <Separator />
                  <CardContent className="px-5 text-xs leading-relaxed text-muted-foreground">
                    Our seasonal menu is presented at your table.
                  </CardContent>
                </Card>
              ) : visibleDishes.length > 0 ? (
                showRail ? (
                  <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-5 px-5 pb-1 no-scrollbar">
                    {visibleDishes.map(({ sectionTitle, item }) =>
                      renderDishCard(sectionTitle, item, "w-[164px] shrink-0 snap-start")
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {visibleDishes.map(({ sectionTitle, item }) =>
                      renderDishCard(sectionTitle, item, "w-full")
                    )}
                  </div>
                )
              ) : (
                <Card className="glass-panel rounded-[20px] border p-6 text-center items-center gap-3 shadow-none">
                  <p className="text-xs text-muted-foreground">No dishes match your search.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedCategory("ALL");
                    }}
                    className="rounded-full px-4"
                  >
                    Clear search
                  </Button>
                </Card>
              )}

              {/* Smoked-Glass VIP Club Banner */}
              <Card className="glass-dark rounded-[22px] border flex-row items-center gap-3.5 p-4 py-4 shadow-none">
                {firstSafeHeroImage ? (
                  <img
                    src={firstSafeHeroImage}
                    alt={venueDisplayName}
                    className="h-12 w-12 shrink-0 rounded-full object-cover border border-white/15"
                  />
                ) : (
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border font-venue-serif text-base font-semibold"
                    style={{
                      borderColor: "rgba(223,192,134,0.35)",
                      color: theme.heroTitle,
                      backgroundColor: "rgba(255,255,255,0.05)",
                    }}
                    aria-hidden="true"
                  >
                    {initials}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-0.5">
                  <p
                    className="text-[10px] font-semibold uppercase tracking-[0.18em]"
                    style={{ color: theme.ctaPillBg }}
                  >
                    {result ? "VIP Pass Active" : "VIP Club"}
                  </p>
                  <h3
                    className="text-[14px] font-semibold leading-snug truncate"
                    style={{ color: theme.cardDarkText }}
                  >
                    {card.perkTitle}
                  </h3>
                  {(result || card.perkDescription) && (
                    <p
                      className="text-[11px] leading-snug line-clamp-1"
                      style={{ color: theme.cardDarkMuted }}
                    >
                      {result ? `Code: ${result.voucherCode}` : card.perkDescription}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  size="sm"
                  onClick={handleOpenVip}
                  className="shrink-0 h-9 rounded-full px-4 text-xs font-semibold"
                  style={{
                    backgroundColor: theme.ctaPillBg,
                    color: theme.ctaPillText,
                  }}
                >
                  {result ? "My Pass" : "Join VIP"}
                </Button>
              </Card>
            </div>
          )}

          {/* EVENTS TAB */}
          {activeTab === "events" && (
            <div className="space-y-4">
              <h2
                className="text-[24px] font-bold tracking-[-0.03em]"
                style={{ color: theme.text }}
              >
                Events
              </h2>
              {events.length > 0 ? (
                <div className="space-y-3">
                  {events.map((event, idx) => (
                    <Card
                      key={`${event.title}-${idx}`}
                      className="glass-panel rounded-[20px] border py-5 gap-2 shadow-none"
                    >
                      <CardHeader className="px-5 gap-1">
                        {event.dateLabel && (
                          <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                            {event.dateLabel}
                          </p>
                        )}
                        <CardTitle
                          className="font-venue-serif text-[22px] font-semibold leading-tight"
                          style={{ color: theme.text }}
                        >
                          {event.title}
                        </CardTitle>
                      </CardHeader>
                      {event.description && (
                        <CardContent className="px-5">
                          <p className="text-[13px] leading-relaxed text-muted-foreground">
                            {event.description}
                          </p>
                        </CardContent>
                      )}
                    </Card>
                  ))}
                </div>
              ) : (
                <Card className="glass-panel rounded-[20px] border p-6 text-center items-center gap-1 shadow-none">
                  <p className="text-sm font-medium text-foreground">
                    No upcoming events scheduled
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Join our VIP Club to hear first about upcoming evenings.
                  </p>
                </Card>
              )}
            </div>
          )}

          {/* VENUE INFO TAB */}
          {activeTab === "info" && (
            <div className="space-y-4">
              <h2
                className="text-[24px] font-bold tracking-[-0.03em]"
                style={{ color: theme.text }}
              >
                Venue
              </h2>

              <Card className="glass-panel rounded-[22px] border py-5 gap-4 shadow-none">
                <CardHeader className="px-5 gap-1">
                  <CardTitle
                    className="font-venue-serif text-[26px] font-semibold leading-tight"
                    style={{ color: theme.text }}
                  >
                    {venueDisplayName}
                  </CardTitle>
                  {taglineDisplay && (
                    <CardDescription className="text-[13px]">{taglineDisplay}</CardDescription>
                  )}
                </CardHeader>

                {(card.microsite.openingHours || card.microsite.address) && (
                  <>
                    <Separator />
                    <CardContent className="px-5 space-y-2.5 text-[13px] text-foreground">
                      {card.microsite.openingHours && (
                        <div className="flex items-start gap-2.5">
                          <Clock
                            className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{formatEditorialTitle(card.microsite.openingHours)}</span>
                        </div>
                      )}
                      {card.microsite.address && (
                        <div className="flex items-start gap-2.5">
                          <MapPin
                            className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{formatEditorialTitle(card.microsite.address)}</span>
                        </div>
                      )}
                    </CardContent>
                  </>
                )}
              </Card>

              {cardReviewUrl && (
                <Card className="glass-dark rounded-[22px] border py-5 gap-4 shadow-none">
                  <CardHeader className="px-5 gap-1">
                    <p
                      className="text-[10px] font-semibold uppercase tracking-[0.18em]"
                      style={{ color: theme.ctaPillBg }}
                    >
                      Guest Reviews
                    </p>
                    <CardTitle
                      className="font-venue-serif text-[24px] font-semibold leading-tight"
                      style={{ color: theme.cardDarkText }}
                    >
                      Share your experience
                    </CardTitle>
                    <CardDescription
                      className="text-xs leading-relaxed"
                      style={{ color: theme.cardDarkMuted }}
                    >
                      Your honest Google review helps other guests discover {venueDisplayName}.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="px-5">
                    <Button
                      asChild
                      className="h-10 w-full rounded-full text-[13px] font-semibold"
                      style={{ backgroundColor: theme.ctaPillBg, color: theme.ctaPillText }}
                    >
                      <a href={cardReviewUrl} target="_blank" rel="noopener noreferrer">
                        Leave a Google Review
                      </a>
                    </Button>
                  </CardContent>
                </Card>
              )}

              {socialLinks.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    Connect
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {socialLinks.map((link) => (
                      <Button
                        key={link.label}
                        asChild
                        variant="outline"
                        size="sm"
                        className="glass-panel h-9 rounded-full px-5 text-xs font-semibold shadow-none"
                      >
                        <a
                          href={link.href}
                          {...(link.external
                            ? { target: "_blank", rel: "noopener noreferrer" }
                            : {})}
                        >
                          {link.label}
                        </a>
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {card.termsText && (
                <p className="text-xs leading-relaxed text-muted-foreground pt-1">
                  {card.termsText}
                </p>
              )}
            </div>
          )}
        </main>

        {/* Minimal Flat Frosted-Glass Bottom Dock */}
        <nav
          aria-label="Venue navigation"
          className="glass-dock fixed bottom-0 inset-x-0 z-40 border-t"
        >
          <div className="mx-auto w-full max-w-[440px] flex items-center justify-between gap-1 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setActiveTab("menu");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              aria-current={activeTab === "menu" ? "page" : undefined}
              className={`h-10 flex-1 rounded-full text-xs font-medium ${
                activeTab === "menu"
                  ? "bg-accent text-foreground font-semibold"
                  : "text-muted-foreground"
              }`}
            >
              <UtensilsCrossed className="h-4 w-4" strokeWidth={1.75} />
              <span>Menu</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setActiveTab("events")}
              aria-current={activeTab === "events" ? "page" : undefined}
              className={`h-10 flex-1 rounded-full text-xs font-medium ${
                activeTab === "events"
                  ? "bg-accent text-foreground font-semibold"
                  : "text-muted-foreground"
              }`}
            >
              <Calendar className="h-4 w-4" strokeWidth={1.75} />
              <span>Events</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setActiveTab("info")}
              aria-current={activeTab === "info" ? "page" : undefined}
              className={`h-10 flex-1 rounded-full text-xs font-medium ${
                activeTab === "info"
                  ? "bg-accent text-foreground font-semibold"
                  : "text-muted-foreground"
              }`}
            >
              <MapPin className="h-4 w-4" strokeWidth={1.75} />
              <span>Venue</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handleOpenVip}
              className="h-10 rounded-full px-4 text-xs font-semibold shrink-0"
              style={{
                backgroundColor: theme.accentBg,
                color: theme.accentText,
              }}
            >
              {result ? "Pass" : "VIP"}
            </Button>
          </div>
        </nav>
      </div>

      {/* Official shadcn/ui Slide-Up VIP Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="bottom"
          style={rootVars}
          className="glass-panel mx-auto w-full max-w-[440px] max-h-[90vh] overflow-y-auto rounded-t-[28px] border-t border-x p-6 gap-5"
        >
          <SheetHeader className="p-0 text-left gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              {venueDisplayName}
            </p>
            <SheetTitle
              className="font-venue-serif text-[28px] font-semibold leading-tight"
              style={{ color: theme.text }}
            >
              {card.perkTitle}
            </SheetTitle>
            {card.perkDescription && (
              <SheetDescription className="text-xs leading-relaxed">
                {card.perkDescription}
              </SheetDescription>
            )}
          </SheetHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="fullName" className="text-xs font-semibold text-muted-foreground">
                Full Name
              </Label>
              <Input
                id="fullName"
                type="text"
                required
                maxLength={120}
                autoComplete="name"
                autoCapitalize="words"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rudo Moyo"
                className="h-11 rounded-xl shadow-none"
                style={{ backgroundColor: theme.inputBg }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="phone" className="text-xs font-semibold text-muted-foreground">
                WhatsApp Number
              </Label>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                required
                maxLength={24}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={phonePlaceholder}
                className="h-11 rounded-xl tabular-nums shadow-none"
                style={{ backgroundColor: theme.inputBg }}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                Top 3 Favourite Dishes <span className="font-normal opacity-80">(optional)</span>
              </Label>
              <div className="space-y-2">
                {[
                  { id: "fav-dish-1", val: dish1, set: setDish1, ph: "Favourite dish 1" },
                  { id: "fav-dish-2", val: dish2, set: setDish2, ph: "Favourite dish 2" },
                  { id: "fav-dish-3", val: dish3, set: setDish3, ph: "Favourite dish 3" },
                ].map((field) => (
                  <Input
                    key={field.id}
                    id={field.id}
                    type="text"
                    maxLength={60}
                    value={field.val}
                    onChange={(e) => field.set(e.target.value)}
                    placeholder={field.ph}
                    aria-label={field.ph}
                    className="h-10 rounded-xl shadow-none"
                    style={{ backgroundColor: theme.inputBg }}
                  />
                ))}
              </div>
              {quickDishSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {quickDishSuggestions.map((dish) => (
                    <Button
                      key={dish}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => fillNextDishSlot(dish)}
                      className="rounded-full px-3 text-[11px] font-medium text-muted-foreground shadow-none"
                    >
                      + {dish}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                Quick Rating &amp; Review{" "}
                <span className="font-normal opacity-80">(optional)</span>
              </Label>
              <div className="flex items-center gap-2" role="group" aria-label="Experience rating">
                {[1, 2, 3, 4, 5].map((value) => {
                  const active = reviewRating === value;
                  return (
                    <Button
                      key={value}
                      type="button"
                      variant={active ? "default" : "outline"}
                      size="sm"
                      aria-pressed={active}
                      onClick={() => setReviewRating(active ? null : value)}
                      className="flex-1 h-10 rounded-full font-semibold tabular-nums shadow-none"
                    >
                      {value}
                    </Button>
                  );
                })}
              </div>
              <Textarea
                rows={2}
                maxLength={600}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Share a quick thought about your visit..."
                aria-label="Review note"
                className="rounded-xl shadow-none resize-none"
                style={{ backgroundColor: theme.inputBg }}
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="birthdayMonth"
                className="text-xs font-semibold text-muted-foreground"
              >
                Birthday Month <span className="font-normal opacity-80">(optional)</span>
              </Label>
              <Select
                value={birthdayMonth || "none"}
                onValueChange={(value) => setBirthdayMonth(value === "none" ? "" : value)}
              >
                <SelectTrigger
                  id="birthdayMonth"
                  className="w-full h-11 rounded-xl shadow-none"
                  style={{ backgroundColor: theme.inputBg }}
                >
                  <SelectValue placeholder="Prefer not to say" />
                </SelectTrigger>
                <SelectContent className="z-[60] glass-panel" style={rootVars}>
                  <SelectItem value="none">Prefer not to say</SelectItem>
                  {MONTHS.map((name, idx) => (
                    <SelectItem key={name} value={String(idx + 1)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              <Checkbox
                id="vipConsent"
                checked={consentAccepted}
                onCheckedChange={(checked) => setConsentAccepted(checked === true)}
                className="mt-0.5"
              />
              <Label
                htmlFor="vipConsent"
                className="text-xs font-normal leading-relaxed text-muted-foreground cursor-pointer"
              >
                I agree to receive personalised WhatsApp messages, offers, and updates from{" "}
                {venueDisplayName}. I can reply STOP at any time to unsubscribe.
              </Label>
            </div>

            {submitError && (
              <p
                role="alert"
                className="text-xs text-red-600 border border-red-500/30 rounded-xl p-3 bg-red-500/10"
              >
                {submitError}
              </p>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-full text-sm font-semibold"
            >
              {submitting ? "Generating VIP Pass..." : "Get My VIP Pass"}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
