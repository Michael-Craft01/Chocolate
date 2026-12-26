"use client";

import React, { useEffect, useState } from "react";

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

export function VipTapCard({ card }: { card: PublicQrPayload }) {
  const storageKey = `vip_pass:${card.code}`;

  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthdayMonth, setBirthdayMonth] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<OptInResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!consentAccepted) {
      setSubmitError("Please tick the box to agree to receive WhatsApp updates.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/qr/${encodeURIComponent(card.code)}/opt-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          firstName: firstName.trim(),
          phone: phone.trim(),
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
    setFirstName("");
    setPhone("");
    setBirthdayMonth("");
    setConsentAccepted(false);
    setSubmitError(null);
    setCopiedCode(false);
  };

  const initials = getInitials(card.workspaceName);
  const phonePlaceholder =
    card.countryCode.toUpperCase() === "ZW" ? "e.g. 077 123 4567" : "e.g. +263 77 123 4567";
  const cardReviewUrl = safeHttpsHref(card.googleReviewUrl);

  if (result) {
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

            <div className="pt-1 text-center">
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

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] px-4 py-8">
      <div className="w-full max-w-md border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-7 space-y-6">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--secondary)] text-xs font-semibold tracking-wider text-[var(--foreground)]"
                aria-hidden="true"
              >
                {initials}
              </div>
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)] truncate">
                {card.workspaceName}
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
              {card.label}
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{card.perkTitle}</h1>
            {card.perkDescription && (
              <p className="text-sm text-[var(--muted-foreground)] leading-relaxed">
                {card.perkDescription}
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="firstName"
              className="text-xs font-medium text-[var(--muted-foreground)] block"
            >
              First Name
            </label>
            <input
              id="firstName"
              type="text"
              required
              maxLength={60}
              autoComplete="given-name"
              autoCapitalize="words"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="e.g. Rudo"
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
            {submitting ? "Generating VIP Pass..." : "Claim VIP Perk"}
          </button>
        </form>

        {card.termsText && (
          <p className="text-xs text-[var(--muted-foreground)] text-center leading-relaxed">
            {card.termsText}
          </p>
        )}

        {cardReviewUrl && (
          <div className="border-t border-[var(--border)] pt-4 text-center">
            <a
              href={cardReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs underline underline-offset-4 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
            >
              Just want to leave an honest Google review?
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
