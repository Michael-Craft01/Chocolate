"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, Plus, Trash2, Sparkles, Upload } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { uploadVenueImage } from "@/lib/imageUpload";
import type {
  VenueEventItem,
  VenueMenuItem,
  VenueMenuSection,
  VenueMicrositeConfig,
  VenueThemePreset,
} from "@/lib/server/microsite";
import { VENUE_THEME_LIST } from "@/components/vip/venueThemes";
import { QrPrintPreview } from "./QrPrintPreview";
import type { WorkspaceRow } from "./types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

export type VenueMicrositeTab = "profile" | "menu" | "events" | "socials" | "vip_qr";

interface VenueQrCardSummary {
  id: string;
  code: string;
  label: string;
  perkTitle: string;
  perkDescription: string | null;
  termsText: string | null;
  scanCount: number;
  publicUrl: string;
  subscribersCount: number;
  vouchersCount: number;
}

interface Props {
  workspace: WorkspaceRow | null;
  initialTab?: VenueMicrositeTab;
  inline?: boolean;
  onClose: () => void;
  onSaved: (workspaceName: string) => Promise<void> | void;
}

const TABS: Array<{ key: VenueMicrositeTab; label: string }> = [
  { key: "profile", label: "Theme & Profile" },
  { key: "menu", label: "Menu & Photos" },
  { key: "events", label: "Events & News" },
  { key: "socials", label: "Socials" },
  { key: "vip_qr", label: "VIP & QR" },
];

function createBlankItem(): VenueMenuItem {
  return {
    slug: "",
    name: "",
    description: "",
    price: "",
    tag: "",
    imageUrl: "",
    featured: false,
    portions: [],
    extras: [],
  };
}

const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

function safeThumbSrc(url: string | null | undefined): string | null {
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

function splitCommaInputPreservingSpaces(raw: string): string[] {
  return raw.split(",").map((segment, idx) => (idx === 0 ? segment : segment.replace(/^ /, "")));
}

function itemHasContent(item: VenueMenuItem): boolean {
  return Boolean(
    item.imageUrl?.trim() ||
      item.description?.trim() ||
      item.price?.trim() ||
      item.tag?.trim() ||
      item.featured ||
      (item.portions || []).some((p) => p.trim().length > 0) ||
      (item.extras || []).some((x) => x.trim().length > 0)
  );
}

function findMenuValidationError(sections: VenueMenuSection[]): string | null {
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const section = sections[sIdx];
    const sectionTitle = section.title.trim();
    const sectionLabel = sectionTitle || `Section #${sIdx + 1}`;
    let namedCount = 0;

    for (let iIdx = 0; iIdx < section.items.length; iIdx++) {
      const item = section.items[iIdx];
      const name = item.name.trim();
      if (!name) {
        if (itemHasContent(item)) {
          return `Dish #${iIdx + 1} in "${sectionLabel}" needs a name before saving.`;
        }
        continue;
      }
      namedCount++;
    }

    if (namedCount > 0 && !sectionTitle) {
      return `Menu section #${sIdx + 1} needs a title before saving.`;
    }
  }
  return null;
}

