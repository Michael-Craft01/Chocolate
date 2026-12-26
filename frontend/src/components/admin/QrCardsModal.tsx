"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X, Copy, Check } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import type { QrCodeRow, WorkspaceRow } from "./types";

interface Props {
  workspace: WorkspaceRow | null;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

export function QrCardsModal({ workspace, onClose, onChanged }: Props) {
  const [cards, setCards] = useState<QrCodeRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [perkTitle, setPerkTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    if (!workspace) return;
    setLoading(true);
    setError(null);
    try {
      const data = await sameOriginJson<QrCodeRow[]>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/qr-codes`
      );
      setCards(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load NFC/QR cards.");
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    if (!workspace) return;
    setPerkTitle(workspace.defaultPerkTitle || "");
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await sameOriginJson(`/api/workspaces/${encodeURIComponent(workspace.id)}/qr-codes`, {
        method: "POST",
        body: JSON.stringify({
          label: label.trim(),
          perkTitle: perkTitle.trim(),
        }),
      });
      setLabel("");
      setNotice("Card created.");
      await loadCards();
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
        className="w-full max-w-2xl rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">NFC / QR VIP Cards</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{workspace.name}</p>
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

        <div className="p-5 space-y-5 text-sm">
          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs">{notice}</div>
          )}

          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Card Label</span>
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
              <span className="text-xs font-medium text-muted-foreground block">VIP Perk Title</span>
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
            <button
              type="submit"
              disabled={creating}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {creating ? "Creating..." : "Create Card"}
            </button>
          </form>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active Cards</h3>
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading cards...</p>
            ) : cards.length === 0 ? (
              <p className="text-xs text-muted-foreground">No cards created yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {cards.map((card) => (
                  <div key={card.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{card.label} — {card.perkTitle}</p>
                      <p className="text-muted-foreground font-mono truncate">{card.publicUrl}</p>
                      <p className="text-muted-foreground mt-0.5 tabular-nums">
                        Scans: {card.scanCount} · Subscribers: {card._count.subscribers} · Vouchers: {card._count.vouchers}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(card)}
                      className="h-8 px-2.5 rounded-md border border-border hover:bg-accent flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {copiedId === card.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedId === card.id ? "Copied" : "Copy Link"}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleRedeem} className="border-t border-border pt-4 flex flex-wrap items-end gap-2">
            <label className="space-y-1 flex-1 min-w-[200px]">
              <span className="text-xs font-medium text-muted-foreground block">Redeem Single-Use Voucher Code</span>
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
      </div>
    </div>
  );
}
