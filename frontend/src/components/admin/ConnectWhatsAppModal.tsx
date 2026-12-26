"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import type { WorkspaceRow } from "./types";

interface Props {
  workspace: WorkspaceRow | null;
  onClose: () => void;
  onConnected: (displayPhone: string) => Promise<void> | void;
}

export function ConnectWhatsAppModal({ workspace, onClose, onConnected }: Props) {
  const [purpose, setPurpose] = useState<"OUTREACH_B2B" | "VIP_BROADCAST" | "MAIN_RESERVATION">("OUTREACH_B2B");
  const [connectionType, setConnectionType] = useState<"CLOUD_API" | "COEXISTENCE">("CLOUD_API");
  const [displayPhoneNumber, setDisplayPhoneNumber] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [dailySendCap, setDailySendCap] = useState(30);
  const [sendWindowStartHour, setSendWindowStartHour] = useState(9);
  const [sendWindowEndHour, setSendWindowEndHour] = useState(18);
  const [minGapMinutes, setMinGapMinutes] = useState(12);
  const [maxGapMinutes, setMaxGapMinutes] = useState(24);
  const [verifyWithMeta, setVerifyWithMeta] = useState(true);
  const [autoSendEnabled, setAutoSendEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    setAccessToken("");
    setError(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!workspace) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, handleClose]);

  if (!workspace) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await sameOriginJson<{ displayPhoneNumber?: string }>(
        `/api/workspaces/${encodeURIComponent(workspace.id)}/whatsapp-accounts`,
        {
          method: "POST",
          body: JSON.stringify({
            purpose,
            connectionType,
            displayPhoneNumber: displayPhoneNumber.trim(),
            wabaId: wabaId.trim(),
            phoneNumberId: phoneNumberId.trim(),
            accessToken: accessToken.trim(),
            dailySendCap: Number(dailySendCap),
            sendWindowStartHour: Number(sendWindowStartHour),
            sendWindowEndHour: Number(sendWindowEndHour),
            minGapMinutes: Number(minGapMinutes),
            maxGapMinutes: Number(maxGapMinutes),
            verifyWithMeta,
            autoSendEnabled,
          }),
        }
      );
      setAccessToken("");
      setDisplayPhoneNumber("");
      setWabaId("");
      setPhoneNumberId("");
      await onConnected(created.displayPhoneNumber || displayPhoneNumber.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect WhatsApp number.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Connect WhatsApp Number"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Connect WhatsApp Number</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Workspace: {workspace.name}. Access token is encrypted server-side with AES-256-GCM.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm" autoComplete="off">
          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Purpose</span>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as typeof purpose)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="OUTREACH_B2B">B2B Outreach</option>
                <option value="VIP_BROADCAST">VIP Club Broadcast</option>
                <option value="MAIN_RESERVATION">Main / Reservations</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Connection Type</span>
              <select
                value={connectionType}
                onChange={(e) => setConnectionType(e.target.value as typeof connectionType)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="CLOUD_API">Cloud API</option>
                <option value="COEXISTENCE">Coexistence (App + API)</option>
              </select>
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">Display Phone Number</span>
            <input
              type="text"
              required
              value={displayPhoneNumber}
              onChange={(e) => setDisplayPhoneNumber(e.target.value)}
              placeholder="+15551234567"
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Meta WABA ID</span>
              <input
                type="text"
                required
                pattern="\d{5,32}"
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value.trim())}
                placeholder="Digits only"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Meta Phone Number ID</span>
              <input
                type="text"
                required
                pattern="\d{5,32}"
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value.trim())}
                placeholder="Digits only"
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">Meta Access Token</span>
            <input
              type="password"
              required
              minLength={20}
              maxLength={2048}
              autoComplete="new-password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="System User or temporary test token"
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
            />
          </label>

          <div className="grid grid-cols-5 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground block">Cap/Day</span>
              <input
                type="number"
                min={1}
                max={250}
                value={dailySendCap}
                onChange={(e) => setDailySendCap(Number(e.target.value))}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground block">Start Hr</span>
              <input
                type="number"
                min={0}
                max={23}
                value={sendWindowStartHour}
                onChange={(e) => setSendWindowStartHour(Number(e.target.value))}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground block">End Hr</span>
              <input
                type="number"
                min={1}
                max={24}
                value={sendWindowEndHour}
                onChange={(e) => setSendWindowEndHour(Number(e.target.value))}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground block">Min (m)</span>
              <input
                type="number"
                min={1}
                max={180}
                value={minGapMinutes}
                onChange={(e) => setMinGapMinutes(Number(e.target.value))}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground block">Max (m)</span>
              <input
                type="number"
                min={1}
                max={240}
                value={maxGapMinutes}
                onChange={(e) => setMaxGapMinutes(Number(e.target.value))}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={verifyWithMeta}
                onChange={(e) => setVerifyWithMeta(e.target.checked)}
              />
              <span>Verify credentials live with Meta Graph API</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSendEnabled}
                onChange={(e) => setAutoSendEnabled(e.target.checked)}
              />
              <span>Enable Auto Send</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="h-9 px-3 rounded-md border border-border text-xs font-medium hover:bg-accent cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Connecting..." : "Connect Number"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
