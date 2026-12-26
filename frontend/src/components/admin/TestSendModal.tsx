"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X, RefreshCw } from "lucide-react";
import { sameOriginJson } from "@/lib/api";
import type { MessageTemplateRow, WhatsAppAccountRow } from "./types";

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspaceId, account, loadTemplates, onClose]);

  if (!workspaceId || !account) return null;

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setResult(null);
    try {
      const res = await sameOriginJson<{ syncedCount: number }>(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/whatsapp-accounts/${encodeURIComponent(account.id)}/sync-templates`,
        { method: "POST" }
      );
      setResult(`Synced ${res.syncedCount} template(s) from Meta.`);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Template sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateId) {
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
        .filter((s) => s.length > 0);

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
        ? `Meta Message ID: ${res.outboundMessage.metaMessageId}`
        : `Queue ID: ${res.outboundMessage.id}`;
      setResult(`Status: ${res.outboundMessage.status}. ${detail}`);
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send test message.");
    } finally {
      setSending(false);
    }
  };

  const selectedTemplate = templates.find((t) => t.id === templateId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sync Templates and Send Test Message"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-card text-foreground shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Templates &amp; Test Send</h2>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">{account.displayPhoneNumber}</p>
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

        <form onSubmit={handleSend} className="p-5 space-y-4 text-sm">
          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {error}
            </div>
          )}
          {result && (
            <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs break-all">
              {result}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {loadingTemplates ? "Loading templates..." : `${templates.length} template(s) synced`}
            </span>
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="h-8 px-3 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync from Meta"}</span>
            </button>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">Template</span>
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              required
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {templates.length === 0 && <option value="">No templates yet — click Sync from Meta</option>}
              {templates.map((t) => (
                <option key={t.id} value={t.id} disabled={t.status !== "APPROVED"}>
                  {t.name} ({t.language}) — {t.status}
                </option>
              ))}
            </select>
          </label>

          {selectedTemplate?.bodyText && (
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground whitespace-pre-wrap">
              {selectedTemplate.bodyText}
            </div>
          )}

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">Recipient WhatsApp Number</span>
            <input
              type="text"
              required
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="+263771234567"
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-mono"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted-foreground block">
              Body Variables (optional, one per line for {"{{1}}"}, {"{{2}}"}...)
            </span>
            <textarea
              rows={2}
              value={bodyVarsText}
              onChange={(e) => setBodyVarsText(e.target.value)}
              placeholder="Leave empty for hello_world"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
            />
          </label>

          <div className="flex items-center gap-6 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="sendMode"
                checked={mode === "send_now"}
                onChange={() => setMode("send_now")}
              />
              <span>Send immediately</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="sendMode"
                checked={mode === "queue"}
                onChange={() => setMode("queue")}
              />
              <span>Queue for spaced worker</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-md border border-border text-xs font-medium hover:bg-accent cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={sending || !templateId}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              {sending ? "Sending..." : mode === "send_now" ? "Send Test Message" : "Queue Test Message"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
