"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { sameOriginJson, ApiRequestError } from "@/lib/api";

type UserContext = {
  id: string;
  email: string;
  role?: string;
};

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  const checkSession = useCallback(async () => {
    setIsLoading(true);
    setSessionError(null);
    try {
      await sameOriginJson<UserContext>("/api/me");
      setIsAuthenticated(true);
    } catch (err) {
      setIsAuthenticated(false);
      if (err instanceof ApiRequestError && (err.status === 401 || err.status === 403)) {
        router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
      } else {
        setSessionError(
          err instanceof Error ? err.message : "Unable to verify your session right now."
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [pathname, router]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  if (sessionError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-center">
        <p className="text-sm text-muted-foreground">{sessionError}</p>
        <button
          type="button"
          onClick={() => void checkSession()}
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
        >
          Retry
        </button>
      </div>
    );
  }

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return <>{children}</>;
}