export function VenueMicrositeModal({
  workspace,
  initialTab = "profile",
  inline = false,
  onClose,
  onSaved,
}: Props) {
  const workspaceId = workspace?.id ?? null;
  const workspaceName = workspace?.name ?? "";
  const defaultPerkTitleRef = useRef(workspace?.defaultPerkTitle ?? "");
  const defaultPerkTermsRef = useRef(workspace?.defaultPerkTerms ?? "");
  const onCloseRef = useRef(onClose);
  const onSavedRef = useRef(onSaved);

  useEffect(() => {
    defaultPerkTitleRef.current = workspace?.defaultPerkTitle ?? "";
    defaultPerkTermsRef.current = workspace?.defaultPerkTerms ?? "";
  }, [workspace?.defaultPerkTitle, workspace?.defaultPerkTerms]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  const [tab, setTab] = useState<VenueMicrositeTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [aiBusyKey, setAiBusyKey] = useState<string | null>(null);
  const [uploadBusyKey, setUploadBusyKey] = useState<string | null>(null);
  const [heroUrlDraft, setHeroUrlDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [themePreset, setThemePreset] = useState<VenueThemePreset>("crisp_orange");
  const [logoUrl, setLogoUrl] = useState("");
  const [googleReviewUrl, setGoogleReviewUrl] = useState("");
  const [tagline, setTagline] = useState("");
  const [address, setAddress] = useState("");
  const [openingHours, setOpeningHours] = useState("");
  const [heroImages, setHeroImages] = useState<string[]>([]);
  const [menuSections, setMenuSections] = useState<VenueMenuSection[]>([]);
  const [events, setEvents] = useState<VenueEventItem[]>([]);
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [tiktok, setTiktok] = useState("");
  const [website, setWebsite] = useState("");
  const [venuePhone, setVenuePhone] = useState("");

  const [qrCard, setQrCard] = useState<VenueQrCardSummary | null>(null);
  const [perkTitle, setPerkTitle] = useState("");
  const [perkDescription, setPerkDescription] = useState("");
  const [termsText, setTermsText] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const applyServerSnapshot = useCallback(
    (snapshot: {
      googleReviewUrl: string | null;
      microsite: VenueMicrositeConfig;
      qrCard?: VenueQrCardSummary | null;
    }) => {
      setThemePreset(snapshot.microsite.themePreset || "crisp_orange");
      setLogoUrl(snapshot.microsite.logoUrl || "");
      setGoogleReviewUrl(snapshot.googleReviewUrl || "");
      setTagline(snapshot.microsite.tagline || "");
      setAddress(snapshot.microsite.address || "");
      setOpeningHours(snapshot.microsite.openingHours || "");
      setHeroImages(snapshot.microsite.heroImages || []);
      setMenuSections(snapshot.microsite.menuSections || []);
      setEvents(snapshot.microsite.events || []);
      setInstagram(snapshot.microsite.socials.instagram || "");
      setFacebook(snapshot.microsite.socials.facebook || "");
      setTiktok(snapshot.microsite.socials.tiktok || "");
      setWebsite(snapshot.microsite.socials.website || "");
      setVenuePhone(snapshot.microsite.socials.phone || "");
      if (snapshot.qrCard !== undefined) {
        setQrCard(snapshot.qrCard ?? null);
        setPerkTitle(snapshot.qrCard?.perkTitle || defaultPerkTitleRef.current || "");
        setPerkDescription(snapshot.qrCard?.perkDescription || "");
        setTermsText(snapshot.qrCard?.termsText || defaultPerkTermsRef.current || "");
      }
      setHasUnsavedChanges(false);
    },
    []
  );

  const loadMicrosite = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{
        googleReviewUrl: string | null;
        microsite: VenueMicrositeConfig;
        qrCard?: VenueQrCardSummary | null;
      }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/microsite`);

      setHeroUrlDraft("");
      setVoucherCode("");
      setCopiedUrl(false);
      applyServerSnapshot({
        googleReviewUrl: res.googleReviewUrl,
        microsite: res.microsite,
        qrCard: res.qrCard ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load venue microsite.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId, applyServerSnapshot]);

  useEffect(() => {
    if (!workspaceId) return;
    setTab(initialTab);
  }, [workspaceId, initialTab]);

  useEffect(() => {
    if (!workspaceId) return;
    loadMicrosite();
  }, [workspaceId, loadMicrosite]);

  useEffect(() => {
    if (!workspaceId || inline) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspaceId, inline]);

  if (!workspace) return null;

  const markDirty = () => {
    setHasUnsavedChanges(true);
  };

  const generateAiCopy = async (
    busyKey: string,
    payload: {
      kind: "tagline" | "dish_description" | "event_description" | "perk_description";
      title?: string;
      sectionTitle?: string;
      dateLabel?: string;
      draft?: string;
    },
    onText: (text: string) => void
  ) => {
    setAiBusyKey(busyKey);
    setError(null);
    try {
      const res = await sameOriginJson<{ text: string }>("/api/ai/venue-copy", {
        method: "POST",
        body: JSON.stringify({
          venueName: workspace.name,
          ...payload,
        }),
      });
      if (res.text) {
        onText(res.text);
        markDirty();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI write failed.");
    } finally {
      setAiBusyKey(null);
    }
  };

  const addMenuSection = () => {
    setMenuSections((prev) => [
      ...prev,
      {
        title: prev.length === 0 ? "Mains" : `Section ${prev.length + 1}`,
        items: [createBlankItem()],
      },
    ]);
    markDirty();
  };

  const removeMenuSection = (sIdx: number) => {
    setMenuSections((prev) => prev.filter((_, idx) => idx !== sIdx));
    markDirty();
  };

  const updateSectionTitle = (sIdx: number, title: string) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) => (idx === sIdx ? { ...sec, title } : sec))
    );
    markDirty();
  };

  const addMenuItem = (sIdx: number) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx ? { ...sec, items: [...sec.items, createBlankItem()] } : sec
      )
    );
    markDirty();
  };

  const removeMenuItem = (sIdx: number, iIdx: number) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? { ...sec, items: sec.items.filter((_, itemIndex) => itemIndex !== iIdx) }
          : sec
      )
    );
    markDirty();
  };

  const updateMenuItem = (sIdx: number, iIdx: number, patch: Partial<VenueMenuItem>) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? {
              ...sec,
              items: sec.items.map((item, itemIndex) =>
                itemIndex === iIdx ? { ...item, ...patch } : item
              ),
            }
          : sec
      )
    );
    markDirty();
  };

  const addEvent = () => {
    setEvents((prev) => [...prev, { title: "", dateLabel: "", description: "" }]);
    markDirty();
  };

  const removeEvent = (eIdx: number) => {
    setEvents((prev) => prev.filter((_, idx) => idx !== eIdx));
    markDirty();
  };

  const updateEvent = (eIdx: number, patch: Partial<VenueEventItem>) => {
    setEvents((prev) =>
      prev.map((ev, idx) => (idx === eIdx ? { ...ev, ...patch } : ev))
    );
    markDirty();
  };

  const persistMicrosite = async (
    overrides?: { heroImages?: string[]; menuSections?: VenueMenuSection[]; logoUrl?: string },
    opts?: { silent?: boolean; noticeMessage?: string }
  ): Promise<boolean> => {
    const nextHeroImages = (overrides?.heroImages ?? heroImages).slice(0, 5);
    const nextMenuSections = overrides?.menuSections ?? menuSections;
    const nextLogoUrl = (overrides?.logoUrl !== undefined ? overrides.logoUrl : logoUrl).trim() || null;

    const menuValidationError = findMenuValidationError(nextMenuSections);
    if (menuValidationError) {
      if (opts?.silent) {
        setHasUnsavedChanges(true);
        setNotice(`Photo uploaded — ${menuValidationError}`);
        return false;
      }
      setError(menuValidationError);
      setNotice(null);
      setTab("menu");
      return false;
    }

    setSaving(true);
    setError(null);
    if (!opts?.silent) {
      setNotice(null);
    }

    try {
      const vipPerk: {
        perkTitle?: string;
        perkDescription: string | null;
        termsText: string | null;
      } = {
        perkDescription: perkDescription.trim() || null,
        termsText: termsText.trim() || null,
      };
      if (perkTitle.trim()) {
        vipPerk.perkTitle = perkTitle.trim();
      }

      const saved = await sameOriginJson<{
        googleReviewUrl: string | null;
        microsite: VenueMicrositeConfig;
        qrCard?: VenueQrCardSummary | null;
      }>(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`, {
        method: "PATCH",
        body: JSON.stringify({
          googleReviewUrl: googleReviewUrl.trim() || null,
          vipPerk,
          microsite: {
            themePreset,
            logoUrl: nextLogoUrl,
            tagline: tagline.trim() || null,
            address: address.trim() || null,
            openingHours: openingHours.trim() || null,
            heroImages: nextHeroImages,
            menuSections: nextMenuSections,
            events,
            socials: {
              instagram: instagram.trim() || null,
              facebook: facebook.trim() || null,
              tiktok: tiktok.trim() || null,
              website: website.trim() || null,
              phone: venuePhone.trim() || null,
            },
          },
        }),
      });

      if (saved.microsite) {
        applyServerSnapshot({
          googleReviewUrl: saved.googleReviewUrl ?? (googleReviewUrl.trim() || null),
          microsite: saved.microsite,
          qrCard: saved.qrCard,
        });
      } else {
        if (saved.qrCard) setQrCard(saved.qrCard);
        setHasUnsavedChanges(false);
      }

      setNotice(
        opts?.noticeMessage ||
          "Saved. The uniform NFC/QR card for this venue now reflects the latest website."
      );
      await onSavedRef.current(workspaceName);
      return true;
    } catch (err) {
      if (opts?.silent) {
        setHasUnsavedChanges(true);
      }
      setError(err instanceof Error ? err.message : "Failed to save venue microsite.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleLogoFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadBusyKey("logo");
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadVenueImage(workspace.id, file);
      setLogoUrl(uploaded.url);
      setHasUnsavedChanges(true);
      await persistMicrosite(
        { logoUrl: uploaded.url },
        {
          silent: true,
          noticeMessage: uploaded.deduplicated
            ? "Restaurant logo reused from storage and saved."
            : "Restaurant logo uploaded and saved.",
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload restaurant logo.");
    } finally {
      setUploadBusyKey(null);
    }
  };

  const handleHeroFileUpload = async (file: File | undefined) => {
    if (!file) return;
    if (heroImages.length >= 5) {
      setError("You can add up to 5 hero slideshow photos.");
      return;
    }
    setUploadBusyKey("hero");
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadVenueImage(workspace.id, file);
      const nextHeroImages =
        heroImages.length >= 5 || heroImages.includes(uploaded.url)
          ? heroImages
          : [...heroImages, uploaded.url];
      setHeroImages(nextHeroImages);
      setHasUnsavedChanges(true);
      await persistMicrosite(
        { heroImages: nextHeroImages },
        {
          silent: true,
          noticeMessage: uploaded.deduplicated
            ? "Photo reused from storage (SHA-256 hash) and saved."
            : `Photo uploaded (${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB) and saved.`,
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload hero photo.");
    } finally {
      setUploadBusyKey(null);
    }
  };

  const handleAddHeroUrl = () => {
    const trimmed = heroUrlDraft.trim();
    if (!trimmed) return;
    if (heroImages.length >= 5) {
      setError("You can add up to 5 hero slideshow photos.");
      return;
    }
    if (!safeThumbSrc(trimmed)) {
      setError("Hero photo must be a valid https:// URL or uploaded photo.");
      return;
    }
    setHeroImages((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setHeroUrlDraft("");
    setError(null);
    markDirty();
  };

  const handleDishFileUpload = async (sIdx: number, iIdx: number, file: File | undefined) => {
    if (!file) return;
    const key = `dish:${sIdx}:${iIdx}`;
    setUploadBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadVenueImage(workspace.id, file);
      const nextSections = menuSections.map((sec, idx) =>
        idx === sIdx
          ? {
              ...sec,
              items: sec.items.map((item, itemIndex) =>
                itemIndex === iIdx ? { ...item, imageUrl: uploaded.url } : item
              ),
            }
          : sec
      );
      setMenuSections(nextSections);
      setHasUnsavedChanges(true);

      const targetItem = nextSections[sIdx]?.items[iIdx];
      if (targetItem && !targetItem.name.trim()) {
        setNotice("Photo uploaded — enter a dish name and click Save Changes.");
        return;
      }

      await persistMicrosite(
        { menuSections: nextSections },
        {
          silent: true,
          noticeMessage: uploaded.deduplicated
            ? "Dish photo reused from storage (SHA-256 match) and saved."
            : `Dish photo uploaded (${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB) and saved.`,
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload dish photo.");
    } finally {
      setUploadBusyKey(null);
    }
  };

  const handleRedeemVoucher = async () => {
    const code = voucherCode.trim();
    if (!code) return;
    setRedeeming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{ voucher?: { code?: string; title?: string } }>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/vouchers/${encodeURIComponent(code)}/redeem`,
        { method: "POST" }
      );
      setNotice(`Redeemed voucher ${res.voucher?.code || code}.`);
      setVoucherCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voucher redemption failed.");
    } finally {
      setRedeeming(false);
    }
  };

  const handleCopyQrUrl = async () => {
    if (!qrCard) return;
    try {
      await navigator.clipboard.writeText(qrCard.publicUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setError("Could not copy URL to clipboard.");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistMicrosite();
  };

  const innerCard = (
      <div
        className={
          inline
            ? "w-full rounded-2xl surface-card text-foreground flex flex-col overflow-hidden"
            : "w-full flex-1 min-h-0 flex flex-col overflow-hidden"
        }
      >
        {inline && (
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-4 shrink-0">
            <div>
              <h2 className="text-base font-semibold">Microsite &amp; Menu</h2>
              <p className="text-xs text-muted-foreground">{workspace.name}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} noValidate className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="sticky top-0 z-10 border-b border-border/60 bg-card/95 backdrop-blur px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="overflow-x-auto no-scrollbar max-w-full">
              <Tabs value={tab} onValueChange={(v) => setTab(v as VenueMicrositeTab)}>
                <TabsList className="h-8">
                  {TABS.map((t) => (
                    <TabsTrigger key={t.key} value={t.key} className="text-xs px-3">
                      {t.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              {hasUnsavedChanges && (
                <Badge
                  variant="outline"
                  className="rounded-full border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10.5px] font-medium"
                >
                  Unsaved changes
                </Badge>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={saving || loading}
                className={
                  hasUnsavedChanges
                    ? "btn-brand rounded-full font-semibold px-4"
                    : "rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
                }
              >
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </div>

          {(error || notice) && (
            <div className="shrink-0 space-y-2 border-b border-border/60 px-5 py-2.5">
              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300"
                >
                  {error}
                </div>
              )}
              {notice && (
                <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs">
                  {notice}
                </div>
              )}
            </div>
          )}

          <div className="p-5 flex flex-col gap-5 text-sm flex-1 min-h-0 overflow-y-auto">
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading...</p>
            ) : (
              <>
                {tab === "profile" && (
                  <div className="flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                      <Label className="text-xs font-semibold text-foreground">Theme</Label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {VENUE_THEME_LIST.map((preset) => {
                          const selected = themePreset === preset.id;
                          return (
                            <Button
                              key={preset.id}
                              type="button"
                              variant="outline"
                              onClick={() => {
                                setThemePreset(preset.id);
                                markDirty();
                              }}
                              className={`h-auto rounded-xl p-3 flex-col items-start gap-2 text-left ${
                                selected
                                  ? "border-primary ring-2 ring-primary/30"
                                  : ""
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-5 w-5 rounded-full border border-black/10 shrink-0"
                                  style={{ backgroundColor: preset.swatchBg }}
                                />
                                <span
                                  className="h-5 w-5 rounded-full shrink-0"
                                  style={{ background: preset.swatchAccent }}
                                />
                              </div>
                              <span className="text-[11px] font-semibold leading-tight">
                                {preset.label}
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label className="text-xs font-semibold text-foreground">Restaurant Logo</Label>
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-secondary/40 p-3">
                        {safeThumbSrc(logoUrl) ? (
                          <img
                            src={safeThumbSrc(logoUrl)!}
                            alt={`${workspace.name} logo preview`}
                            className="h-12 w-12 shrink-0 rounded-xl border border-border bg-card object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-foreground text-background text-sm font-bold">
                            {workspace.name.trim().slice(0, 2).toUpperCase() || "V"}
                          </div>
                        )}
                        <div className="flex-1 min-w-[180px] flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <Button
                              asChild
                              variant="outline"
                              size="xs"
                              disabled={uploadBusyKey === "logo"}
                            >
                              <label className="cursor-pointer">
                                <Upload className="h-3.5 w-3.5 text-primary" />
                                <span>{uploadBusyKey === "logo" ? "Uploading..." : "Upload Logo"}</span>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    handleLogoFileUpload(file);
                                  }}
                                />
                              </label>
                            </Button>
                            {logoUrl && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => {
                                  setLogoUrl("");
                                  markDirty();
                                }}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Remove</span>
                              </Button>
                            )}
                          </div>
                          <Input
                            type="url"
                            value={logoUrl}
                            onChange={(e) => {
                              setLogoUrl(e.target.value);
                              markDirty();
                            }}
                            placeholder="Or paste https:// logo URL"
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs text-muted-foreground">Tagline</Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={aiBusyKey === "tagline"}
                          onClick={() =>
                            generateAiCopy(
                              "tagline",
                              { kind: "tagline", draft: tagline },
                              setTagline
                            )
                          }
                        >
                          <Sparkles className="h-3 w-3 text-primary" />
                          <span>{aiBusyKey === "tagline" ? "Writing..." : "AI Write"}</span>
                        </Button>
                      </div>
                      <Input
                        type="text"
                        maxLength={160}
                        value={tagline}
                        onChange={(e) => {
                          setTagline(e.target.value);
                          markDirty();
                        }}
                        placeholder="Wood-fired grill & cocktails"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">Address</Label>
                        <Input
                          type="text"
                          maxLength={200}
                          value={address}
                          onChange={(e) => {
                            setAddress(e.target.value);
                            markDirty();
                          }}
                          placeholder="12 Sam Levy's Village, Borrowdale"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">Opening Hours</Label>
                        <Input
                          type="text"
                          maxLength={160}
                          value={openingHours}
                          onChange={(e) => {
                            setOpeningHours(e.target.value);
                            markDirty();
                          }}
                          placeholder="Tue–Sun · 11:00 – 22:00"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Google Review Link</Label>
                      <Input
                        type="url"
                        value={googleReviewUrl}
                        onChange={(e) => {
                          setGoogleReviewUrl(e.target.value);
                          markDirty();
                        }}
                        placeholder="https://g.page/r/..."
                      />
                    </div>

                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs text-muted-foreground">
                          Hero Photos ({heroImages.length}/5)
                        </Label>
                        <Button
                          asChild
                          variant="outline"
                          size="xs"
                          disabled={uploadBusyKey === "hero" || heroImages.length >= 5}
                        >
                          <label className="cursor-pointer">
                            <Upload className="h-3.5 w-3.5 text-primary" />
                            <span>{uploadBusyKey === "hero" ? "Uploading..." : "Upload"}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                handleHeroFileUpload(file);
                              }}
                            />
                          </label>
                        </Button>
                      </div>

                      {heroImages.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {heroImages.map((src, idx) => {
                            const thumb = safeThumbSrc(src);
                            return (
                              <div
                                key={`${src}-${idx}`}
                                className="relative aspect-[4/3] rounded-lg border border-border bg-muted overflow-hidden"
                              >
                                {thumb && (
                                  <img src={thumb} alt="" className="h-full w-full object-cover" />
                                )}
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="secondary"
                                  aria-label="Remove hero photo"
                                  onClick={() => {
                                    setHeroImages((prev) => prev.filter((_, i) => i !== idx));
                                    markDirty();
                                  }}
                                  className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/70 text-white hover:bg-black/85"
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <Input
                          type="url"
                          value={heroUrlDraft}
                          onChange={(e) => setHeroUrlDraft(e.target.value)}
                          placeholder="Or paste HTTPS image URL..."
                          className="flex-1 h-8 text-xs font-mono"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAddHeroUrl}
                          disabled={!heroUrlDraft.trim() || heroImages.length >= 5}
                          className="h-8 text-xs"
                        >
                          Add
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {tab === "menu" && (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {menuSections.length} sections
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addMenuSection}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Section</span>
                      </Button>
                    </div>

                    {menuSections.length === 0 ? (
                      <div className="rounded-lg border border-border/60 p-6 text-center text-xs text-muted-foreground">
                        No menu sections yet.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-4">
                        {menuSections.map((section, sIdx) => (
                          <div key={sIdx} className="rounded-lg border border-border/70 bg-background/40 p-4 flex flex-col gap-3">
                            <div className="flex items-center gap-2">
                              <Input
                                type="text"
                                maxLength={80}
                                value={section.title}
                                onChange={(e) => updateSectionTitle(sIdx, e.target.value)}
                                placeholder="Section title (e.g. Mains)"
                                className="flex-1 h-9 text-sm font-semibold"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => addMenuItem(sIdx)}
                              >
                                + Dish
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                onClick={() => removeMenuSection(sIdx)}
                                aria-label="Remove section"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>

                            <div className="flex flex-col gap-2.5">
                              {section.items.map((item, iIdx) => {
                                const thumb = safeThumbSrc(item.imageUrl);
                                const aiKey = `dish:${sIdx}:${iIdx}`;
                                const uploadKey = `dish:${sIdx}:${iIdx}`;
                                return (
                                  <div key={iIdx} className="rounded-lg border border-border/60 bg-card/60 p-3 flex flex-col gap-2.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px_100px_auto] gap-2">
                                      <Input
                                        type="text"
                                        maxLength={100}
                                        value={item.name}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { name: e.target.value })}
                                        placeholder="Dish name"
                                        className="h-8 text-xs font-medium"
                                      />
                                      <Input
                                        type="text"
                                        maxLength={32}
                                        value={item.price || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { price: e.target.value })}
                                        placeholder="$14.90"
                                        className="h-8 text-xs"
                                      />
                                      <Input
                                        type="text"
                                        maxLength={32}
                                        value={item.tag || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { tag: e.target.value })}
                                        placeholder="Tag"
                                        className="h-8 text-xs"
                                      />
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-sm"
                                        onClick={() => removeMenuItem(sIdx, iIdx)}
                                        aria-label="Remove item"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <div className="h-[30px] w-[40px] rounded border border-border bg-muted overflow-hidden shrink-0">
                                        {thumb && (
                                          <img
                                            src={thumb}
                                            alt=""
                                            className="h-full w-full object-cover"
                                          />
                                        )}
                                      </div>
                                      <Button
                                        asChild
                                        variant="outline"
                                        size="xs"
                                        disabled={uploadBusyKey === uploadKey}
                                        className="h-8"
                                      >
                                        <label className="cursor-pointer">
                                          <Upload className="h-3 w-3 text-primary" />
                                          <span>
                                            {uploadBusyKey === uploadKey ? "Uploading..." : "Upload"}
                                          </span>
                                          <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp"
                                            className="hidden"
                                            onChange={(e) => {
                                              const file = e.target.files?.[0];
                                              e.target.value = "";
                                              handleDishFileUpload(sIdx, iIdx, file);
                                            }}
                                          />
                                        </label>
                                      </Button>
                                      <Input
                                        type="text"
                                        value={item.imageUrl || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { imageUrl: e.target.value })}
                                        placeholder="Photo URL"
                                        className="flex-1 min-w-[160px] h-8 text-xs font-mono"
                                      />
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <Checkbox
                                          id={`slide-${sIdx}-${iIdx}`}
                                          checked={Boolean(item.featured)}
                                          onCheckedChange={(checked) =>
                                            updateMenuItem(sIdx, iIdx, { featured: checked === true })
                                          }
                                        />
                                        <Label
                                          htmlFor={`slide-${sIdx}-${iIdx}`}
                                          className="text-[11px] font-normal text-muted-foreground cursor-pointer"
                                        >
                                          Slideshow
                                        </Label>
                                      </div>
                                    </div>

                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <Label className="text-[11px] text-muted-foreground">Description</Label>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="xs"
                                          disabled={aiBusyKey === aiKey || !item.name.trim()}
                                          onClick={() =>
                                            generateAiCopy(
                                              aiKey,
                                              {
                                                kind: "dish_description",
                                                title: item.name,
                                                sectionTitle: section.title,
                                                draft: item.description || undefined,
                                              },
                                              (text) => updateMenuItem(sIdx, iIdx, { description: text })
                                            )
                                          }
                                          className="h-6 text-[10px]"
                                        >
                                          <Sparkles className="h-2.5 w-2.5 text-primary" />
                                          <span>{aiBusyKey === aiKey ? "Writing..." : "AI Write"}</span>
                                        </Button>
                                      </div>
                                      <Textarea
                                        rows={2}
                                        maxLength={400}
                                        value={item.description || ""}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, { description: e.target.value })
                                        }
                                        placeholder="Dish description..."
                                        className="text-xs"
                                      />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <Input
                                        type="text"
                                        value={(item.portions || []).join(", ")}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, {
                                            portions: splitCommaInputPreservingSpaces(e.target.value),
                                          })
                                        }
                                        placeholder="Portions (e.g. Regular, Large)"
                                        className="h-8 text-xs"
                                      />
                                      <Input
                                        type="text"
                                        value={(item.extras || []).join(", ")}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, {
                                            extras: splitCommaInputPreservingSpaces(e.target.value),
                                          })
                                        }
                                        placeholder="Extras (e.g. Avocado, Sauce)"
                                        className="h-8 text-xs"
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {tab === "events" && (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">{events.length} events</span>
                      <Button type="button" variant="outline" size="sm" onClick={addEvent}>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Event</span>
                      </Button>
                    </div>

                    {events.length === 0 ? (
                      <div className="rounded-lg border border-border/60 p-6 text-center text-xs text-muted-foreground">
                        No events yet.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {events.map((ev, eIdx) => {
                          const aiKey = `event:${eIdx}`;
                          return (
                            <div key={eIdx} className="rounded-lg border border-border/70 bg-background/40 p-4 flex flex-col gap-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-2">
                                <Input
                                  type="text"
                                  maxLength={120}
                                  value={ev.title}
                                  onChange={(e) => updateEvent(eIdx, { title: e.target.value })}
                                  placeholder="Event title"
                                  className="h-9 text-xs font-semibold"
                                />
                                <Input
                                  type="text"
                                  maxLength={80}
                                  value={ev.dateLabel || ""}
                                  onChange={(e) => updateEvent(eIdx, { dateLabel: e.target.value })}
                                  placeholder="Fri · 7:00 PM"
                                  className="h-9 text-xs"
                                />
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon-sm"
                                  onClick={() => removeEvent(eIdx)}
                                  aria-label="Remove event"
                                  className="h-9 w-9"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center justify-between gap-2">
                                  <Label className="text-[11px] text-muted-foreground">Description</Label>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    disabled={aiBusyKey === aiKey || !ev.title.trim()}
                                    onClick={() =>
                                      generateAiCopy(
                                        aiKey,
                                        {
                                          kind: "event_description",
                                          title: ev.title,
                                          dateLabel: ev.dateLabel || undefined,
                                          draft: ev.description || undefined,
                                        },
                                        (text) => updateEvent(eIdx, { description: text })
                                      )
                                    }
                                    className="h-6 text-[10px]"
                                  >
                                    <Sparkles className="h-2.5 w-2.5 text-primary" />
                                    <span>{aiBusyKey === aiKey ? "Writing..." : "AI Write"}</span>
                                  </Button>
                                </div>
                                <Textarea
                                  rows={2}
                                  maxLength={400}
                                  value={ev.description || ""}
                                  onChange={(e) => updateEvent(eIdx, { description: e.target.value })}
                                  placeholder="Event summary..."
                                  className="text-xs"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {tab === "socials" && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">Instagram</Label>
                        <Input
                          type="url"
                          value={instagram}
                          onChange={(e) => {
                            setInstagram(e.target.value);
                            markDirty();
                          }}
                          placeholder="https://instagram.com/..."
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">Facebook</Label>
                        <Input
                          type="url"
                          value={facebook}
                          onChange={(e) => {
                            setFacebook(e.target.value);
                            markDirty();
                          }}
                          placeholder="https://facebook.com/..."
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">TikTok</Label>
                        <Input
                          type="url"
                          value={tiktok}
                          onChange={(e) => {
                            setTiktok(e.target.value);
                            markDirty();
                          }}
                          placeholder="https://tiktok.com/@..."
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label className="text-xs text-muted-foreground">Website</Label>
                        <Input
                          type="url"
                          value={website}
                          onChange={(e) => {
                            setWebsite(e.target.value);
                            markDirty();
                          }}
                          placeholder="https://venue.co.zw"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5 sm:max-w-xs">
                      <Label className="text-xs text-muted-foreground">Phone</Label>
                      <Input
                        type="tel"
                        value={venuePhone}
                        onChange={(e) => {
                          setVenuePhone(e.target.value);
                          markDirty();
                        }}
                        placeholder="+263 77 123 4567"
                      />
                    </div>
                  </div>
                )}

                {tab === "vip_qr" && (
                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
                    <div className="flex flex-col gap-5 min-w-0">
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-1.5">
                          <Label className="text-xs text-muted-foreground">VIP Perk Title</Label>
                          <Input
                            type="text"
                            maxLength={160}
                            value={perkTitle}
                            onChange={(e) => {
                              setPerkTitle(e.target.value);
                              markDirty();
                            }}
                            placeholder="10% off next visit"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <Label className="text-xs text-muted-foreground">Perk Description</Label>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={aiBusyKey !== null || !perkTitle.trim()}
                              onClick={() =>
                                generateAiCopy(
                                  "vip-perk-description",
                                  {
                                    kind: "perk_description",
                                    title: perkTitle.trim(),
                                    draft: perkDescription.trim() || undefined,
                                  },
                                  (text) => setPerkDescription(text)
                                )
                              }
                              className="h-6 text-[10px]"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-primary" />
                              <span>
                                {aiBusyKey === "vip-perk-description" ? "Writing..." : "AI Write"}
                              </span>
                            </Button>
                          </div>
                          <Input
                            type="text"
                            maxLength={1000}
                            value={perkDescription}
                            onChange={(e) => {
                              setPerkDescription(e.target.value);
                              markDirty();
                            }}
                            placeholder="Exclusive offers & birthday treats."
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <Label className="text-xs text-muted-foreground">Terms</Label>
                          <Input
                            type="text"
                            maxLength={1000}
                            value={termsText}
                            onChange={(e) => {
                              setTermsText(e.target.value);
                              markDirty();
                            }}
                            placeholder="Valid dine-in only. One per guest."
                          />
                        </div>
                      </div>

                      {qrCard && (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Scans: {qrCard.scanCount} · VIPs: {qrCard.subscribersCount} · Vouchers:{" "}
                          {qrCard.vouchersCount}
                        </p>
                      )}

                      <Separator />

                      <div className="flex flex-col gap-2">
                        <Label className="text-xs text-muted-foreground">Redeem Voucher</Label>
                        <div className="flex items-center gap-2">
                          <Input
                            type="text"
                            value={voucherCode}
                            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleRedeemVoucher();
                              }
                            }}
                            placeholder="VIP-XXXXXX"
                            className="flex-1 min-w-0 font-mono uppercase"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={redeeming || !voucherCode.trim()}
                            onClick={handleRedeemVoucher}
                          >
                            {redeeming ? "Redeeming..." : "Redeem"}
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="lg:sticky lg:top-0">
                      <QrPrintPreview
                        workspaceName={workspace.name}
                        workspaceSlug={workspace.slug}
                        card={
                          qrCard
                            ? {
                                code: qrCard.code,
                                label: workspace.name,
                                perkTitle: perkTitle.trim() || qrCard.perkTitle,
                                publicUrl: qrCard.publicUrl,
                              }
                            : null
                        }
                        onCopyUrl={qrCard ? handleCopyQrUrl : undefined}
                        copied={copiedUrl}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <Separator />

          <div className="flex items-center justify-end gap-2 px-5 py-3.5 shrink-0">
            {!inline && (
              <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-full">
                Close
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={saving || loading}
              className={
                hasUnsavedChanges
                  ? "btn-brand rounded-full font-semibold px-4"
                  : "rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
              }
            >
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </div>
  );

  if (inline) return innerCard;

  return (
    <Dialog open={true} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-4xl rounded-2xl max-h-[90vh] p-0 gap-0 overflow-hidden flex flex-col">
        <DialogHeader className="px-5 py-4 border-b border-border/60 shrink-0">
          <DialogTitle className="text-base font-semibold">
            {workspace.name}
          </DialogTitle>
        </DialogHeader>
        {innerCard}
      </DialogContent>
    </Dialog>
  );
}
