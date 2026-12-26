"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  Clock,
  Download,
  Globe,
  MapPin,
  Music2,
  Phone,
  Search,
  Share2,
  Tag,
  UtensilsCrossed,
} from "lucide-react";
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
import { downloadMemberPassPng } from "./passCardExport";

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

type AppTab = "menu" | "events" | "discounts" | "info";

const TOTAL_FORM_STEPS = 5;

const STEP_META = [
  { title: "Your Details", subtitle: "Where should we send your member pass?" },
  { title: "Favourite Dishes", subtitle: "Optional — pick up to 3 dishes you love." },
  { title: "Quick Rating", subtitle: "Optional — tell us how your visit is going." },
  { title: "Birthday Month", subtitle: "Optional — for a birthday treat on us." },
  { title: "Confirm & Join", subtitle: "Unlock your perk and member updates." },
] as const;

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

function extractSocialHandle(
  platform: "instagram" | "facebook" | "tiktok" | "website" | "phone",
  rawValue: string | null | undefined
): string {
  if (!rawValue) return "";
  if (platform === "phone") return rawValue.trim();
  try {
    const parsed = new URL(rawValue);
    const segment = parsed.pathname.split("/").filter(Boolean)[0] || "";
    if (platform === "instagram") {
      return segment ? `@${segment.replace(/^@/, "")}` : parsed.hostname.replace(/^www\./, "");
    }
    if (platform === "tiktok") {
      return segment ? `@${segment.replace(/^@/, "")}` : parsed.hostname.replace(/^www\./, "");
    }
    if (platform === "facebook") {
      return segment && segment !== "profile.php" ? `@${segment}` : parsed.hostname.replace(/^www\./, "");
    }
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return rawValue.trim();
  }
}

