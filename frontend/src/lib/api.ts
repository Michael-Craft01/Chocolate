"use client";

import { createClient } from "@/lib/supabase";

/**
 * Browser calls prefer same-origin Next API routes in local development. This
 * avoids CORS and localhost port drift while the Next API proxies or handles
 * server work.
 */
const resolveApiBaseUrl = () => {
  const envUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (typeof window !== "undefined") {
    const localHostnames = new Set(["localhost", "127.0.0.1", "::1"]);
    if (localHostnames.has(window.location.hostname)) return "";
  }

  if (envUrl && envUrl.startsWith("http")) {
    if (envUrl.includes("vercel.app:3005")) {
      return envUrl.replace(":3005", "");
    }
    return envUrl.replace(/\/$/, "");
  }

  return "";
};

const apiBaseUrl = resolveApiBaseUrl();

if (typeof window !== "undefined") {
  console.log(`%c[HyprLead API] Backend: ${apiBaseUrl || "same-origin"}`, "color: #3b82f6; font-weight: bold;");
}

export class ApiAuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "ApiAuthError";
  }
}

export class ApiRequestError extends Error {
  status: number;
  details?: any[];

  constructor(status: number, message: string, details?: any[]) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.details = details;
  }
}

export async function authFetch(path: string, init: RequestInit = {}) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();

  if (!session) throw new ApiAuthError();

  const sanitizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullUrl = `${apiBaseUrl}${sanitizedPath}`;

  if (process.env.NODE_ENV === "development") {
    console.log(`[API] ${init.method || "GET"} ${fullUrl}`);
  }

  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${session.access_token}`);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  return fetch(fullUrl, {
    ...init,
    headers,
  });
}

export async function authJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authFetch(path, init);
  let payload: any = null;

  try {
    payload = await response.json();
  } catch {
    // Ignore JSON parse errors for empty error responses.
  }

  if (!response.ok) {
    const message = payload?.message || payload?.error || `Request failed (${response.status})`;
    const details = payload?.details;
    throw new ApiRequestError(response.status, message, details);
  }

  return (payload ?? {}) as T;
}

/**
 * Same-origin JSON helper for Next.js App Router API routes (/api/me, /api/admin/*, /api/workspaces/*).
 * Always sends session cookies (credentials: "same-origin") and attaches the Supabase Bearer token
 * when available — never blocks cookie-authenticated requests client-side if getSession() is empty.
 */
export async function sameOriginJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const sanitizedPath = path.startsWith("/") ? path : `/${path}`;
  const headers = new Headers(init.headers || {});

  try {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${session.access_token}`);
    }
  } catch {
    // Fall back to cookie-based auth on the server.
  }

  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(sanitizedPath, {
    ...init,
    credentials: "same-origin",
    headers,
    cache: "no-store",
  });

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

export function getApiBaseUrl() {
  return apiBaseUrl;
}
