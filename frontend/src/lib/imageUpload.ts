"use client";

import { createClient } from "@/lib/supabase";

const MAX_DIMENSION = 1200;
const ENCODE_QUALITY = 0.82;
const MAX_FALLBACK_BYTES = 2 * 1024 * 1024;

export interface UploadedVenueImage {
  sha256: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  deduplicated: boolean;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function compressImageForUpload(file: File): Promise<File> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource | null = null;
  let cleanup: (() => void) | null = null;

  try {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else {
      const objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    if (!drawSource || width <= 0 || height <= 0) {
      return file;
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    let blob = await canvasToBlob(canvas, "image/webp", ENCODE_QUALITY);
    let ext = "webp";
    let mime = "image/webp";

    if (!blob || blob.size === 0 || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", ENCODE_QUALITY);
      ext = "jpg";
      mime = "image/jpeg";
    }

    if (!blob || blob.size === 0) {
      return file;
    }

    // Keep original if it is already smaller and within supported bounds.
    if (blob.size >= file.size && file.size <= MAX_FALLBACK_BYTES) {
      return file;
    }

    return new File([blob], `photo.${ext}`, { type: mime });
  } catch {
    return file;
  } finally {
    cleanup?.();
  }
}

/**
 * Compresses a restaurant/dish photo client-side (~60–120 KB WebP/JPEG) and uploads it
 * to the workspace's SHA-256 content-addressed media store.
 */
export async function uploadVenueImage(
  workspaceId: string,
  file: File
): Promise<UploadedVenueImage> {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error("Please select a JPEG, PNG, or WebP image.");
  }

  const compressed = await compressImageForUpload(file);
  if (compressed.size > MAX_FALLBACK_BYTES) {
    throw new Error("Image is too large even after compression (max 2 MB).");
  }

  const formData = new FormData();
  formData.append("file", compressed);

  const headers = new Headers();
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.set("Authorization", `Bearer ${session.access_token}`);
    }
  } catch {
    // Fall back to cookie auth.
  }

  const response = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/media`,
    {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: formData,
      cache: "no-store",
    }
  );

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    // Ignore non-JSON body.
  }

  if (!response.ok) {
    const message =
      typeof payload.error === "string" && payload.error.trim()
        ? payload.error
        : `Upload failed (${response.status})`;
    throw new Error(message);
  }

  return payload as unknown as UploadedVenueImage;
}