function renderSocialIcon(platform: "instagram" | "facebook" | "tiktok" | "website" | "phone") {
  if (platform === "instagram") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-4 w-4"
        aria-hidden="true"
      >
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    );
  }
  if (platform === "facebook") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    );
  }
  if (platform === "tiktok") return <Music2 className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />;
  if (platform === "phone") return <Phone className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />;
  return <Globe className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function VipTapCard({
  card,
  initialFavoriteDish,
}: {
  card: PublicQrPayload;
  initialFavoriteDish?: string;
}) {
  const storageKey = `member_pass:${card.code}`;
  const legacyStorageKey = `vip_pass:${card.code}`;
  const theme = getVenueTheme(card.microsite.themePreset);
  const venueDisplayName = formatEditorialTitle(card.workspaceName);
  const venueLogoUrl = safeImageSrc(card.microsite.logoUrl);
  const taglineDisplay = card.microsite.tagline
    ? formatEditorialTitle(card.microsite.tagline)
    : null;
  const cardLabelDisplay =
    card.label.trim().toLowerCase() === "main card"
      ? "Signature Venue"
      : formatEditorialTitle(card.label);

  const [activeTab, setActiveTab] = useState<AppTab>("menu");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllMenu, setShowAllMenu] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [formStep, setFormStep] = useState(0);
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
  const [savingPng, setSavingPng] = useState(false);
  const [savedPng, setSavedPng] = useState(false);
  const [pngError, setPngError] = useState<string | null>(null);

  const touchStartX = useRef<number | null>(null);
  const autoOpenedRef = useRef(false);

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

    for (const rawUrl of card.microsite.heroImages) {
      const safe = safeImageSrc(rawUrl);
      if (safe && !seenImgs.has(safe)) {
        seenImgs.add(safe);
        list.push({
          imageUrl: safe,
          eyebrow: cardLabelDisplay,
          title: venueDisplayName,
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
        title: formatEditorialTitle(entry.item.name),
        subtitle: entry.item.description || entry.item.price,
        href: `/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(entry.item.slug)}`,
      });
    }

    if (list.length === 0) {
      list.push({
        imageUrl: null,
        eyebrow: cardLabelDisplay,
        title: venueDisplayName,
        subtitle: taglineDisplay || card.perkTitle,
      });
    }

    return list;
  }, [
    card.code,
    card.microsite.heroImages,
    card.perkTitle,
    cardLabelDisplay,
    flatDishes,
    taglineDisplay,
    venueDisplayName,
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

  // Hydrate saved member pass from sessionStorage, and auto-popup enrollment sheet on load if none exists.
  useEffect(() => {
    let hasSavedPass = false;
    try {
      const saved =
        window.sessionStorage.getItem(storageKey) ??
        window.sessionStorage.getItem(legacyStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<OptInResult>;
        if (parsed && typeof parsed.voucherCode === "string" && typeof parsed.firstName === "string") {
          hasSavedPass = true;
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
      }
    } catch {
      // sessionStorage may be unavailable in private browsing modes.
    }

    if (!hasSavedPass && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      setSheetOpen(true);
    }
  }, [
    storageKey,
    legacyStorageKey,
    card.workspaceName,
    card.perkTitle,
    card.termsText,
    card.googleReviewUrl,
  ]);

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

  const handleNextStep = () => {
    setSubmitError(null);
    if (formStep === 0) {
      if (!fullName.trim()) {
        setSubmitError("Please enter your full name to continue.");
        return;
      }
      if (!phone.trim()) {
        setSubmitError("Please enter your WhatsApp number to continue.");
        return;
      }
    }
    setFormStep((prev) => Math.min(TOTAL_FORM_STEPS - 1, prev + 1));
  };

  const handleSkipStep = () => {
    setSubmitError(null);
    setFormStep((prev) => Math.min(TOTAL_FORM_STEPS - 1, prev + 1));
  };

  const handlePrevStep = () => {
    setSubmitError(null);
    setFormStep((prev) => Math.max(0, prev - 1));
  };

  const handleStepInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && formStep < TOTAL_FORM_STEPS - 1) {
      e.preventDefault();
      handleNextStep();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (formStep < TOTAL_FORM_STEPS - 1) {
      handleNextStep();
      return;
    }

    if (!fullName.trim() || !phone.trim()) {
      setFormStep(0);
      setSubmitError("Please enter your full name and WhatsApp number.");
      return;
    }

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
      setFormStep(0);

      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(sanitized));
        window.sessionStorage.removeItem(legacyStorageKey);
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

  const handleSavePassPng = async () => {
    if (!result || savingPng) return;
    setSavingPng(true);
    setPngError(null);
    try {
      await downloadMemberPassPng({
        workspaceName: formatEditorialTitle(result.workspaceName),
        tagline: taglineDisplay,
        logoUrl: venueLogoUrl,
        initials,
        firstName: result.firstName,
        perkTitle: result.perkTitle,
        voucherCode: result.voucherCode,
        cardBg: theme.cardDarkBg,
        cardText: theme.cardDarkText,
        cardMuted: theme.cardDarkMuted,
      });
      setSavedPng(true);
      window.setTimeout(() => setSavedPng(false), 2200);
    } catch {
      setPngError("Could not save PNG on this device. You can take a screenshot or copy your code.");
    } finally {
      setSavingPng(false);
    }
  };

  const handleReset = () => {
    try {
      window.sessionStorage.removeItem(storageKey);
      window.sessionStorage.removeItem(legacyStorageKey);
    } catch {
      // Ignore storage errors.
    }
    setResult(null);
    setShowPass(false);
    setFormStep(0);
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
  const avatarSrc = venueLogoUrl || firstSafeHeroImage;
  const phonePlaceholder =
    card.countryCode.toUpperCase() === "ZW" ? "e.g. 077 123 4567" : "e.g. +263 77 123 4567";
  const cardReviewUrl = safeHttpsHref(card.googleReviewUrl);

  const socialLinks = [
    {
      platform: "instagram" as const,
      label: "Instagram",
      handle: extractSocialHandle("instagram", socials.instagram),
      href: safeHttpsHref(socials.instagram),
      external: true,
    },
    {
      platform: "facebook" as const,
      label: "Facebook",
      handle: extractSocialHandle("facebook", socials.facebook),
      href: safeHttpsHref(socials.facebook),
      external: true,
    },
    {
      platform: "tiktok" as const,
      label: "TikTok",
      handle: extractSocialHandle("tiktok", socials.tiktok),
      href: safeHttpsHref(socials.tiktok),
      external: true,
    },
    {
      platform: "website" as const,
      label: "Website",
      handle: extractSocialHandle("website", socials.website),
      href: safeHttpsHref(socials.website),
      external: true,
    },
    {
      platform: "phone" as const,
      label: "Phone",
      handle: extractSocialHandle("phone", socials.phone),
      href: safeTelHref(socials.phone),
      external: false,
    },
  ].filter(
    (
      link
    ): link is {
      platform: "instagram" | "facebook" | "tiktok" | "website" | "phone";
      label: string;
      handle: string;
      href: string;
      external: boolean;
    } => Boolean(link.href)
  );

  // Scope shadcn/ui CSS variables to the venue theme so html.dark from the dashboard never leaks in.
  const rootVars = {
    background: theme.pageBackdrop,
    color: theme.text,
    ["--background" as string]: theme.surface,
    ["--foreground" as string]: theme.text,
    ["--card" as string]: theme.surface,
    ["--card-foreground" as string]: theme.text,
    ["--popover" as string]: theme.surface,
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

  const surfaceCardStyle: React.CSSProperties = {
    backgroundColor: theme.surface,
    borderColor: theme.border,
  };

  const subtleTileStyle: React.CSSProperties = {
    backgroundColor: theme.surfaceMuted,
    borderColor: theme.border,
  };

  const obsidianCardStyle: React.CSSProperties = {
    backgroundColor: theme.cardDarkBg,
    borderColor: theme.cardDarkBorder,
    color: theme.cardDarkText,
  };

  const handleOpenMember = () => {
    setSubmitError(null);
    if (result) {
      setShowPass(true);
    } else {
      setSheetOpen(true);
    }
  };

  const renderMemberCard = () => (
    <div
      className="relative overflow-hidden rounded-[22px] border p-5 space-y-4 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.38)]"
      style={{
        background:
          `radial-gradient(90% 90% at 92% 0%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.02) 48%, transparent 72%), ` +
          `radial-gradient(70% 80% at 8% 100%, rgba(234,88,12,0.13) 0%, transparent 65%), ` +
          `linear-gradient(145deg, ${theme.cardDarkBg} 0%, #1C1C21 58%, #101013 100%)`,
        borderColor: "rgba(255,255,255,0.12)",
        color: theme.cardDarkText,
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={venueDisplayName}
              className="h-9 w-9 shrink-0 rounded-xl object-cover border border-white/15 bg-white/10"
            />
          ) : (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-[11px] font-bold"
              style={{ color: theme.cardDarkText }}
              aria-hidden="true"
            >
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <p
              className="text-[10.5px] font-semibold uppercase tracking-[0.14em] truncate"
              style={{ color: theme.cardDarkMuted }}
            >
              {result ? "Member Pass Active" : "Member Club"}
            </p>
            <p className="text-[15px] font-bold tracking-[-0.015em] leading-snug text-white truncate">
              {card.perkTitle}
            </p>
          </div>
        </div>
        {result && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-emerald-300 shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            ACTIVE
          </span>
        )}
      </div>

      {(result || card.perkDescription) && (
        <p
          className={`text-xs leading-relaxed ${
            result ? "font-mono tabular-nums text-white/85" : "text-white/70 line-clamp-2"
          }`}
        >
          {result ? `Code: ${result.voucherCode}` : card.perkDescription}
        </p>
      )}

      <Button
        type="button"
        onClick={handleOpenMember}
        className="h-10 w-full rounded-full text-xs font-semibold shadow-none hover:opacity-90 transition-opacity"
        style={{
          backgroundColor: theme.ctaPillBg,
          color: theme.ctaPillText,
        }}
      >
        {result ? "View Member Pass" : "Become a Member"}
      </Button>
    </div>
  );

  if (result && showPass) {
    const passReviewUrl = safeHttpsHref(result.googleReviewUrl);
    const passVenueName = formatEditorialTitle(result.workspaceName);

    return (
      <main
        className="min-h-screen flex items-center justify-center px-4 py-8 font-sans antialiased"
        style={rootVars}
      >
        <div className="w-full max-w-[420px] space-y-4">
          {/* Header summary */}
          <div className="text-center space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {result.alreadyIssued ? "Active Member Pass" : "You’re In"}
            </p>
            <h1 className="text-[24px] font-bold tracking-[-0.03em] leading-tight text-foreground">
              Welcome, {result.firstName}
            </h1>
          </div>

          {/* Visual Branded Membership Passcard */}
          <div
            className="relative overflow-hidden rounded-[24px] border shadow-[0_24px_60px_-22px_rgba(0,0,0,0.42)]"
            style={{
              background:
                `radial-gradient(90% 80% at 88% 8%, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.03) 45%, transparent 72%), ` +
                `radial-gradient(75% 75% at 10% 96%, rgba(234,88,12,0.14) 0%, transparent 65%), ` +
                `linear-gradient(145deg, ${theme.cardDarkBg} 0%, #1C1C21 55%, #0F0F12 100%)`,
              borderColor: "rgba(255,255,255,0.14)",
              color: theme.cardDarkText,
            }}
          >
            {/* Upper Brand + Perk Section */}
            <div className="p-6 pb-5 space-y-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {venueLogoUrl ? (
                    <img
                      src={venueLogoUrl}
                      alt={`${passVenueName} logo`}
                      className="h-12 w-12 shrink-0 rounded-2xl border border-white/15 bg-white/10 object-cover"
                    />
                  ) : (
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-sm font-bold tracking-tight"
                      style={{ color: theme.cardDarkText }}
                      aria-hidden="true"
                    >
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p
                      className="text-[16px] font-bold tracking-[-0.02em] leading-tight truncate"
                      style={{ color: theme.cardDarkText }}
                    >
                      {passVenueName}
                    </p>
                    <p
                      className="text-[11.5px] leading-tight truncate pt-0.5"
                      style={{ color: theme.cardDarkMuted }}
                    >
                      {taglineDisplay || "Digital Member Pass"}
                    </p>
                  </div>
                </div>

                <span className="shrink-0 rounded-full border border-white/18 bg-white/10 px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-white/90">
                  Member Pass
                </span>
              </div>

              <div className="space-y-1.5">
                <p
                  className="text-[10px] font-semibold uppercase tracking-[0.16em]"
                  style={{ color: theme.cardDarkMuted }}
                >
                  Unlocked Perk
                </p>
                <p
                  className="text-[22px] font-bold tracking-[-0.025em] leading-[1.15]"
                  style={{ color: "#FFFFFF" }}
                >
                  {result.perkTitle}
                </p>
                <p className="text-xs text-white/70">Issued to {result.firstName}</p>
              </div>
            </div>

            {/* Perforated Stub Divider with Side Notches */}
            <div className="relative flex items-center">
              <span
                className="absolute -left-2.5 h-5 w-5 rounded-full"
                style={{ background: theme.pageBackdrop }}
                aria-hidden="true"
              />
              <div className="w-full border-t border-dashed border-white/20 mx-5" />
              <span
                className="absolute -right-2.5 h-5 w-5 rounded-full"
                style={{ background: theme.pageBackdrop }}
                aria-hidden="true"
              />
            </div>

            {/* Lower Voucher Stub */}
            <div className="px-6 py-5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p
                  className="text-[10px] font-semibold uppercase tracking-[0.16em]"
                  style={{ color: theme.cardDarkMuted }}
                >
                  Voucher Code
                </p>
                <p className="text-[24px] font-mono font-bold tracking-[0.14em] tabular-nums select-all text-white leading-none">
                  {result.voucherCode}
                </p>
              </div>

              <div className="shrink-0 flex flex-col items-end gap-1">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  ACTIVE
                </span>
                <span className="text-[10px] text-white/55">Show to redeem</span>
              </div>
            </div>
          </div>

          {/* Primary Actions: Save PNG + Copy Code */}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              onClick={handleSavePassPng}
              disabled={savingPng}
              className="h-11 rounded-full text-xs font-semibold shadow-none"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{savingPng ? "Saving..." : savedPng ? "Saved PNG" : "Save Pass"}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyCode}
              className="h-11 rounded-full text-xs font-semibold bg-card shadow-none"
            >
              {copiedCode ? "Code Copied" : "Copy Code"}
            </Button>
          </div>

          {pngError && (
            <p
              role="alert"
              className="text-xs text-center text-red-600 border border-red-500/30 rounded-xl p-2.5 bg-red-500/10"
            >
              {pngError}
            </p>
          )}

          {/* Supporting info card */}
          <Card
            className="rounded-[20px] border p-4 py-4 gap-3 shadow-none"
            style={surfaceCardStyle}
          >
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
                {(result.welcomeQueued || result.termsText) && <Separator />}
                <div className="space-y-2 text-center">
                  <p className="text-xs text-muted-foreground">
                    Enjoyed your visit? Leave an honest Google review.
                  </p>
                  <Button
                    asChild
                    variant="outline"
                    className="h-9 w-full rounded-full text-xs font-semibold shadow-none"
                  >
                    <a href={passReviewUrl} target="_blank" rel="noopener noreferrer">
                      Leave a Google Review
                    </a>
                  </Button>
                </div>
              </>
            )}

            <div className="flex flex-col items-center gap-1 pt-1">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowPass(false)}
                className="h-10 w-full rounded-full text-xs font-semibold shadow-none"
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
          </Card>
        </div>
      </main>
    );
  }

  const currentSlide = slides[slideIdx % slides.length];
  const isSearching = searchQuery.trim().length > 0;
  const showRail = !isSearching && !showAllMenu;
  const activeStepMeta = STEP_META[formStep] ?? STEP_META[0];

  const renderDishCard = (sectionTitle: string, item: VenueMenuItem, className: string) => {
    const img = safeImageSrc(item.imageUrl);
    return (
      <Link
        key={item.slug}
        href={`/c/${encodeURIComponent(card.code)}/menu/${encodeURIComponent(item.slug)}`}
        className={`group block ${className}`}
      >
        <Card
          className="h-full overflow-hidden rounded-[20px] border py-0 gap-0 shadow-[0_4px_18px_-10px_rgba(0,0,0,0.12)] transition-all hover:border-foreground/25 hover:shadow-[0_12px_26px_-12px_rgba(0,0,0,0.18)] active:scale-[0.985]"
          style={surfaceCardStyle}
        >
          <div
            className="relative aspect-[4/3] w-full overflow-hidden shrink-0"
            style={{ backgroundColor: theme.surfaceMuted }}
          >
            {img ? (
              <>
                <img
                  src={img}
                  alt={item.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
                  style={{
                    background: "linear-gradient(180deg, transparent 0%, rgba(14,14,16,0.22) 100%)",
                  }}
                />
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center p-3 text-center">
                <span className="text-xs font-medium text-muted-foreground">
                  {formatEditorialTitle(sectionTitle)}
                </span>
              </div>
            )}
            {item.tag && (
              <Badge
                variant="secondary"
                className="absolute top-2.5 left-2.5 rounded-full border border-black/5 bg-white/90 px-2.5 py-0.5 text-[10px] font-medium text-[#141416] backdrop-blur-md"
              >
                {item.tag}
              </Badge>
            )}
          </div>

          <CardContent className="p-3.5 flex flex-col gap-1 flex-1">
            <h3 className="text-[14px] font-semibold tracking-[-0.015em] leading-snug line-clamp-1 text-foreground">
              {formatEditorialTitle(item.name)}
            </h3>
            {item.description && (
              <p className="text-[11.5px] leading-snug line-clamp-1 flex-1 text-muted-foreground">
                {item.description}
              </p>
            )}
            {item.price && (
              <p className="text-[14px] font-bold tabular-nums pt-0.5 text-foreground">
                {item.price}
              </p>
            )}
          </CardContent>
        </Card>
      </Link>
    );
  };

  return (
    <div className="min-h-screen font-sans antialiased" style={rootVars}>
      <div className="mx-auto min-h-screen w-full max-w-[460px] flex flex-col px-4 pt-4 pb-24 gap-4">
        {/* Top Venue Header Bar: Logo + Restaurant Name + Social Icon */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {venueLogoUrl ? (
              <img
                src={venueLogoUrl}
                alt={`${venueDisplayName} logo`}
                className="h-10 w-10 shrink-0 rounded-xl object-cover border bg-card"
                style={{ borderColor: theme.border }}
              />
            ) : (
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold tracking-tight"
                style={{
                  backgroundColor: theme.cardDarkBg,
                  color: theme.cardDarkText,
                }}
                aria-hidden="true"
              >
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[17px] font-bold tracking-[-0.025em] leading-tight truncate text-foreground">
                {venueDisplayName}
              </p>
              <p className="text-xs leading-tight truncate text-muted-foreground">
                {taglineDisplay || cardLabelDisplay}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setActiveTab("info")}
            aria-label="Social links and venue info"
            aria-current={activeTab === "info" ? "page" : undefined}
            className={`h-9 w-9 rounded-full shrink-0 shadow-none ${
              activeTab === "info"
                ? "bg-primary text-primary-foreground border-transparent"
                : "bg-card text-foreground"
            }`}
          >
            <Share2 className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </header>

        {/* Hero Feature Card */}
        <section
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          aria-label="Featured showcase"
          className={
            currentSlide.imageUrl
              ? "relative h-[260px] sm:h-[280px] w-full overflow-hidden rounded-[24px] border shrink-0 select-none shadow-[0_14px_34px_-20px_rgba(0,0,0,0.28)]"
              : "relative w-full overflow-hidden rounded-[24px] border shrink-0 select-none p-6 space-y-2.5 shadow-[0_14px_34px_-20px_rgba(0,0,0,0.28)]"
          }
          style={
            currentSlide.imageUrl
              ? { borderColor: theme.border, backgroundImage: theme.heroGradient }
              : {
                  ...obsidianCardStyle,
                  background:
                    `radial-gradient(85% 90% at 92% 0%, rgba(255,255,255,0.10) 0%, transparent 65%), ` +
                    `radial-gradient(75% 85% at 8% 100%, rgba(234,88,12,0.16) 0%, transparent 65%), ` +
                    `linear-gradient(145deg, ${theme.cardDarkBg} 0%, #1C1C21 60%, #101013 100%)`,
                }
          }
        >
          {currentSlide.imageUrl ? (
            <>
              <img
                src={currentSlide.imageUrl}
                alt={currentSlide.title}
                className="h-full w-full object-cover transition-all duration-700"
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(14,14,16,0.22) 0%, rgba(14,14,16,0.28) 42%, rgba(14,14,16,0.82) 100%)",
                }}
              />
              <div className="absolute top-3.5 left-3.5">
                <Badge
                  variant="secondary"
                  className="rounded-full border border-white/15 bg-black/50 px-3 py-1 text-[10.5px] font-medium text-white backdrop-blur-md"
                >
                  {currentSlide.eyebrow}
                </Badge>
              </div>
              <div className="absolute bottom-5 left-4 right-4 space-y-1">
                {currentSlide.href ? (
                  <Link href={currentSlide.href} className="block group">
                    <h1
                      className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-[1.08] transition-opacity group-hover:opacity-90"
                      style={{ color: "#FFFFFF" }}
                    >
                      {currentSlide.title}
                    </h1>
                  </Link>
                ) : (
                  <h1
                    className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] leading-[1.08]"
                    style={{ color: "#FFFFFF" }}
                  >
                    {currentSlide.title}
                  </h1>
                )}
                {currentSlide.subtitle && (
                  <p className="text-xs leading-relaxed text-white/75 line-clamp-1">
                    {currentSlide.subtitle}
                  </p>
                )}
              </div>
              {slides.length > 1 && (
                <div className="absolute bottom-2.5 right-4 flex items-center gap-1.5">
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
                          width: active ? "16px" : "6px",
                          backgroundColor: active ? "#FFFFFF" : "rgba(255,255,255,0.40)",
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.14em]"
                style={{ color: theme.cardDarkMuted }}
              >
                {currentSlide.eyebrow}
              </p>
              <h1
                className="text-[26px] font-bold tracking-[-0.03em] leading-[1.1]"
                style={{ color: theme.heroTitle }}
              >
                {currentSlide.title}
              </h1>
              {currentSlide.subtitle && (
                <p
                  className="text-xs leading-relaxed line-clamp-2"
                  style={{ color: theme.cardDarkMuted }}
                >
                  {currentSlide.subtitle}
                </p>
              )}
            </>
          )}
        </section>

        {/* Compact Venue Details Strip (hours & address when configured) */}
        {(card.microsite.openingHours || card.microsite.address) && activeTab === "menu" && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
            {card.microsite.openingHours && (
              <div
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium text-muted-foreground shrink-0"
                style={surfaceCardStyle}
              >
                <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate max-w-[200px]">
                  {formatEditorialTitle(card.microsite.openingHours)}
                </span>
              </div>
            )}
            {card.microsite.address && (
              <div
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium text-muted-foreground shrink-0"
                style={surfaceCardStyle}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate max-w-[220px]">
                  {formatEditorialTitle(card.microsite.address)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Member Club Card on Menu view */}
        {activeTab === "menu" && renderMemberCard()}

        {/* Main Content */}
        <main className="flex-1 space-y-4 pt-1">
          {/* MENU TAB */}
          {activeTab === "menu" && (
            <div className="space-y-4">
              {flatDishes.length > 0 && (
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes, drinks..."
                    aria-label="Search menu dishes"
                    className="h-10 rounded-full pl-9 pr-4 text-[13px] shadow-none"
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.border,
                    }}
                  />
                </div>
              )}

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[20px] font-bold tracking-[-0.025em] text-foreground">
                      Menu
                    </h2>
                    {flatDishes.length > 0 && (
                      <Badge
                        variant="secondary"
                        className="rounded-full px-2.5 tabular-nums text-[11px]"
                      >
                        {visibleDishes.length}
                      </Badge>
                    )}
                  </div>

                  {flatDishes.length > 4 && !isSearching && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllMenu((prev) => !prev)}
                      className="h-8 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
                    >
                      {showAllMenu ? "Show rail" : `View all (${flatDishes.length})`}
                    </Button>
                  )}
                </div>

                {menuSections.length > 0 && (
                  <Tabs value={selectedCategory} onValueChange={setSelectedCategory}>
                    <TabsList className="w-full justify-start bg-transparent p-0 h-auto gap-1.5 flex-nowrap overflow-x-auto no-scrollbar">
                      <TabsTrigger
                        value="ALL"
                        className="flex-none rounded-full px-3.5 py-1.5 text-xs font-medium border border-border bg-card text-muted-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:border-transparent shadow-none"
                      >
                        All
                      </TabsTrigger>
                      {menuSections.map((section) => (
                        <TabsTrigger
                          key={section.title}
                          value={section.title}
                          className="flex-none rounded-full px-3.5 py-1.5 text-xs font-medium border border-border bg-card text-muted-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:border-transparent shadow-none"
                        >
                          {formatEditorialTitle(section.title)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}
              </div>

              {menuSections.length === 0 ? (
                <Card
                  className="rounded-[22px] border p-5 py-5 gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                  style={surfaceCardStyle}
                >
                  <CardHeader className="p-0 gap-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      House Details
                    </p>
                    <CardTitle className="text-[20px] font-bold tracking-[-0.025em] leading-tight text-foreground">
                      {venueDisplayName}
                    </CardTitle>
                    {taglineDisplay && (
                      <CardDescription className="text-[13px]">{taglineDisplay}</CardDescription>
                    )}
                  </CardHeader>

                  {(card.microsite.openingHours || card.microsite.address) && (
                    <div className="space-y-2.5">
                      {card.microsite.openingHours && (
                        <div
                          className="rounded-xl border p-3.5 flex items-start gap-2.5 text-[13px] text-foreground"
                          style={subtleTileStyle}
                        >
                          <Clock
                            className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{formatEditorialTitle(card.microsite.openingHours)}</span>
                        </div>
                      )}
                      {card.microsite.address && (
                        <div
                          className="rounded-xl border p-3.5 flex items-start gap-2.5 text-[13px] text-foreground"
                          style={subtleTileStyle}
                        >
                          <MapPin
                            className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{formatEditorialTitle(card.microsite.address)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <Separator />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Our seasonal menu is presented at your table.
                  </p>
                </Card>
              ) : visibleDishes.length > 0 ? (
                showRail ? (
                  <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 pb-1 no-scrollbar">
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
                <Card
                  className="rounded-[20px] border p-6 text-center items-center gap-3 shadow-none"
                  style={surfaceCardStyle}
                >
                  <p className="text-xs text-muted-foreground">No dishes match your search.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedCategory("ALL");
                    }}
                    className="rounded-full px-4 shadow-none"
                  >
                    Clear search
                  </Button>
                </Card>
              )}
            </div>
          )}

          {/* EVENTS TAB */}
          {activeTab === "events" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[20px] font-bold tracking-[-0.025em] text-foreground">
                  Events
                </h2>
                <Badge variant="secondary" className="rounded-full px-2.5 tabular-nums text-[11px]">
                  {events.length}
                </Badge>
              </div>
              {events.length > 0 ? (
                <div className="space-y-3">
                  {events.map((event, idx) => (
                    <Card
                      key={`${event.title}-${idx}`}
                      className="rounded-[20px] border p-5 py-5 gap-2 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                      style={surfaceCardStyle}
                    >
                      <CardHeader className="p-0 gap-2 items-start">
                        {event.dateLabel && (
                          <Badge
                            variant="secondary"
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                          >
                            {event.dateLabel}
                          </Badge>
                        )}
                        <CardTitle className="text-[17px] font-bold tracking-[-0.02em] leading-snug text-foreground">
                          {event.title}
                        </CardTitle>
                      </CardHeader>
                      {event.description && (
                        <CardContent className="p-0">
                          <p className="text-[13px] leading-relaxed text-muted-foreground">
                            {event.description}
                          </p>
                        </CardContent>
                      )}
                    </Card>
                  ))}
                </div>
              ) : (
                <Card
                  className="rounded-[20px] border p-6 text-center items-center gap-1 shadow-none"
                  style={surfaceCardStyle}
                >
                  <p className="text-sm font-medium text-foreground">
                    No upcoming events scheduled
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Become a member to hear first about upcoming evenings.
                  </p>
                </Card>
              )}
            </div>
          )}

          {/* DISCOUNTS TAB */}
          {activeTab === "discounts" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[20px] font-bold tracking-[-0.025em] text-foreground">
                  Discounts
                </h2>
                <Badge variant="secondary" className="rounded-full px-2.5 tabular-nums text-[11px]">
                  1
                </Badge>
              </div>

              {renderMemberCard()}

              {card.termsText && (
                <p className="text-xs leading-relaxed text-muted-foreground px-1">
                  {card.termsText}
                </p>
              )}
            </div>
          )}

          {/* SOCIALS & VENUE INFO TAB */}
          {activeTab === "info" && (
            <div className="space-y-4">
              <h2 className="text-[20px] font-bold tracking-[-0.025em] text-foreground">
                Socials &amp; Venue
              </h2>

              <Card
                className="rounded-[22px] border p-5 py-5 gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                style={surfaceCardStyle}
              >
                <CardHeader className="p-0 gap-1">
                  <CardTitle className="text-[20px] font-bold tracking-[-0.025em] leading-tight text-foreground">
                    {venueDisplayName}
                  </CardTitle>
                  {taglineDisplay && (
                    <CardDescription className="text-[13px]">{taglineDisplay}</CardDescription>
                  )}
                </CardHeader>

                {(card.microsite.openingHours || card.microsite.address) && (
                  <div className="space-y-2.5">
                    {card.microsite.openingHours && (
                      <div
                        className="rounded-xl border p-3.5 flex items-start gap-2.5 text-[13px] text-foreground"
                        style={subtleTileStyle}
                      >
                        <Clock
                          className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                        />
                        <span>{formatEditorialTitle(card.microsite.openingHours)}</span>
                      </div>
                    )}
                    {card.microsite.address && (
                      <div
                        className="rounded-xl border p-3.5 flex items-start gap-2.5 text-[13px] text-foreground"
                        style={subtleTileStyle}
                      >
                        <MapPin
                          className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                        />
                        <span>{formatEditorialTitle(card.microsite.address)}</span>
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {socialLinks.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground px-1">
                    Connect
                  </p>
                  <div className="flex flex-col gap-2.5">
                    {socialLinks.map((link) => (
                      <a
                        key={link.platform}
                        href={link.href}
                        {...(link.external
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : {})}
                        className="group w-full flex items-center justify-between gap-3.5 rounded-[18px] border px-4 py-3.5 shadow-[0_4px_18px_-12px_rgba(0,0,0,0.10)] transition-all hover:border-foreground/25 active:scale-[0.99]"
                        style={surfaceCardStyle}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-foreground transition-colors group-hover:bg-foreground group-hover:text-background"
                            style={subtleTileStyle}
                          >
                            {renderSocialIcon(link.platform)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold tracking-[-0.015em] leading-tight text-foreground">
                              {link.label}
                            </p>
                            {link.handle && (
                              <p className="text-xs leading-tight text-muted-foreground truncate pt-0.5">
                                {link.handle}
                              </p>
                            )}
                          </div>
                        </div>
                        <ArrowUpRight
                          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {cardReviewUrl && (
                <Card
                  className="rounded-[22px] border p-5 py-5 gap-3.5 shadow-none"
                  style={obsidianCardStyle}
                >
                  <CardHeader className="p-0 gap-1">
                    <p
                      className="text-[10.5px] font-semibold uppercase tracking-[0.14em]"
                      style={{ color: theme.cardDarkMuted }}
                    >
                      Guest Reviews
                    </p>
                    <CardTitle
                      className="text-[19px] font-bold tracking-[-0.025em] leading-tight"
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
                  <CardContent className="p-0">
                    <Button
                      asChild
                      className="h-10 w-full rounded-full text-xs font-semibold shadow-none"
                      style={{ backgroundColor: theme.ctaPillBg, color: theme.ctaPillText }}
                    >
                      <a href={cardReviewUrl} target="_blank" rel="noopener noreferrer">
                        Leave a Google Review
                      </a>
                    </Button>
                  </CardContent>
                </Card>
              )}

              {card.termsText && (
                <p className="text-xs leading-relaxed text-muted-foreground pt-1">
                  {card.termsText}
                </p>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Bottom Frosted-White Navigation Dock: Menu | Events | Discounts | Social Icon */}
      <nav
        aria-label="Venue navigation"
        className="glass-dock fixed bottom-0 inset-x-0 z-40 border-t shadow-[0_-4px_24px_-12px_rgba(0,0,0,0.10)]"
      >
        <div className="mx-auto w-full max-w-[460px] flex items-center gap-1.5 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setActiveTab("menu");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            aria-current={activeTab === "menu" ? "page" : undefined}
            className={`h-10 flex-1 rounded-full text-xs ${
              activeTab === "menu"
                ? "bg-muted text-foreground font-semibold"
                : "text-muted-foreground font-medium"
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
            className={`h-10 flex-1 rounded-full text-xs ${
              activeTab === "events"
                ? "bg-muted text-foreground font-semibold"
                : "text-muted-foreground font-medium"
            }`}
          >
            <Calendar className="h-4 w-4" strokeWidth={1.75} />
            <span>Events</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setActiveTab("discounts")}
            aria-current={activeTab === "discounts" ? "page" : undefined}
            className={`h-10 flex-1 rounded-full text-xs ${
              activeTab === "discounts"
                ? "bg-muted text-foreground font-semibold"
                : "text-muted-foreground font-medium"
            }`}
          >
            <Tag className="h-4 w-4" strokeWidth={1.75} />
            <span>Discounts</span>
          </Button>

          <Button
            type="button"
            variant={activeTab === "info" ? "default" : "outline"}
            size="icon"
            onClick={() => setActiveTab("info")}
            aria-label="Social links and venue info"
            aria-current={activeTab === "info" ? "page" : undefined}
            className="h-10 w-10 rounded-full shrink-0 shadow-none"
          >
            <Share2 className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </div>
      </nav>

      {/* Auto-Popup Horizontal Carousel Member Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="bottom"
          style={rootVars}
          className="mx-auto w-full max-w-[460px] rounded-t-[28px] border-t border-x bg-card p-6 gap-4 font-sans"
        >
          <SheetHeader className="p-0 text-left gap-1.5">
            <div className="flex items-center justify-between gap-3 pr-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground truncate">
                {venueDisplayName}
              </p>
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground shrink-0">
                {formStep + 1} / {TOTAL_FORM_STEPS}
              </span>
            </div>

            {/* Segmented Step Progress */}
            <div className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
              {STEP_META.map((_, idx) => (
                <div
                  key={idx}
                  className="h-1 flex-1 rounded-full transition-colors duration-300"
                  style={{
                    backgroundColor: idx <= formStep ? theme.accentBg : theme.border,
                  }}
                />
              ))}
            </div>

            <div className="pt-1.5 space-y-0.5">
              <SheetTitle className="text-[21px] font-bold tracking-[-0.025em] leading-tight text-foreground">
                {activeStepMeta.title}
              </SheetTitle>
              <SheetDescription className="text-xs leading-relaxed">
                {activeStepMeta.subtitle}
              </SheetDescription>
            </div>
          </SheetHeader>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* Horizontal Sliding Carousel Viewport */}
            <div className="overflow-hidden -mx-1 px-1">
              <div
                className="flex items-start transition-transform duration-300 ease-out"
                style={{ transform: `translateX(-${formStep * 100}%)` }}
              >
                {/* Slide 1: Full Name & WhatsApp */}
                <div
                  className="w-full shrink-0 space-y-3.5 pr-1"
                  aria-hidden={formStep !== 0}
                >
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
                      tabIndex={formStep === 0 ? undefined : -1}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      onKeyDown={handleStepInputKeyDown}
                      placeholder="e.g. Rudo Moyo"
                      className="h-11 rounded-xl px-3.5 text-sm shadow-none"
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
                      tabIndex={formStep === 0 ? undefined : -1}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      onKeyDown={handleStepInputKeyDown}
                      placeholder={phonePlaceholder}
                      className="h-11 rounded-xl px-3.5 text-sm tabular-nums shadow-none"
                      style={{ backgroundColor: theme.inputBg }}
                    />
                  </div>
                </div>

                {/* Slide 2: Favourite Dishes (Optional) */}
                <div
                  className="w-full shrink-0 space-y-3 pr-1"
                  aria-hidden={formStep !== 1}
                >
                  <div className="space-y-2.5">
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
                        tabIndex={formStep === 1 ? undefined : -1}
                        value={field.val}
                        onChange={(e) => field.set(e.target.value)}
                        onKeyDown={handleStepInputKeyDown}
                        placeholder={field.ph}
                        aria-label={field.ph}
                        className="h-11 rounded-xl px-3.5 text-sm shadow-none"
                        style={{ backgroundColor: theme.inputBg }}
                      />
                    ))}
                  </div>
                  {quickDishSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {quickDishSuggestions.map((dish) => (
                        <Button
                          key={dish}
                          type="button"
                          variant="outline"
                          size="xs"
                          tabIndex={formStep === 1 ? undefined : -1}
                          onClick={() => fillNextDishSlot(dish)}
                          className="rounded-full px-3 text-[11px] font-medium text-muted-foreground shadow-none"
                        >
                          + {dish}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Slide 3: Quick Rating & Review (Optional) */}
                <div
                  className="w-full shrink-0 space-y-3 pr-1"
                  aria-hidden={formStep !== 2}
                >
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
                          tabIndex={formStep === 2 ? undefined : -1}
                          onClick={() => setReviewRating(active ? null : value)}
                          className="flex-1 h-11 rounded-xl font-semibold text-sm tabular-nums shadow-none"
                        >
                          {value}
                        </Button>
                      );
                    })}
                  </div>
                  <Textarea
                    rows={3}
                    maxLength={600}
                    tabIndex={formStep === 2 ? undefined : -1}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Share a quick thought about your visit..."
                    aria-label="Review note"
                    className="rounded-xl px-3.5 py-2.5 text-sm shadow-none resize-none"
                    style={{ backgroundColor: theme.inputBg }}
                  />
                </div>

                {/* Slide 4: Birthday Month (Optional) */}
                <div
                  className="w-full shrink-0 space-y-2 pr-1"
                  aria-hidden={formStep !== 3}
                >
                  <Label
                    htmlFor="birthdayMonth"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Birthday Month
                  </Label>
                  <Select
                    value={birthdayMonth || "none"}
                    onValueChange={(value) => setBirthdayMonth(value === "none" ? "" : value)}
                  >
                    <SelectTrigger
                      id="birthdayMonth"
                      tabIndex={formStep === 3 ? undefined : -1}
                      className="w-full h-11 rounded-xl px-3.5 text-sm shadow-none"
                      style={{ backgroundColor: theme.inputBg }}
                    >
                      <SelectValue placeholder="Prefer not to say" />
                    </SelectTrigger>
                    <SelectContent className="z-[60] bg-popover" style={rootVars}>
                      <SelectItem value="none">Prefer not to say</SelectItem>
                      {MONTHS.map((name, idx) => (
                        <SelectItem key={name} value={String(idx + 1)}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Slide 5: Perk Summary & Consent */}
                <div
                  className="w-full shrink-0 space-y-3.5 pr-1"
                  aria-hidden={formStep !== 4}
                >
                  <div
                    className="rounded-xl border p-3.5 space-y-0.5"
                    style={subtleTileStyle}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Member Perk
                    </p>
                    <p className="text-sm font-semibold text-foreground">{card.perkTitle}</p>
                    {card.perkDescription && (
                      <p className="text-xs text-muted-foreground line-clamp-2">
                        {card.perkDescription}
                      </p>
                    )}
                  </div>

                  <div className="flex items-start gap-2.5 pt-0.5">
                    <Checkbox
                      id="memberConsent"
                      tabIndex={formStep === 4 ? undefined : -1}
                      checked={consentAccepted}
                      onCheckedChange={(checked) => setConsentAccepted(checked === true)}
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor="memberConsent"
                      className="text-xs font-normal leading-relaxed text-muted-foreground cursor-pointer"
                    >
                      I agree to receive personalised WhatsApp messages, offers, and updates from{" "}
                      {venueDisplayName}. I can reply STOP at any time to unsubscribe.
                    </Label>
                  </div>
                </div>
              </div>
            </div>

            {submitError && (
              <p
                role="alert"
                className="text-xs text-red-600 border border-red-500/30 rounded-xl p-3 bg-red-500/10"
              >
                {submitError}
              </p>
            )}

            {/* Carousel Controls: Skip / Back / Next / Submit */}
            <div className="flex items-center gap-2.5 pt-1">
              {formStep === 0 ? (
                <Button
                  type="button"
                  onClick={handleNextStep}
                  className="flex-1 h-11 rounded-full text-sm font-semibold shadow-none"
                >
                  Next
                </Button>
              ) : formStep < TOTAL_FORM_STEPS - 1 ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSkipStep}
                    className="h-11 rounded-full px-6 text-sm font-medium bg-card shadow-none"
                  >
                    Skip
                  </Button>
                  <Button
                    type="button"
                    onClick={handleNextStep}
                    className="flex-1 h-11 rounded-full text-sm font-semibold shadow-none"
                  >
                    Next
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePrevStep}
                    className="h-11 rounded-full px-5 text-sm font-medium bg-card shadow-none"
                  >
                    Back
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 h-11 rounded-full text-sm font-semibold shadow-none"
                  >
                    {submitting ? "Creating Pass..." : "Get My Member Pass"}
                  </Button>
                </>
              )}
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
