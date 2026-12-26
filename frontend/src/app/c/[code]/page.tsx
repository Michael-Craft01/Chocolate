import { cache } from "react";
import type { Metadata } from "next";
import prisma from "@/lib/prisma";
import {
  getSafeHttpsUrl,
  isQrCodeAvailable,
  isValidQrSlug,
} from "@/lib/server/qrHelpers";
import { normalizeStoredMicrosite } from "@/lib/server/microsite";
import { VipTapCard, type PublicQrPayload } from "@/components/vip/VipTapCard";

export const dynamic = "force-dynamic";

interface LoadedQrCard {
  id: string;
  payload: PublicQrPayload;
}

const loadPublicQrCard = cache(async (rawCode: string): Promise<LoadedQrCard | null> => {
  const code = (rawCode || "").trim().toLowerCase();
  if (!isValidQrSlug(code)) {
    return null;
  }

  try {
    const qr = await prisma.qrCode.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        label: true,
        perkTitle: true,
        perkDescription: true,
        termsText: true,
        consentTextVersion: true,
        isActive: true,
        expiresAt: true,
        workspace: {
          select: {
            name: true,
            isActive: true,
            countryCode: true,
            googleReviewUrl: true,
            micrositeConfig: true,
          },
        },
      },
    });

    if (!qr || !isQrCodeAvailable(qr)) {
      return null;
    }

    return {
      id: qr.id,
      payload: {
        code: qr.code,
        label: qr.label,
        workspaceName: qr.workspace.name,
        countryCode: qr.workspace.countryCode,
        perkTitle: qr.perkTitle,
        perkDescription: qr.perkDescription,
        termsText: qr.termsText,
        consentTextVersion: qr.consentTextVersion,
        googleReviewUrl: getSafeHttpsUrl(qr.workspace.googleReviewUrl),
        microsite: normalizeStoredMicrosite(qr.workspace.micrositeConfig),
      },
    };
  } catch (err) {
    console.error("SSR QR card lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const loaded = await loadPublicQrCard(code);

  if (!loaded) {
    return {
      title: "Offer Unavailable",
      description: "This VIP card is inactive or expired.",
      robots: { index: false, follow: false },
    };
  }

  const { payload } = loaded;
  const title = `${payload.workspaceName} — ${payload.perkTitle}`;
  const description =
    payload.microsite.tagline ||
    payload.perkDescription ||
    `Explore ${payload.workspaceName}'s menu, events, reviews, and VIP Club.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
    robots: { index: false, follow: false },
  };
}

export default async function QrVipOptInPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ favorite?: string }>;
}) {
  const [{ code }, resolvedSearch] = await Promise.all([params, searchParams]);
  const loaded = await loadPublicQrCard(code);

  if (!loaded) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] px-4 py-8">
        <div className="w-full max-w-md border border-[var(--border)] rounded-2xl bg-[var(--card)] shadow-sm p-7 text-center space-y-2">
          <h1 className="text-lg font-semibold tracking-tight">Offer Unavailable</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            This VIP card is inactive or expired. Please ask staff for the latest card.
          </p>
        </div>
      </main>
    );
  }

  // Best-effort scan counter increment only on actual page render (never in generateMetadata).
  prisma.qrCode
    .update({ where: { id: loaded.id }, data: { scanCount: { increment: 1 } } })
    .catch(() => {});

  const initialFavoriteDish =
    typeof resolvedSearch?.favorite === "string"
      ? resolvedSearch.favorite.trim().slice(0, 60)
      : undefined;

  return <VipTapCard card={loaded.payload} initialFavoriteDish={initialFavoriteDish} />;
}
