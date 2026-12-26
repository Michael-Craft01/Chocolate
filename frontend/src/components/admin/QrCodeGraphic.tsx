"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

function sanitizeFilename(base: string): string {
  return (
    base
      .replace(/[^a-z0-9_-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "qr-card"
  );
}

function triggerDownload(href: string, filename: string, revokeAfter = false): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (revokeAfter) {
    setTimeout(() => URL.revokeObjectURL(href), 1_000);
  }
}

export async function downloadQrPng(value: string, filenameBase: string): Promise<void> {
  const dataUrl = await QRCode.toDataURL(value, {
    width: 1024,
    margin: 3,
    errorCorrectionLevel: "H",
    color: { dark: "#111111", light: "#ffffff" },
  });
  triggerDownload(dataUrl, `${sanitizeFilename(filenameBase)}.png`);
}

export async function downloadQrSvg(value: string, filenameBase: string): Promise<void> {
  const svg = await QRCode.toString(value, {
    type: "svg",
    margin: 3,
    errorCorrectionLevel: "H",
    color: { dark: "#111111", light: "#ffffff" },
  });
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  triggerDownload(objectUrl, `${sanitizeFilename(filenameBase)}.svg`, true);
}

interface QrCodeGraphicProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

export function QrCodeGraphic({
  value,
  size = 160,
  alt = "Scannable QR code",
  className = "",
}: QrCodeGraphicProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!value.trim()) {
      setDataUrl(null);
      return;
    }

    QRCode.toDataURL(value, {
      width: Math.max(size * 2, 320),
      margin: 2,
      errorCorrectionLevel: "H",
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setDataUrl(null);
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-md border border-border bg-white text-[11px] text-neutral-500 text-center p-2 ${className}`}
      >
        QR unavailable
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-md border border-border bg-white animate-pulse ${className}`}
        aria-label="Generating QR code"
      />
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      style={{ width: size, height: size }}
      className={`block rounded-md bg-white ${className}`}
    />
  );
}
