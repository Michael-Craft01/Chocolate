"use client";

import { createClient } from "@/lib/supabase";

export class ApiAuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "ApiAuthError";
  }
}

export class ApiRequestError extends Error {
  status: number;
  details?: unknown[];

  constructor(status: number, message: string, details?: unknown[]) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.details = details;
  }
}

async function buildAuthHeaders(init: RequestInit): Promise<Headers> {
  const headers = new Headers(init.headers || {});
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${session.access_token}`);
    }
  } catch {
    // Fall back to cookie-based auth on the server.
  }

  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

/**
 * Same-origin authenticated fetch helper for Next.js App Router API routes.
 * Sends session cookies and attaches Supabase Bearer token when available.
 */
export async function authFetch(path: string, init: RequestInit = {}) {
  const sanitizedPath = path.startsWith("/") ? path : `/${path}`;
  const headers = await buildAuthHeaders(init);

  return fetch(sanitizedPath, {
    ...init,
    credentials: "same-origin",
    headers,
    cache: init.cache ?? "no-store",
  });
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON or empty response body.
  }

  if (!response.ok) {
    const rawMessage = payload?.message ?? payload?.error;
    const message =
      typeof rawMessage === "string" && rawMessage.trim().length > 0
        ? rawMessage
        : `Request failed (${response.status})`;
    const details = Array.isArray(payload?.details) ? payload.details : undefined;
    throw new ApiRequestError(response.status, message, details);
  }

  return (payload ?? {}) as T;
}

export async function authJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authFetch(path, init);
  return parseJsonResponse<T>(response);
}

/**
 * Alias kept for same-origin API callers (/api/me, /api/admin/*, /api/workspaces/*).
 */
export const sameOriginJson = authJson;

export function getApiBaseUrl() {
  return "";
}
