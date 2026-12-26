"use client";

import React, { useState } from "react";
import { QrCodeGraphic, downloadQrPng, downloadQrSvg } from "./QrCodeGraphic";

export interface QrPreviewCard {
  code: string;
  label: string;
  perkTitle: string;
  publicUrl: string;
}

interface QrPrintPreviewProps {
  workspaceName: string;
  workspaceSlug: string;
  card: QrPreviewCard | null;
  onCopyUrl?: () => void;
  copied?: boolean;
}

type PreviewTab = "print" | "mobile";

export function QrPrintPreview({
  workspaceName,
  workspaceSlug,
  card,
  onCopyUrl,
  copied = false,
}: QrPrintPreviewProps) {
  const [tab, setTab] = useState<PreviewTab>("print");
  const [iframeKey, setIframeKey] = useState(0);
  const [busy, setBusy] = useState<"png" | "svg" | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  if (!card) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6 flex flex-col items-center justify-center text-center min-h-[300px]">
        <p className="text-xs font-semibold text-foreground">No QR card selected</p>
        <p className="text-xs text-muted-foreground mt-1 max-w-[220px]">
          Create a card on the left to generate its printable QR code and live preview.
        </p>
      </div>
    );
  }

  const livePath = `/c/${encodeURIComponent(card.code)}`;
  const filenameBase = `${workspaceSlug}-${card.code}`;

  const handleDownload = async (format: "png" | "svg") => {
    setBusy(format);
    setDownloadError(null);
    try {
      if (format === "png") {
        await downloadQrPng(card.publicUrl, filenameBase);
      } else {
        await downloadQrSvg(card.publicUrl, filenameBase);
      }
    } catch {
      setDownloadError(`Could not generate ${format.toUpperCase()} download.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1">
        <button
          type="button"
          onClick={() => setTab("print")}
          className={`h-8 rounded text-xs font-semibold transition-colors cursor-pointer ${
            tab === "print"
              ? "btn-brand"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          }`}
        >
          Print QR Card
        </button>
        <button
          type="button"
          onClick={() => setTab("mobile")}
          className={`h-8 rounded text-xs font-semibold transition-colors cursor-pointer ${
            tab === "mobile"
              ? "btn-brand"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          }`}
        >
          Live Mobile Preview
        </button>
      </div>

      {downloadError && (
        <div
          role="alert"
          className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500"
        >
          {downloadError}
        </div>
      )}

      {tab === "print" ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-neutral-200 bg-white text-neutral-900 p-5 flex flex-col items-center text-center shadow-sm">
            <p className="text-base font-bold tracking-tight">{workspaceName}</p>
            <p className="text-[11px] font-medium text-neutral-500 mt-0.5">{card.label}</p>
            <div className="my-4 p-2 rounded-lg border border-neutral-200 bg-white">
              <QrCodeGraphic
                value={card.publicUrl}
                size={200}
                alt={`QR code for ${workspaceName} ${card.label}`}
              />
            </div>
            <p className="text-xs font-semibold text-neutral-900">{card.perkTitle}</p>
            <p className="text-[11px] text-neutral-500 mt-0.5">Tap NFC or scan QR</p>
            <p className="text-[10px] font-mono text-neutral-400 mt-2 max-w-full truncate">
              {card.publicUrl}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleDownload("png")}
              className="btn-brand col-span-2 h-9 rounded-md text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy === "png" ? "Generating PNG..." : "Download PNG (Print)"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleDownload("svg")}
              className="h-8 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              {busy === "svg" ? "Exporting..." : "Download SVG"}
            </button>
            <a
              href={livePath}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium inline-flex items-center justify-center"
            >
              Open Live
            </a>
            {onCopyUrl && (
              <button
                type="button"
                onClick={onCopyUrl}
                className="col-span-2 h-8 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer"
              >
                {copied ? "Copied Link" : "Copy Link"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3 flex flex-col items-center">
          <div className="w-[320px] max-w-full h-[540px] rounded-[28px] border-[6px] border-neutral-900 bg-white overflow-hidden shadow-lg">
            <iframe
              key={`${card.code}-${iframeKey}`}
              src={livePath}
              title={`Live mobile preview for ${workspaceName} ${card.label}`}
              className="w-full h-full border-0 bg-white"
            />
          </div>
          <div className="w-full grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIframeKey((k) => k + 1)}
              className="h-8 rounded-md border border-border bg-background hover:bg-accent text-xs font-medium cursor-pointer"
            >
              Reload Preview
            </button>
            <a
              href={livePath}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-brand h-8 rounded-md text-xs font-semibold inline-flex items-center justify-center"
            >
              Open Full Page
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
