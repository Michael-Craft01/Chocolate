"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X, Copy, Check, Sparkles } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import { QrPrintPreview } from "./QrPrintPreview";
import type { QrCodeRow, WorkspaceRow } from "./types";

interface Props {
  workspace: WorkspaceRow | null;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

export function QrCardsModal({ workspace, onClose, onChanged }: Props) {
  const [cards, setCards] = useState<QrCodeRow[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [perkTitle, setPerkTitle] = useState("");
  const [perkDescription, setPerkDescription] = useState("");
  const [termsText, setTermsText] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCards = useCallback(
    async (preferCardId?: string) => {
      if (!workspace) return;
      setLoading(true);
      setError(null);
      try {
        const data = await sameOriginJson<QrCodeRow[]>(
          `/api/workspaces/${encodeURIComponent(workspace.id)}/qr-codes`
        );
        setCards(data);
        setSelectedCardId((prev) => {
          if (preferCardId && data.some((c) => c.id === preferCardId)) return preferCardId;
          if (prev && data.some((c) => c.id === prev)) return prev;
          return data[0]?.id ?? null;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load NFC/QR cards.");
      } finally {
        setLoading(false);
      }
    },
    [workspace]
  );

  useEffect(() => {
    if (!workspace) return;
    setPerkTitle(workspace.defaultPerkTitle || "");
    setTermsText(workspace.defaultPerkTerms || "");
    setPerkDescription("");
    setCustomCode("");
    setSelectedCardId(null);
    setNotice(null);
    setError(null);
    loadCards();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, loadCards, onClose]);

  if (!workspace) return null;

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? cards[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, string | null> = {
        label: label.trim(),
        perkTitle: perkTitle.trim(),
        perkDescription: perkDescription.trim() || null,
        termsText: termsText.trim() || null,
      };
      if (customCode.trim()) {
        payload.code = customCode.trim().toLowerCase();
      }
      const created = await sameOriginJson<{ id?: string }>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/qr-codes`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      setLabel("");
      setPerkDescription("");
      setCustomCode("");
      setNotice("Card created.");
      await loadCards(created?.id);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create card.");
    } finally {
      setCreating(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherCode.trim()) return;
    setRedeeming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sameOriginJson<{ voucher?: { code?: string; title?: string } }>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/vouchers/${encodeURIComponent(voucherCode.trim())}/redeem`,
        { method: "POST" }
      );
      setNotice(`Redeemed voucher ${res.voucher?.code || voucherCode.trim()}.`);
      setVoucherCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voucher redemption failed.");
    } finally {
      setRedeeming(false);
    }
  };

  const handleAiPerkDescription = async () => {
    if (!perkTitle.trim()) {
      setError("Enter a VIP Perk Title first so AI can write the description.");
      return;
    }
    setAiBusy(true);
    setError(null);
    try {
      const res = await sameOriginJson<{ text: string }>("/api/ai/venue-copy", {
        method: "POST",
        body: JSON.stringify({
          kind: "perk_description",
          venueName: workspace.name,
          title: perkTitle.trim(),
          draft: perkDescription.trim() || undefined,
        }),
      });
      if (res.text) setPerkDescription(res.text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI write failed.");
    } finally {
      setAiBusy(false);
    }
  };

  const handleCopy = async (card: QrCodeRow) => {
    try {
      await navigator.clipboard.writeText(card.publicUrl);
      setCopiedId(card.id);
      setTimeout(() => setCopiedId((prev) => (prev === card.id ? null : prev)), 1800);
    } catch {
      setError("Could not copy URL to clipboard.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="NFC and QR Cards"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
          <div>
            <h2 className="text-base font-bold">NFC / QR VIP Cards</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {workspace.name} ·{" "}
              {workspace.googleReviewUrl
                ? "Google Review link configured"
                : "No Google Review link set"}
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

        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6 items-start">
            <div className="space-y-5 text-sm min-w-0">
              <form onSubmit={handleCreate} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Card Label
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="Table 1"
                      className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground block">
                      VIP Perk Title
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={perkTitle}
                      onChange={(e) => setPerkTitle(e.target.value)}
                      placeholder="10% off next visit"
                      className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                    />
                  </label>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Perk Description <span className="font-normal opacity-80">(optional)</span>
                    </span>
                    <button
                      type="button"
                      disabled={aiBusy || !perkTitle.trim()}
                      onClick={handleAiPerkDescription}
                      className="h-6 px-2 rounded border border-border bg-background hover:bg-accent text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="h-2.5 w-2.5 text-primary" />
                      <span>{aiBusy ? "Writing..." : "AI Write"}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={1000}
                    value={perkDescription}
                    onChange={(e) => setPerkDescription(e.target.value)}
                    placeholder="Join our VIP Club for instant perks and birthday treats."
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-2.5 items-end">
                  <label className="space-y-1">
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
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground block">
                      Custom Slug <span className="font-normal opacity-80">(optional)</span>
                    </span>
                    <input
                      type="text"
                      maxLength={48}
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value.toLowerCase())}
                      placeholder="kings-table-1"
                      className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={creating}
                    className="btn-brand h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {creating ? "Creating..." : "Create Card"}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Active Cards
                </h3>
                {loading ? (
                  <p className="text-xs text-muted-foreground">Loading cards...</p>
                ) : cards.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No cards created yet.</p>
                ) : (
                  <div className="space-y-2">
                    {cards.map((card) => {
                      const isSelected = selectedCard?.id === card.id;
                      return (
                        <div
                          key={card.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedCardId(card.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedCardId(card.id);
                            }
                          }}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? "border-orange-500/70 bg-orange-500/5"
                              : "border-border bg-background hover:bg-muted/40"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground">
                              {card.label} — {card.perkTitle}
                            </p>
                            <p className="text-muted-foreground font-mono truncate">
                              {card.publicUrl}
                            </p>
                            <p className="text-muted-foreground mt-0.5 tabular-nums">
                              Scans: {card.scanCount} · Subscribers: {card._count.subscribers} ·
                              Vouchers: {card._count.vouchers}
                            </p>
                          </div>
                          <div
                            className="flex items-center gap-2 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <a
                              href={card.publicUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 px-2.5 rounded-md border border-border bg-background hover:bg-accent inline-flex items-center text-xs font-medium"
                            >
                              Preview
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopy(card)}
                              className="h-8 px-2.5 rounded-md border border-border bg-background hover:bg-accent flex items-center gap-1.5 cursor-pointer"
                            >
                              {copiedId === card.id ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === card.id ? "Copied" : "Copy"}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleRedeem}
                className="border-t border-border pt-4 flex flex-wrap items-end gap-2"
              >
                <label className="space-y-1 flex-1 min-w-[200px]">
                  <span className="text-xs font-medium text-muted-foreground block">
                    Redeem Single-Use Voucher Code
                  </span>
                  <input
                    type="text"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                    placeholder="VIP-XXXXXX"
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono uppercase"
                  />
                </label>
                <button
                  type="submit"
                  disabled={redeeming || !voucherCode.trim()}
                  className="h-9 px-4 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {redeeming ? "Redeeming..." : "Redeem"}
                </button>
              </form>
            </div>

            <div className="lg:sticky lg:top-0">
              <QrPrintPreview
                workspaceName={workspace.name}
                workspaceSlug={workspace.slug}
                card={selectedCard}
                onCopyUrl={selectedCard ? () => handleCopy(selectedCard) : undefined}
                copied={selectedCard ? copiedId === selectedCard.id : false}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
