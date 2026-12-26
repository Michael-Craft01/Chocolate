"use client";

import React, { useCallback, useEffect, useState } from "react";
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

export function VenueMicrositeModal({
  workspace,
  initialTab = "profile",
  inline = false,
  onClose,
  onSaved,
}: Props) {
  const [tab, setTab] = useState<VenueMicrositeTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiBusyKey, setAiBusyKey] = useState<string | null>(null);
  const [uploadBusyKey, setUploadBusyKey] = useState<string | null>(null);
  const [heroUrlDraft, setHeroUrlDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [themePreset, setThemePreset] = useState<VenueThemePreset>("crisp_orange");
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

  const loadMicrosite = useCallback(async () => {
    if (!workspace) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{
        googleReviewUrl: string | null;
        microsite: VenueMicrositeConfig;
        qrCard?: VenueQrCardSummary | null;
      }>(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`);

      setThemePreset(res.microsite.themePreset || "crisp_orange");
      setGoogleReviewUrl(res.googleReviewUrl || "");
      setTagline(res.microsite.tagline || "");
      setAddress(res.microsite.address || "");
      setOpeningHours(res.microsite.openingHours || "");
      setHeroImages(res.microsite.heroImages || []);
      setHeroUrlDraft("");
      setMenuSections(res.microsite.menuSections || []);
      setEvents(res.microsite.events || []);
      setInstagram(res.microsite.socials.instagram || "");
      setFacebook(res.microsite.socials.facebook || "");
      setTiktok(res.microsite.socials.tiktok || "");
      setWebsite(res.microsite.socials.website || "");
      setVenuePhone(res.microsite.socials.phone || "");
      setQrCard(res.qrCard ?? null);
      setPerkTitle(res.qrCard?.perkTitle || workspace.defaultPerkTitle || "");
      setPerkDescription(res.qrCard?.perkDescription || "");
      setTermsText(res.qrCard?.termsText || workspace.defaultPerkTerms || "");
      setVoucherCode("");
      setCopiedUrl(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load venue microsite.");
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    if (!workspace) return;
    setTab(initialTab);
    loadMicrosite();
    if (inline) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, initialTab, inline, loadMicrosite, onClose]);

  if (!workspace) return null;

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
      if (res.text) onText(res.text);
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
  };

  const removeMenuSection = (sIdx: number) => {
    setMenuSections((prev) => prev.filter((_, idx) => idx !== sIdx));
  };

  const updateSectionTitle = (sIdx: number, title: string) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) => (idx === sIdx ? { ...sec, title } : sec))
    );
  };

  const addMenuItem = (sIdx: number) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx ? { ...sec, items: [...sec.items, createBlankItem()] } : sec
      )
    );
  };

  const removeMenuItem = (sIdx: number, iIdx: number) => {
    setMenuSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? { ...sec, items: sec.items.filter((_, itemIndex) => itemIndex !== iIdx) }
          : sec
      )
    );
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
  };

  const addEvent = () => {
    setEvents((prev) => [...prev, { title: "", dateLabel: "", description: "" }]);
  };

  const removeEvent = (eIdx: number) => {
    setEvents((prev) => prev.filter((_, idx) => idx !== eIdx));
  };

  const updateEvent = (eIdx: number, patch: Partial<VenueEventItem>) => {
    setEvents((prev) =>
      prev.map((ev, idx) => (idx === eIdx ? { ...ev, ...patch } : ev))
    );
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
      setHeroImages((prev) => (prev.length >= 5 || prev.includes(uploaded.url) ? prev : [...prev, uploaded.url]));
      setNotice(
        uploaded.deduplicated
          ? "Photo already stored (deduplicated by SHA-256 hash) and linked."
          : `Photo uploaded (${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB). Remember to click Save Website.`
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
  };

  const handleDishFileUpload = async (sIdx: number, iIdx: number, file: File | undefined) => {
    if (!file) return;
    const key = `dish:${sIdx}:${iIdx}`;
    setUploadBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadVenueImage(workspace.id, file);
      updateMenuItem(sIdx, iIdx, { imageUrl: uploaded.url });
      setNotice(
        uploaded.deduplicated
          ? "Dish photo reused from storage (SHA-256 match). Click Save Website to apply."
          : `Dish photo uploaded (${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB). Click Save Website to apply.`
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
    setSaving(true);
    setError(null);
    setNotice(null);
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

      const saved = await sameOriginJson<{ qrCard?: VenueQrCardSummary | null }>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`,
        {
          method: "PATCH",
          body: JSON.stringify({
            googleReviewUrl: googleReviewUrl.trim() || null,
            vipPerk,
            microsite: {
              themePreset,
              tagline: tagline.trim() || null,
              address: address.trim() || null,
              openingHours: openingHours.trim() || null,
              heroImages: heroImages.slice(0, 5),
              menuSections,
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
        }
      );
      if (saved.qrCard) setQrCard(saved.qrCard);
      setNotice("Saved. The uniform NFC/QR card for this venue now reflects the latest website.");
      await onSaved(workspace.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save venue microsite.");
    } finally {
      setSaving(false);
    }
  };

  const innerCard = (
      <div
        className={
          inline
            ? "w-full rounded-lg border border-border bg-card text-foreground flex flex-col overflow-hidden"
            : "w-full max-w-4xl rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        }
        onClick={inline ? undefined : (e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
          <div>
            <h2 className="text-base font-bold">
              {inline ? "Microsite & Menu Editor" : "Venue Website Portal"}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">{workspace.name}</p>
          </div>
          {!inline && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 border-b border-border px-5 py-2 overflow-x-auto shrink-0 bg-muted/30">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`h-8 px-3 rounded-md text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                  active
                    ? "btn-brand"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {(error || notice) && (
          <div className="shrink-0 space-y-2 border-b border-border bg-card px-5 py-2.5">
            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500"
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

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-5 space-y-5 text-sm flex-1">
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading venue website...</p>
            ) : (
              <>
                {tab === "profile" && (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-foreground block">
                        Website Theme
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {VENUE_THEME_LIST.map((preset) => {
                          const selected = themePreset === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setThemePreset(preset.id)}
                              className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                                selected
                                  ? "border-primary ring-2 ring-primary/30"
                                  : "border-border hover:border-foreground/30"
                              }`}
                            >
                              <div className="flex items-center gap-2 mb-2">
                                <span
                                  className="h-5 w-5 rounded-full border border-black/10 shrink-0"
                                  style={{ backgroundColor: preset.swatchBg }}
                                />
                                <span
                                  className="h-5 w-5 rounded-full shrink-0"
                                  style={{ background: preset.swatchAccent }}
                                />
                              </div>
                              <span className="text-[11px] font-semibold block leading-tight">
                                {preset.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Tagline
                        </span>
                        <button
                          type="button"
                          disabled={aiBusyKey === "tagline"}
                          onClick={() =>
                            generateAiCopy(
                              "tagline",
                              { kind: "tagline", draft: tagline },
                              setTagline
                            )
                          }
                          className="h-7 px-2.5 rounded-md border border-border bg-background hover:bg-accent text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3 text-primary" />
                          <span>{aiBusyKey === "tagline" ? "Writing..." : "AI Write"}</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={160}
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        placeholder="Wood-fired grill & cocktails in the heart of Harare"
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">Address</span>
                        <input
                          type="text"
                          maxLength={200}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="12 Sam Levy's Village, Borrowdale"
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">Opening Hours</span>
                        <input
                          type="text"
                          maxLength={160}
                          value={openingHours}
                          onChange={(e) => setOpeningHours(e.target.value)}
                          placeholder="Tue–Sun · 11:00 – 22:00"
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="text-xs font-medium text-muted-foreground block">
                        Google Review Link (HTTPS)
                      </span>
                      <input
                        type="url"
                        value={googleReviewUrl}
                        onChange={(e) => setGoogleReviewUrl(e.target.value)}
                        placeholder="https://g.page/r/..."
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      />
                    </label>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Hero Slideshow Photos ({heroImages.length}/5)
                        </span>
                        <label
                          className={`h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            uploadBusyKey === "hero" || heroImages.length >= 5
                              ? "opacity-50 pointer-events-none"
                              : ""
                          }`}
                        >
                          <Upload className="h-3.5 w-3.5 text-primary" />
                          <span>{uploadBusyKey === "hero" ? "Uploading..." : "Upload Hero Photo"}</span>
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
                                <button
                                  type="button"
                                  aria-label="Remove hero photo"
                                  onClick={() =>
                                    setHeroImages((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={heroUrlDraft}
                          onChange={(e) => setHeroUrlDraft(e.target.value)}
                          placeholder="Or paste HTTPS image URL..."
                          className="flex-1 h-8 rounded-md border border-input bg-background px-2.5 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleAddHeroUrl}
                          disabled={!heroUrlDraft.trim() || heroImages.length >= 5}
                          className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium disabled:opacity-50 cursor-pointer"
                        >
                          Add URL
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {tab === "menu" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Every dish gets its own detail page. Add photo URLs for a uniform 2-column grid.
                      </p>
                      <button
                        type="button"
                        onClick={addMenuSection}
                        className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Section</span>
                      </button>
                    </div>

                    {menuSections.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                        No menu sections yet.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {menuSections.map((section, sIdx) => (
                          <div key={sIdx} className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={80}
                                value={section.title}
                                onChange={(e) => updateSectionTitle(sIdx, e.target.value)}
                                placeholder="Section title (e.g. Mains)"
                                className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm font-semibold"
                              />
                              <button
                                type="button"
                                onClick={() => addMenuItem(sIdx)}
                                className="h-9 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-semibold shrink-0 cursor-pointer"
                              >
                                + Dish
                              </button>
                              <button
                                type="button"
                                onClick={() => removeMenuSection(sIdx)}
                                aria-label="Remove section"
                                className="h-9 w-9 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="space-y-2.5">
                              {section.items.map((item, iIdx) => {
                                const thumb = safeThumbSrc(item.imageUrl);
                                const aiKey = `dish:${sIdx}:${iIdx}`;
                                const uploadKey = `dish:${sIdx}:${iIdx}`;
                                return (
                                  <div key={iIdx} className="rounded-lg border border-border bg-background p-3 space-y-2.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px_100px_auto] gap-2">
                                      <input
                                        type="text"
                                        maxLength={100}
                                        value={item.name}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { name: e.target.value })}
                                        placeholder="Dish name"
                                        className="h-8 rounded border border-input bg-background px-2.5 text-xs font-medium"
                                      />
                                      <input
                                        type="text"
                                        maxLength={32}
                                        value={item.price || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { price: e.target.value })}
                                        placeholder="$14.90"
                                        className="h-8 rounded border border-input bg-background px-2.5 text-xs"
                                      />
                                      <input
                                        type="text"
                                        maxLength={32}
                                        value={item.tag || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { tag: e.target.value })}
                                        placeholder="Tag (Popular)"
                                        className="h-8 rounded border border-input bg-background px-2.5 text-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => removeMenuItem(sIdx, iIdx)}
                                        aria-label="Remove item"
                                        className="h-8 w-8 rounded border border-border hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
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
                                      <label
                                        className={`h-8 px-2.5 rounded border border-border bg-background hover:bg-accent text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                                          uploadBusyKey === uploadKey
                                            ? "opacity-50 pointer-events-none"
                                            : ""
                                        }`}
                                      >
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
                                      <input
                                        type="text"
                                        value={item.imageUrl || ""}
                                        onChange={(e) => updateMenuItem(sIdx, iIdx, { imageUrl: e.target.value })}
                                        placeholder="Photo URL or uploaded hash path"
                                        className="flex-1 min-w-[160px] h-8 rounded border border-input bg-background px-2.5 text-xs font-mono"
                                      />
                                      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground shrink-0 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(item.featured)}
                                          onChange={(e) =>
                                            updateMenuItem(sIdx, iIdx, { featured: e.target.checked })
                                          }
                                        />
                                        <span>Slideshow</span>
                                      </label>
                                    </div>

                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] text-muted-foreground">Description</span>
                                        <button
                                          type="button"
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
                                          className="h-6 px-2 rounded border border-border bg-background hover:bg-accent text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                        >
                                          <Sparkles className="h-2.5 w-2.5 text-primary" />
                                          <span>{aiBusyKey === aiKey ? "Writing..." : "AI Write"}</span>
                                        </button>
                                      </div>
                                      <textarea
                                        rows={2}
                                        maxLength={400}
                                        value={item.description || ""}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, { description: e.target.value })
                                        }
                                        placeholder="Fresh herbs, flame-grilled chicken, seasonal vegetables."
                                        className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                                      />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <input
                                        type="text"
                                        value={(item.portions || []).join(", ")}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, {
                                            portions: e.target.value.split(",").map((s) => s.trim()),
                                          })
                                        }
                                        placeholder="Portions (e.g. Regular, Large)"
                                        className="h-8 rounded border border-input bg-background px-2.5 text-xs"
                                      />
                                      <input
                                        type="text"
                                        value={(item.extras || []).join(", ")}
                                        onChange={(e) =>
                                          updateMenuItem(sIdx, iIdx, {
                                            extras: e.target.value.split(",").map((s) => s.trim()),
                                          })
                                        }
                                        placeholder="Extras (e.g. Extra sauce, Avocado)"
                                        className="h-8 rounded border border-input bg-background px-2.5 text-xs"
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
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Live music, weekend specials, or news.
                      </p>
                      <button
                        type="button"
                        onClick={addEvent}
                        className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Event</span>
                      </button>
                    </div>

                    {events.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                        No events yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {events.map((ev, eIdx) => {
                          const aiKey = `event:${eIdx}`;
                          return (
                            <div key={eIdx} className="rounded-lg border border-border bg-muted/20 p-4 space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-2">
                                <input
                                  type="text"
                                  maxLength={120}
                                  value={ev.title}
                                  onChange={(e) => updateEvent(eIdx, { title: e.target.value })}
                                  placeholder="Event or news title"
                                  className="h-9 rounded-md border border-input bg-background px-3 text-xs font-semibold"
                                />
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={ev.dateLabel || ""}
                                  onChange={(e) => updateEvent(eIdx, { dateLabel: e.target.value })}
                                  placeholder="Fri · 7:00 PM"
                                  className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeEvent(eIdx)}
                                  aria-label="Remove event"
                                  className="h-9 w-9 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-muted-foreground">Description</span>
                                  <button
                                    type="button"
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
                                    className="h-6 px-2 rounded border border-border bg-background hover:bg-accent text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Sparkles className="h-2.5 w-2.5 text-primary" />
                                    <span>{aiBusyKey === aiKey ? "Writing..." : "AI Write"}</span>
                                  </button>
                                </div>
                                <textarea
                                  rows={2}
                                  maxLength={400}
                                  value={ev.description || ""}
                                  onChange={(e) => updateEvent(eIdx, { description: e.target.value })}
                                  placeholder="Short event summary..."
                                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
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
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">
                          Instagram URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          value={instagram}
                          onChange={(e) => setInstagram(e.target.value)}
                          placeholder="https://instagram.com/..."
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">
                          Facebook URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          value={facebook}
                          onChange={(e) => setFacebook(e.target.value)}
                          placeholder="https://facebook.com/..."
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">
                          TikTok URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          value={tiktok}
                          onChange={(e) => setTiktok(e.target.value)}
                          placeholder="https://tiktok.com/@..."
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-xs font-medium text-muted-foreground block">
                          Website URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          value={website}
                          onChange={(e) => setWebsite(e.target.value)}
                          placeholder="https://venue.co.zw"
                          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block sm:max-w-xs">
                      <span className="text-xs font-medium text-muted-foreground block">
                        Venue Phone (optional)
                      </span>
                      <input
                        type="tel"
                        value={venuePhone}
                        onChange={(e) => setVenuePhone(e.target.value)}
                        placeholder="+263 77 123 4567"
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      />
                    </label>
                  </div>
                )}

                {tab === "vip_qr" && (
                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
                    <div className="space-y-5 min-w-0">
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-foreground">
                          Uniform NFC / QR Card &amp; VIP Perk
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          One QR code serves every table at this venue and pulls all details
                          automatically from this microsite.
                        </p>
                      </div>

                      <div className="space-y-3">
                        <label className="space-y-1 block">
                          <span className="text-xs font-medium text-muted-foreground block">
                            VIP Perk Title
                          </span>
                          <input
                            type="text"
                            maxLength={160}
                            value={perkTitle}
                            onChange={(e) => setPerkTitle(e.target.value)}
                            placeholder="10% off next visit"
                            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                          />
                        </label>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">
                              Perk Description
                            </span>
                            <button
                              type="button"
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
                              className="h-6 px-2 rounded border border-border bg-background hover:bg-accent text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-primary" />
                              <span>
                                {aiBusyKey === "vip-perk-description" ? "Writing..." : "AI Write"}
                              </span>
                            </button>
                          </div>
                          <input
                            type="text"
                            maxLength={1000}
                            value={perkDescription}
                            onChange={(e) => setPerkDescription(e.target.value)}
                            placeholder="Join our VIP Club for exclusive offers, priority updates, and birthday treats."
                            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                          />
                        </div>

                        <label className="space-y-1 block">
                          <span className="text-xs font-medium text-muted-foreground block">
                            Terms &amp; Conditions{" "}
                            <span className="font-normal opacity-80">(optional)</span>
                          </span>
                          <input
                            type="text"
                            maxLength={1000}
                            value={termsText}
                            onChange={(e) => setTermsText(e.target.value)}
                            placeholder="Valid dine-in only. One per guest."
                            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                          />
                        </label>
                      </div>

                      {qrCard && (
                        <p className="text-xs text-muted-foreground tabular-nums border-t border-border pt-3">
                          Scans: {qrCard.scanCount} · VIP Subscribers: {qrCard.subscribersCount} ·
                          Vouchers: {qrCard.vouchersCount}
                        </p>
                      )}

                      <div className="border-t border-border pt-4 space-y-2">
                        <span className="text-xs font-medium text-muted-foreground block">
                          Redeem Single-Use Voucher Code
                        </span>
                        <div className="flex items-center gap-2">
                          <input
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
                            className="flex-1 min-w-0 h-9 rounded-md border border-input bg-background px-3 text-sm font-mono uppercase"
                          />
                          <button
                            type="button"
                            disabled={redeeming || !voucherCode.trim()}
                            onClick={handleRedeemVoucher}
                            className="h-9 px-4 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium disabled:opacity-50 cursor-pointer shrink-0"
                          >
                            {redeeming ? "Redeeming..." : "Redeem"}
                          </button>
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

          <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5 shrink-0 bg-card">
            {!inline && (
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3 rounded-md border border-border text-xs font-medium hover:bg-accent cursor-pointer"
              >
                Close
              </button>
            )}
            <button
              type="submit"
              disabled={saving || loading}
              className="btn-brand h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving..." : "Save Website"}
            </button>
          </div>
        </form>
      </div>
  );

  if (inline) return innerCard;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Venue Microsite Portal"
      onClick={onClose}
    >
      {innerCard}
    </div>
  );
}
