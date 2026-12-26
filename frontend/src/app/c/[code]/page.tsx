"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface PublicQrPayload {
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

function getApiPath(path: string): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const base = configured && configured.startsWith("http") ? configured.replace(/\/+$/, "") : "";
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export default function QrVipOptInPage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === "string" ? params.code : "";

  const [card, setCard] = useState<PublicQrPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthdayMonth, setBirthdayMonth] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<OptInResult | null>(null);

  useEffect(() => {
    if (!code) {
      setLoadError("Invalid card link.");
      setLoading(false);
      return;
    }

    let active = true;
    const loadCard = async () => {
      try {
        const res = await fetch(getApiPath(`/api/public/qr/${encodeURIComponent(code)}`));
        const data = await res.json();
        if (!res.ok) {
          if (active) setLoadError(data?.error || "This card is no longer active.");
          return;
        }
        if (active) setCard(data as PublicQrPayload);
      } catch {
        if (active) setLoadError("Unable to load offer right now. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCard();
    return () => {
      active = false;
    };
  }, [code]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!consentAccepted) {
      setSubmitError("Please tick the box to agree to receive WhatsApp updates.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(getApiPath(`/api/public/qr/${encodeURIComponent(code)}/opt-in`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      setResult(data as OptInResult);
    } catch {
      setSubmitError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-6">
        <p className="text-sm text-[var(--muted-foreground)]">Loading offer...</p>
      </main>
    );
  }

  if (loadError || !card) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-6">
        <div className="w-full max-w-md border border-[var(--border)] rounded-lg bg-[var(--card)] p-6 text-center space-y-2">
          <h1 className="text-lg font-semibold">Offer Unavailable</h1>
          <p className="text-sm text-[var(--muted-foreground)]">{loadError || "This card is not active."}</p>
        </div>
      </main>
    );
  }

  if (result) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-4">
        <div className="w-full max-w-md border border-[var(--border)] rounded-lg bg-[var(--card)] p-6 space-y-5">
          <div className="space-y-1 text-center">
            <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">{result.workspaceName}</p>
            <h1 className="text-2xl font-semibold">Welcome, {result.firstName}</h1>
            <p className="text-sm text-[var(--muted-foreground)]">
              {result.alreadyIssued
                ? "Your active VIP voucher code is below."
                : "Show this code to your server to claim your perk."}
            </p>
          </div>

          <div className="border border-[var(--border)] rounded-md bg-[var(--secondary)] p-5 text-center space-y-1">
            <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">Voucher Code</p>
            <p className="text-3xl font-mono font-bold tracking-widest select-all">{result.voucherCode}</p>
            <p className="text-sm font-medium pt-1">{result.perkTitle}</p>
          </div>

          {result.welcomeQueued && (
            <p className="text-xs text-center text-[var(--muted-foreground)]">
              We have also queued a confirmation to your WhatsApp. Reply STOP anytime to opt out.
            </p>
          )}

          {result.termsText && (
            <p className="text-xs text-[var(--muted-foreground)] text-center">{result.termsText}</p>
          )}

          {result.googleReviewUrl && (
            <div className="border-t border-[var(--border)] pt-4 space-y-2 text-center">
              <p className="text-sm text-[var(--muted-foreground)]">
                Enjoyed your experience? Share an honest Google review.
              </p>
              <a
                href={result.googleReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Leave a Google Review
              </a>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-4">
      <div className="w-full max-w-md border border-[var(--border)] rounded-lg bg-[var(--card)] p-6 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">{card.workspaceName}</p>
          <h1 className="text-2xl font-semibold">{card.perkTitle}</h1>
          {card.perkDescription && (
            <p className="text-sm text-[var(--muted-foreground)]">{card.perkDescription}</p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="firstName" className="text-sm font-medium block">
              First Name
            </label>
            <input
              id="firstName"
              type="text"
              required
              maxLength={60}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="e.g. Rudo"
              className="w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="phone" className="text-sm font-medium block">
              WhatsApp Number
            </label>
            <input
              id="phone"
              type="tel"
              required
              maxLength={24}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 077 123 4567"
              className="w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="birthdayMonth" className="text-sm font-medium block">
              Birthday Month <span className="text-[var(--muted-foreground)] font-normal">(optional)</span>
            </label>
            <select
              id="birthdayMonth"
              value={birthdayMonth}
              onChange={(e) => setBirthdayMonth(e.target.value)}
              className="w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
            >
              <option value="">Prefer not to say</option>
              {MONTHS.map((name, idx) => (
                <option key={name} value={String(idx + 1)}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[var(--muted-foreground)] leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5 rounded border-[var(--input)]"
              required
            />
            <span>
              I agree to receive personalised WhatsApp messages, offers, and updates from {card.workspaceName}.
              I can reply STOP at any time to unsubscribe.
            </span>
          </label>

          {submitError && (
            <p className="text-xs text-red-500 border border-red-500/30 rounded-md p-2.5 bg-red-500/10">
              {submitError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] px-4 py-2.5 text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            {submitting ? "Generating Voucher..." : "Claim VIP Perk"}
          </button>
        </form>

        {card.termsText && (
          <p className="text-xs text-[var(--muted-foreground)] text-center">{card.termsText}</p>
        )}

        {card.googleReviewUrl && (
          <div className="border-t border-[var(--border)] pt-3 text-center">
            <a
              href={card.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs underline text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              Just want to leave an honest Google review?
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
