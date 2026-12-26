"use client";

import React, { useCallback, useState } from "react";
import { sameOriginJson } from "@/lib/api";
import type { WorkspaceRow } from "./types";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

interface Props {
  workspace: WorkspaceRow | null;
  onClose: () => void;
  onConnected: (displayPhone: string) => Promise<void> | void;
}

export function ConnectWhatsAppModal({ workspace, onClose, onConnected }: Props) {
  const [purpose, setPurpose] = useState<"OUTREACH_B2B" | "VIP_BROADCAST" | "MAIN_RESERVATION">(
    "OUTREACH_B2B"
  );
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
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
    <Dialog open={Boolean(workspace)} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            Connect WhatsApp{workspace ? ` · ${workspace.name}` : ""}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-1" autoComplete="off">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Purpose</Label>
              <Select value={purpose} onValueChange={(v) => setPurpose(v as typeof purpose)}>
                <SelectTrigger className="w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[60]">
                  <SelectItem value="OUTREACH_B2B">B2B Outreach</SelectItem>
                  <SelectItem value="VIP_BROADCAST">VIP Broadcast</SelectItem>
                  <SelectItem value="MAIN_RESERVATION">Reservations</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Type</Label>
              <Select
                value={connectionType}
                onValueChange={(v) => setConnectionType(v as typeof connectionType)}
              >
                <SelectTrigger className="w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[60]">
                  <SelectItem value="CLOUD_API">Cloud API</SelectItem>
                  <SelectItem value="COEXISTENCE">Coexistence</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="wa-phone" className="text-xs text-muted-foreground">
              Display Number
            </Label>
            <Input
              id="wa-phone"
              type="text"
              required
              value={displayPhoneNumber}
              onChange={(e) => setDisplayPhoneNumber(e.target.value)}
              placeholder="+263771234567"
              className="font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wa-waba" className="text-xs text-muted-foreground">
                WABA ID
              </Label>
              <Input
                id="wa-waba"
                type="text"
                required
                pattern="\d{5,32}"
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value.trim())}
                placeholder="Digits only"
                className="font-mono"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wa-pnid" className="text-xs text-muted-foreground">
                Phone Number ID
              </Label>
              <Input
                id="wa-pnid"
                type="text"
                required
                pattern="\d{5,32}"
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value.trim())}
                placeholder="Digits only"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="wa-token" className="text-xs text-muted-foreground">
              Meta Access Token
            </Label>
            <Input
              id="wa-token"
              type="password"
              required
              minLength={20}
              maxLength={2048}
              autoComplete="new-password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Encrypted with AES-256-GCM"
              className="font-mono"
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">Cap</Label>
              <Input
                type="number"
                min={1}
                max={250}
                value={dailySendCap}
                onChange={(e) => setDailySendCap(Number(e.target.value))}
                className="h-8 px-2 text-xs tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">Start</Label>
              <Input
                type="number"
                min={0}
                max={23}
                value={sendWindowStartHour}
                onChange={(e) => setSendWindowStartHour(Number(e.target.value))}
                className="h-8 px-2 text-xs tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">End</Label>
              <Input
                type="number"
                min={1}
                max={24}
                value={sendWindowEndHour}
                onChange={(e) => setSendWindowEndHour(Number(e.target.value))}
                className="h-8 px-2 text-xs tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">Min (m)</Label>
              <Input
                type="number"
                min={1}
                max={180}
                value={minGapMinutes}
                onChange={(e) => setMinGapMinutes(Number(e.target.value))}
                className="h-8 px-2 text-xs tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">Max (m)</Label>
              <Input
                type="number"
                min={1}
                max={240}
                value={maxGapMinutes}
                onChange={(e) => setMaxGapMinutes(Number(e.target.value))}
                className="h-8 px-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-2">
              <Checkbox
                id="wa-verify"
                checked={verifyWithMeta}
                onCheckedChange={(checked) => setVerifyWithMeta(checked === true)}
              />
              <Label htmlFor="wa-verify" className="text-xs font-normal cursor-pointer">
                Verify with Meta
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="wa-auto"
                checked={autoSendEnabled}
                onCheckedChange={(checked) => setAutoSendEnabled(checked === true)}
              />
              <Label htmlFor="wa-auto" className="text-xs font-normal cursor-pointer">
                Auto-send
              </Label>
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleClose} className="rounded-full">
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
            >
              {submitting ? "Connecting..." : "Connect"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
