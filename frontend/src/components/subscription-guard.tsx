"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { sameOriginJson, ApiRequestError } from "@/lib/api";

type UserContext = {
  id: string;
  email: string;
  role?: string;
  paymentStatus: string;
  tier: string;
};

export function SubscriptionGuard({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        await sameOriginJson<UserContext>("/api/me");
        if (isMounted && pathname.startsWith("/billing")) {
          router.replace("/dashboard");
        }
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          if (pathname.startsWith("/admin")) {
            router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          } else {
            router.push("/");
          }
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

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return <>{children}</>;
}
