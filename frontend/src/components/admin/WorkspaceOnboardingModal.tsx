"use client";

import React, { useEffect, useState } from "react";
import { sameOriginJson } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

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
  }, [open, defaultOwnerEmail, defaultOwnerId]);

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
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">New Client</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-1">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-name" className="text-xs text-muted-foreground">
                Name
              </Label>
              <Input
                id="ws-name"
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slugTouched) setSlug(slugifyName(e.target.value));
                }}
                placeholder="Bistro Harare"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-slug" className="text-xs text-muted-foreground">
                Slug
              </Label>
              <Input
                id="ws-slug"
                type="text"
                required
                pattern="[a-z0-9][a-z0-9-]{1,48}"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                placeholder="bistro-harare"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ws-owner" className="text-xs text-muted-foreground">
              Owner Email or ID
            </Label>
            <Input
              id="ws-owner"
              type="text"
              required
              value={ownerInput}
              onChange={(e) => setOwnerInput(e.target.value)}
              placeholder="owner@restaurant.com"
              className="text-xs font-mono"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-ind" className="text-xs text-muted-foreground">
                Industry
              </Label>
              <Input
                id="ws-ind"
                type="text"
                maxLength={60}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-tz" className="text-xs text-muted-foreground">
                Timezone
              </Label>
              <Input
                id="ws-tz"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-cc" className="text-xs text-muted-foreground">
                Country
              </Label>
              <Input
                id="ws-cc"
                type="text"
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                className="uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-target" className="text-xs text-muted-foreground">
                Monthly Target
              </Label>
              <Input
                id="ws-target"
                type="number"
                min={0}
                max={10000}
                value={monthlyB2bTarget}
                onChange={(e) => setMonthlyB2bTarget(Number(e.target.value))}
                className="tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-daily" className="text-xs text-muted-foreground">
                Daily Limit
              </Label>
              <Input
                id="ws-daily"
                type="number"
                min={0}
                max={500}
                value={dailyLeadLimit}
                onChange={(e) => setDailyLeadLimit(Number(e.target.value))}
                className="tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-cycle" className="text-xs text-muted-foreground">
                Leads / Cycle
              </Label>
              <Input
                id="ws-cycle"
                type="number"
                min={1}
                max={200}
                value={leadsPerCycle}
                onChange={(e) => setLeadsPerCycle(Number(e.target.value))}
                className="tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-addr" className="text-xs text-muted-foreground">
                Address (optional)
              </Label>
              <Input
                id="ws-addr"
                type="text"
                maxLength={240}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Borrowdale, Harare"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-tag" className="text-xs text-muted-foreground">
                Tagline (optional)
              </Label>
              <Input
                id="ws-tag"
                type="text"
                maxLength={160}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Wood-fired grill"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-review" className="text-xs text-muted-foreground">
                Google Review URL
              </Label>
              <Input
                id="ws-review"
                type="url"
                value={googleReviewUrl}
                onChange={(e) => setGoogleReviewUrl(e.target.value)}
                placeholder="https://g.page/r/..."
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ws-perk" className="text-xs text-muted-foreground">
                Default VIP Perk
              </Label>
              <Input
                id="ws-perk"
                type="text"
                maxLength={160}
                value={defaultPerkTitle}
                onChange={(e) => setDefaultPerkTitle(e.target.value)}
                placeholder="Free starter"
              />
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-full">
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
            >
              {submitting ? "Creating..." : "Create"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
