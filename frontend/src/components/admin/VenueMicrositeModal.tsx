"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X, Plus, Trash2 } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import type {
  VenueEventItem,
  VenueMenuItem,
  VenueMenuSection,
  VenueMicrositeConfig,
} from "@/lib/server/microsite";
import type { WorkspaceRow } from "./types";

interface Props {
  workspace: WorkspaceRow | null;
  onClose: () => void;
  onSaved: (workspaceName: string) => Promise<void> | void;
}

type TabKey = "profile" | "menu" | "events" | "socials";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "profile", label: "Profile & Reviews" },
  { key: "menu", label: "Menu" },
  { key: "events", label: "Events & News" },
  { key: "socials", label: "Socials & Contact" },
];

export function VenueMicrositeModal({ workspace, onClose, onSaved }: Props) {
  const [tab, setTab] = useState<TabKey>("profile");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [googleReviewUrl, setGoogleReviewUrl] = useState("");
  const [tagline, setTagline] = useState("");
  const [address, setAddress] = useState("");
  const [openingHours, setOpeningHours] = useState("");
  const [menuSections, setMenuSections] = useState<VenueMenuSection[]>([]);
  const [events, setEvents] = useState<VenueEventItem[]>([]);
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [tiktok, setTiktok] = useState("");
  const [website, setWebsite] = useState("");
  const [venuePhone, setVenuePhone] = useState("");

  const loadMicrosite = useCallback(async () => {
    if (!workspace) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{
        googleReviewUrl: string | null;
        microsite: VenueMicrositeConfig;
      }>(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`);

      setGoogleReviewUrl(res.googleReviewUrl || "");
      setTagline(res.microsite.tagline || "");
      setAddress(res.microsite.address || "");
      setOpeningHours(res.microsite.openingHours || "");
      setMenuSections(res.microsite.menuSections || []);
      setEvents(res.microsite.events || []);
      setInstagram(res.microsite.socials.instagram || "");
      setFacebook(res.microsite.socials.facebook || "");
      setTiktok(res.microsite.socials.tiktok || "");
      setWebsite(res.microsite.socials.website || "");
      setVenuePhone(res.microsite.socials.phone || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load venue microsite.");
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    if (!workspace) return;
    setTab("profile");
    loadMicrosite();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, loadMicrosite, onClose]);

  if (!workspace) return null;

  const addMenuSection = () => {
    setMenuSections((prev) => [
      ...prev,
      {
        title: prev.length === 0 ? "Mains" : `Section ${prev.length + 1}`,
        items: [{ name: "", description: "", price: "", tag: "" }],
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
        idx === sIdx
          ? {
              ...sec,
              items: [...sec.items, { name: "", description: "", price: "", tag: "" }],
            }
          : sec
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await sameOriginJson(`/api/workspaces/${encodeURIComponent(workspace.id)}/microsite`, {
        method: "PATCH",
        body: JSON.stringify({
          googleReviewUrl: googleReviewUrl.trim() || null,
          microsite: {
            tagline: tagline.trim() || null,
            address: address.trim() || null,
            openingHours: openingHours.trim() || null,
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
      });
      setNotice("Venue microsite saved. All NFC/QR cards for this workspace now show the updated website.");
      await onSaved(workspace.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save venue microsite.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Venue Microsite Portal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold">Venue Microsite Portal</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {workspace.name} — powers every NFC/QR tap website for this venue.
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

        <div className="flex items-center gap-1 border-b border-border px-5 py-2 overflow-x-auto shrink-0 bg-muted/30">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`h-8 px-3 rounded-md text-xs font-medium shrink-0 transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-5 space-y-4 text-sm flex-1">
            {error && (
              <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs">
                {notice}
              </div>
            )}

            {loading ? (
              <p className="text-xs text-muted-foreground">Loading venue microsite...</p>
            ) : (
              <>
                {tab === "profile" && (
                  <div className="space-y-4">
                    <label className="space-y-1 block">
                      <span className="text-xs font-medium text-muted-foreground block">
                        Tagline / Short Intro
                      </span>
                      <input
                        type="text"
                        maxLength={160}
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        placeholder="Wood-fired grill & cocktails in the heart of Harare"
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                      />
                    </label>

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
                  </div>
                )}

                {tab === "menu" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Add sections like Starters, Mains, Grills, or Drinks. Guests can also tap menu items to fill their Top 3 Favourite Dishes.
                      </p>
                      <button
                        type="button"
                        onClick={addMenuSection}
                        className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Section</span>
                      </button>
                    </div>

                    {menuSections.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                        No menu sections yet. Click &ldquo;Add Section&rdquo; to build this venue&apos;s digital menu.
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
                                className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm font-medium"
                              />
                              <button
                                type="button"
                                onClick={() => addMenuItem(sIdx)}
                                className="h-9 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium shrink-0 cursor-pointer"
                              >
                                + Item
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

                            <div className="space-y-2">
                              {section.items.map((item, iIdx) => (
                                <div key={iIdx} className="rounded-md border border-border bg-background p-3 space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px_110px_auto] gap-2">
                                    <input
                                      type="text"
                                      maxLength={100}
                                      value={item.name}
                                      onChange={(e) => updateMenuItem(sIdx, iIdx, { name: e.target.value })}
                                      placeholder="Dish name"
                                      className="h-8 rounded border border-input bg-background px-2.5 text-xs"
                                    />
                                    <input
                                      type="text"
                                      maxLength={32}
                                      value={item.price || ""}
                                      onChange={(e) => updateMenuItem(sIdx, iIdx, { price: e.target.value })}
                                      placeholder="$14.00"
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
                                  <input
                                    type="text"
                                    maxLength={300}
                                    value={item.description || ""}
                                    onChange={(e) =>
                                      updateMenuItem(sIdx, iIdx, { description: e.target.value })
                                    }
                                    placeholder="Short description (optional)"
                                    className="w-full h-8 rounded border border-input bg-background px-2.5 text-xs"
                                  />
                                </div>
                              ))}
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
                        Highlight live music, weekend specials, or news directly on the tap page.
                      </p>
                      <button
                        type="button"
                        onClick={addEvent}
                        className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Event</span>
                      </button>
                    </div>

                    {events.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                        No upcoming events or news yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {events.map((ev, eIdx) => (
                          <div key={eIdx} className="rounded-lg border border-border bg-muted/20 p-4 space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-2">
                              <input
                                type="text"
                                maxLength={120}
                                value={ev.title}
                                onChange={(e) => updateEvent(eIdx, { title: e.target.value })}
                                placeholder="Event or news title"
                                className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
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
                            <textarea
                              rows={2}
                              maxLength={400}
                              value={ev.description || ""}
                              onChange={(e) => updateEvent(eIdx, { description: e.target.value })}
                              placeholder="Short description (optional)"
                              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                            />
                          </div>
                        ))}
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
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5 shrink-0 bg-card">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-md border border-border text-xs font-medium hover:bg-accent cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving || loading}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving..." : "Save Microsite"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
