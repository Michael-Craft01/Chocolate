"use client";

import { useEffect, useState } from "react";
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
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        await sameOriginJson<UserContext>("/api/me");
        if (isMounted) setIsAuthenticated(true);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
        } else if (isMounted) {
          setIsAuthenticated(true);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    checkSession();

    return () => {
      isMounted = false;
    };
  }, [pathname, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return <>{children}</>;
}
