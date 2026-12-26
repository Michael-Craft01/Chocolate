"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import type { MessageTemplateRow, WhatsAppAccountRow } from "./types";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  workspaceId: string | null;
  account: WhatsAppAccountRow | null;
  onClose: () => void;
  onSent: () => Promise<void> | void;
}

export function TestSendModal({ workspaceId, account, onClose, onSent }: Props) {
  const [templates, setTemplates] = useState<MessageTemplateRow[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [bodyVarsText, setBodyVarsText] = useState("");
  const [mode, setMode] = useState<"send_now" | "queue">("send_now");
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    if (!workspaceId || !account) return;
    setLoadingTemplates(true);
    setError(null);
    try {
      const list = await sameOriginJson<MessageTemplateRow[]>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/whatsapp-accounts/${encodeURIComponent(account.id)}/templates`
      );
      setTemplates(list);
      const approved = list.filter((t) => t.status === "APPROVED");
      const preferred = approved.find((t) => t.name === "hello_world") || approved[0] || list[0];
      if (preferred) setTemplateId(preferred.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load templates.");
    } finally {
      setLoadingTemplates(false);
    }
  }, [workspaceId, account]);

  useEffect(() => {
    if (!workspaceId || !account) return;
    setResult(null);
    setError(null);
    loadTemplates();
  }, [workspaceId, account, loadTemplates]);

  const handleSync = async () => {
    if (!workspaceId || !account) return;
    setSyncing(true);
    setError(null);
    setResult(null);
    try {
      const res = await sameOriginJson<{ syncedCount: number }>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/whatsapp-accounts/${encodeURIComponent(account.id)}/sync-templates`,
        { method: "POST" }
      );
      setResult(`Synced ${res.syncedCount} template(s).`);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Template sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !templateId) {
      setError("Sync and select an approved template first.");
      return;
    }
    setSending(true);
    setError(null);
    setResult(null);
    try {
      const bodyVariables = bodyVarsText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await sameOriginJson<{
        ok: boolean;
        mode: string;
        outboundMessage: { id: string; status: string; metaMessageId?: string | null };
      }>(`/api/admin/whatsapp-accounts/${encodeURIComponent(account.id)}/send-test`, {
        method: "POST",
        body: JSON.stringify({
          templateId,
          recipientPhone: recipientPhone.trim(),
          bodyVariables,
          mode,
        }),
      });

      const detail = res.outboundMessage.metaMessageId
        ? `ID: ${res.outboundMessage.metaMessageId}`
        : `Queue: ${res.outboundMessage.id}`;
      setResult(`${res.outboundMessage.status} · ${detail}`);
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send test message.");
    } finally {
      setSending(false);
    }
  };

  const selectedTemplate = templates.find((t) => t.id === templateId);

  return (
    <Dialog open={Boolean(workspaceId && account)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            Test Send{account ? ` · ${account.displayPhoneNumber}` : ""}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSend} className="flex flex-col gap-4 pt-1">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300"
            >
              {error}
            </div>
          )}
          {result && (
            <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs font-mono break-all">
              {result}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              {loadingTemplates ? "Loading..." : `${templates.length} templates`}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSync}
              disabled={syncing}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync Meta"}</span>
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Template</Label>
            <Select
              value={templateId || "none"}
              onValueChange={(v) => setTemplateId(v === "none" ? "" : v)}
            >
              <SelectTrigger className="w-full h-9">
                <SelectValue placeholder="Sync templates first" />
              </SelectTrigger>
              <SelectContent className="z-[60]">
                {templates.length === 0 && (
                  <SelectItem value="none" disabled>
                    No templates synced
                  </SelectItem>
                )}
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id} disabled={t.status !== "APPROVED"}>
                    {t.name} ({t.language}) — {t.status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedTemplate?.bodyText && (
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground whitespace-pre-wrap">
              {selectedTemplate.bodyText}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ts-phone" className="text-xs text-muted-foreground">
              Recipient Number
            </Label>
            <Input
              id="ts-phone"
              type="text"
              required
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="+263771234567"
              className="font-mono"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ts-vars" className="text-xs text-muted-foreground">
              Variables (one per line)
            </Label>
            <Textarea
              id="ts-vars"
              rows={2}
              value={bodyVarsText}
              onChange={(e) => setBodyVarsText(e.target.value)}
              placeholder="Optional"
              className="text-xs font-mono"
            />
          </div>

          <Tabs value={mode} onValueChange={(v) => setMode(v as "send_now" | "queue")}>
            <TabsList className="w-full">
              <TabsTrigger value="send_now" className="flex-1 text-xs">
                Send Now
              </TabsTrigger>
              <TabsTrigger value="queue" className="flex-1 text-xs">
                Queue
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Separator />

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="rounded-full">
              Close
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={sending || !templateId}
              className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
            >
              {sending ? "Sending..." : mode === "send_now" ? "Send" : "Queue"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
