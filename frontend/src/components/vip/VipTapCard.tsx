"use client";

import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { VenueMicrositeConfig } from "@/lib/server/microsite";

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

export function VipTapCard({ card }: { card: PublicQrPayload }) {
  const storageKey = `vip_pass:${card.code}`;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [activeMenuIdx, setActiveMenuIdx] = useState(0);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [dish1, setDish1] = useState("");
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

  const quickDishSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const section of menuSections) {
      for (const item of section.items) {
        const key = item.name.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          names.push(item.name);
        }
        if (names.length >= 8) return names;
      }
    }
    return names;
  }, [menuSections]);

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
      // sessionStorage may be unavailable in strict private browsing modes.
    }
  }, [storageKey, card.workspaceName, card.perkTitle, card.termsText, card.googleReviewUrl]);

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
        // Ignore storage quota/privacy errors.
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
      <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] px-4 py-8">
        <div className="w-full max-w-md overflow-hidden border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm">
          <div className="p-7 text-center space-y-3">
            <div
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--secondary)] text-sm font-semibold tracking-wider text-[var(--foreground)]"
              aria-hidden="true"
            >
              {initials}
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                {result.workspaceName}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight">
                Welcome, {result.firstName}
              </h1>
              <p className="text-sm text-[var(--muted-foreground)]">
                {result.alreadyIssued
                  ? "Your active VIP pass is ready below."
                  : "Show this pass to your server to redeem."}
              </p>
            </div>
          </div>

          <div className="border-t border-dashed border-[var(--border)]" />

          <div className="p-7 space-y-5">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-5 text-center space-y-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                VIP Voucher Code
              </p>
              <p className="text-3xl font-mono font-bold tracking-widest tabular-nums select-all">
                {result.voucherCode}
              </p>
              <p className="text-sm font-medium">{result.perkTitle}</p>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)] px-4 text-xs font-medium hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 transition-colors cursor-pointer"
              >
                {copiedCode ? "Copied" : "Copy Code"}
              </button>
            </div>

            {result.welcomeQueued && (
              <p className="text-xs text-center text-[var(--muted-foreground)] leading-relaxed">
                We have also queued a confirmation to your WhatsApp. Reply STOP anytime to opt out.
              </p>
            )}

            {result.termsText && (
              <p className="text-xs text-[var(--muted-foreground)] text-center leading-relaxed">
                {result.termsText}
              </p>
            )}

            {passReviewUrl && (
              <div className="border-t border-[var(--border)] pt-5 space-y-2.5 text-center">
                <p className="text-sm text-[var(--muted-foreground)]">
                  Enjoyed your visit? Share an honest Google review.
                </p>
                <a
                  href={passReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 w-full items-center justify-center rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 text-sm font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 transition-opacity"
                >
                  Leave a Google Review
                </a>
              </div>
            )}

            <div className="flex flex-col items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPass(false)}
                className="text-xs font-medium text-[var(--foreground)] underline underline-offset-4 hover:opacity-80 transition-opacity cursor-pointer"
              >
                Back to Menu &amp; Venue
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-[var(--muted-foreground)] underline underline-offset-4 hover:text-[var(--foreground)] transition-colors cursor-pointer"
              >
                Register another guest
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const activeSection = menuSections[activeMenuIdx] || menuSections[0] || null;

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] px-4 py-8">
      <div className="mx-auto w-full max-w-lg space-y-5">
        {/* Hero & VIP Perk Card */}
        <section className="border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-6 sm:p-7 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--secondary)] text-sm font-semibold tracking-wider text-[var(--foreground)]"
                aria-hidden="true"
              >
                {initials}
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight truncate">
                  {card.workspaceName}
                </h1>
                {card.microsite.tagline && (
                  <p className="text-xs text-[var(--muted-foreground)] mt-0.5 leading-relaxed">
                    {card.microsite.tagline}
                  </p>
                )}
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
              {card.label}
            </span>
          </div>

          {(card.microsite.address || card.microsite.openingHours) && (
            <div className="space-y-1 text-xs text-[var(--muted-foreground)]">
              {card.microsite.address && <p>{card.microsite.address}</p>}
              {card.microsite.openingHours && <p>{card.microsite.openingHours}</p>}
            </div>
          )}

          <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 p-4 space-y-3">
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                VIP Club Offer
              </p>
              <h2 className="text-lg font-semibold tracking-tight">{card.perkTitle}</h2>
              {card.perkDescription && (
                <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                  {card.perkDescription}
                </p>
              )}
            </div>

            {result ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPass(true)}
                  className="flex-1 h-11 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
                >
                  View My VIP Pass ({result.voucherCode})
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="w-full h-11 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 text-sm font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 transition-opacity cursor-pointer"
                >
                  Claim VIP Perk
                </button>
                <p className="text-[11px] text-center text-[var(--muted-foreground)]">
                  Takes 15 seconds · Instant VIP voucher
                </p>
              </>
            )}

            {card.termsText && (
              <p className="text-[11px] text-[var(--muted-foreground)] leading-relaxed">
                {card.termsText}
              </p>
            )}
          </div>
        </section>

        {/* Digital Menu */}
        {activeSection && (
          <section className="border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-6 space-y-4">
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                Digital Menu
              </p>
              <h2 className="text-lg font-semibold tracking-tight">Menu</h2>
            </div>

            {menuSections.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {menuSections.map((section, idx) => {
                  const active = idx === activeMenuIdx;
                  return (
                    <button
                      key={`${section.title}-${idx}`}
                      type="button"
                      onClick={() => setActiveMenuIdx(idx)}
                      className={`shrink-0 h-8 px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                          : "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      {section.title}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="divide-y divide-[var(--border)]">
              {activeSection.items.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-[var(--foreground)]">{item.name}</p>
                      {item.tag && (
                        <span className="rounded-full border border-[var(--border)] bg-[var(--secondary)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                          {item.tag}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>
                  {item.price && (
                    <span className="shrink-0 text-sm font-medium tabular-nums text-[var(--foreground)]">
                      {item.price}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Upcoming Events & News */}
        {events.length > 0 && (
          <section className="border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-6 space-y-4">
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                What&apos;s On
              </p>
              <h2 className="text-lg font-semibold tracking-tight">Upcoming Events &amp; News</h2>
            </div>

            <div className="space-y-3">
              {events.map((event, idx) => (
                <div
                  key={`${event.title}-${idx}`}
                  className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/50 p-4 space-y-1"
                >
                  {event.dateLabel && (
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
                      {event.dateLabel}
                    </p>
                  )}
                  <h3 className="text-sm font-semibold">{event.title}</h3>
                  {event.description && (
                    <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                      {event.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Reviews & Socials */}
        {(cardReviewUrl || socialLinks.length > 0) && (
          <section className="border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-6 space-y-4">
            {cardReviewUrl && (
              <div className="space-y-2.5 text-center">
                <p className="text-sm text-[var(--muted-foreground)]">
                  Enjoyed your visit at {card.workspaceName}?
                </p>
                <a
                  href={cardReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 w-full items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] px-4 text-sm font-medium transition-colors"
                >
                  Leave an Honest Google Review
                </a>
              </div>
            )}

            {socialLinks.length > 0 && (
              <div className={cardReviewUrl ? "border-t border-[var(--border)] pt-4 space-y-2.5" : "space-y-2.5"}>
                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)] text-center">
                  Connect With Us
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {socialLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.href}
                      {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--secondary)]/60 hover:bg-[var(--accent)] px-4 text-xs font-medium transition-colors"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Slide-Up VIP Opt-In Sheet */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--background)]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Claim VIP Perk"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto h-1 w-10 rounded-full bg-[var(--border)] sm:hidden" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                  {card.workspaceName}
                </p>
                <h2 className="text-lg font-semibold tracking-tight">{card.perkTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="fullName"
                  className="text-xs font-medium text-[var(--muted-foreground)] block"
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
                  className="w-full h-11 rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="phone"
                  className="text-xs font-medium text-[var(--muted-foreground)] block"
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
                  className="w-full h-11 rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--muted-foreground)] block">
                  Your Top 3 Favourite Dishes <span className="font-normal opacity-80">(optional)</span>
                </span>
                <div className="space-y-2">
                  <input
                    type="text"
                    maxLength={60}
                    value={dish1}
                    onChange={(e) => setDish1(e.target.value)}
                    placeholder="Favourite dish 1"
                    aria-label="Favourite dish 1"
                    className="w-full h-10 rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    value={dish2}
                    onChange={(e) => setDish2(e.target.value)}
                    placeholder="Favourite dish 2"
                    aria-label="Favourite dish 2"
                    className="w-full h-10 rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    value={dish3}
                    onChange={(e) => setDish3(e.target.value)}
                    placeholder="Favourite dish 3"
                    aria-label="Favourite dish 3"
                    className="w-full h-10 rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                  />
                </div>
                {quickDishSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {quickDishSuggestions.map((dish) => (
                      <button
                        key={dish}
                        type="button"
                        onClick={() => fillNextDishSlot(dish)}
                        className="rounded-full border border-[var(--border)] bg-[var(--secondary)]/70 hover:bg-[var(--accent)] px-2.5 py-1 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
                      >
                        + {dish}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--muted-foreground)] block">
                  Quick Experience Rating &amp; Review <span className="font-normal opacity-80">(optional)</span>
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
                        className={`flex-1 h-10 rounded-md border text-sm font-medium tabular-nums transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                            : "border-[var(--input)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)]"
                        }`}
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
                  className="w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="birthdayMonth"
                  className="text-xs font-medium text-[var(--muted-foreground)] block"
                >
                  Birthday Month <span className="font-normal opacity-80">(optional)</span>
                </label>
                <select
                  id="birthdayMonth"
                  value={birthdayMonth}
                  onChange={(e) => setBirthdayMonth(e.target.value)}
                  className="w-full h-11 rounded-md border border-[var(--input)] bg-[var(--background)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/40"
                >
                  <option value="">Prefer not to say</option>
                  {MONTHS.map((name, idx) => (
                    <option key={name} value={String(idx + 1)}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--muted-foreground)] leading-relaxed cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--input)]"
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
                className="w-full h-11 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 text-sm font-medium hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 transition-opacity cursor-pointer"
              >
                {submitting ? "Generating VIP Pass..." : "Get My VIP Pass"}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
