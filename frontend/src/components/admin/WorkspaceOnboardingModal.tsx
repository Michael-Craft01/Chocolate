"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { sameOriginJson } from "@/lib/api";

interface Props {
  open: boolean;
  defaultOwnerId: string;
  defaultOwnerEmail: string | null;
  onClose: () => void;
  onCreated: (workspaceName: string, workspaceId?: string) => Promise<void> | void;
}

function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function WorkspaceOnboardingModal({
  open,
  defaultOwnerId,
  defaultOwnerEmail,
  onClose,
  onCreated,
}: Props) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [ownerInput, setOwnerInput] = useState(defaultOwnerEmail || defaultOwnerId);
  const [industry, setIndustry] = useState("RESTAURANT");
  const [timezone, setTimezone] = useState("Africa/Harare");
  const [countryCode, setCountryCode] = useState("ZW");
  const [googleReviewUrl, setGoogleReviewUrl] = useState("");
  const [defaultPerkTitle, setDefaultPerkTitle] = useState("");
  const [address, setAddress] = useState("");
  const [tagline, setTagline] = useState("");
  const [monthlyB2bTarget, setMonthlyB2bTarget] = useState(200);
  const [dailyLeadLimit, setDailyLeadLimit] = useState(20);
  const [leadsPerCycle, setLeadsPerCycle] = useState(10);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setOwnerInput((prev) => prev || defaultOwnerEmail || defaultOwnerId);
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, defaultOwnerEmail, defaultOwnerId, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const trimmedOwner = ownerInput.trim();
      const ownerPayload = trimmedOwner.includes("@")
        ? { ownerEmail: trimmedOwner.toLowerCase() }
        : { ownerId: trimmedOwner };

      const created = await sameOriginJson<{ id?: string }>("/api/admin/workspaces", {
        method: "POST",
        body: JSON.stringify({
          ...ownerPayload,
          name: name.trim(),
          slug: slug.trim().toLowerCase(),
          industry: industry.trim() || "RESTAURANT",
          timezone: timezone.trim() || "Africa/Harare",
          countryCode: countryCode.trim().toUpperCase() || "ZW",
          googleReviewUrl: googleReviewUrl.trim() || null,
          defaultPerkTitle: defaultPerkTitle.trim() || null,
          address: address.trim() || null,
          tagline: tagline.trim() || null,
          monthlyB2bTarget: Number(monthlyB2bTarget),
          dailyLeadLimit: Number(dailyLeadLimit),
          leadsPerCycle: Number(leadsPerCycle),
        }),
      });
      const createdName = name.trim();
      setName("");
      setSlug("");
      setSlugTouched(false);
      setGoogleReviewUrl("");
      setDefaultPerkTitle("");
      setAddress("");
      setTagline("");
      await onCreated(createdName, created?.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create workspace.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create Client Workspace"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">New Client Workspace</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Isolated limits, WhatsApp numbers, and NFC/QR VIP club per client.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Workspace Name</span>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slugTouched) setSlug(slugifyName(e.target.value));
                }}
                placeholder="Bistro Harare"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Slug</span>
              <input
                type="text"
                required
                pattern="[a-z0-9][a-z0-9-]{1,48}"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                placeholder="bistro-harare"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">
              Owner Email or User ID
            </span>
            <input
              type="text"
              required
              value={ownerInput}
              onChange={(e) => setOwnerInput(e.target.value)}
              placeholder="owner@restaurant.com or Supabase User ID"
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-mono"
            />
          </label>

          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Industry</span>
              <input
                type="text"
                maxLength={60}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Timezone</span>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Country</span>
              <input
                type="text"
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm uppercase"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Monthly Target</span>
              <input
                type="number"
                min={0}
                max={10000}
                value={monthlyB2bTarget}
                onChange={(e) => setMonthlyB2bTarget(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Daily Lead Limit</span>
              <input
                type="number"
                min={0}
                max={500}
                value={dailyLeadLimit}
                onChange={(e) => setDailyLeadLimit(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Leads / Cycle</span>
              <input
                type="number"
                min={1}
                max={200}
                value={leadsPerCycle}
                onChange={(e) => setLeadsPerCycle(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">
                Venue Address / Suburb (optional)
              </span>
              <input
                type="text"
                maxLength={240}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Sam Levy's Village, Borrowdale, Harare"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">
                Tagline (optional)
              </span>
              <input
                type="text"
                maxLength={160}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Wood-fired grill & cocktails"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Google Review URL (optional HTTPS)</span>
              <input
                type="url"
                value={googleReviewUrl}
                onChange={(e) => setGoogleReviewUrl(e.target.value)}
                placeholder="https://g.page/r/..."
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Default VIP Perk (optional)</span>
              <input
                type="text"
                maxLength={160}
                value={defaultPerkTitle}
                onChange={(e) => setDefaultPerkTitle(e.target.value)}
                placeholder="Free starter on next visit"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-md border border-border text-xs font-medium hover:bg-accent cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-brand h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Creating..." : "Create Workspace"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
