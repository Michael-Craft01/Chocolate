import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import prisma from "@/lib/prisma";
import { isQrCodeAvailable, isValidQrSlug } from "@/lib/server/qrHelpers";
import { findMenuItemBySlug, normalizeStoredMicrosite } from "@/lib/server/microsite";
import { DishDetailView } from "@/components/vip/DishDetailView";

export const dynamic = "force-dynamic";

const loadDishContext = cache(async (rawCode: string, rawItemSlug: string) => {
  const code = (rawCode || "").trim().toLowerCase();
  if (!isValidQrSlug(code)) return null;

  try {
    const qr = await prisma.qrCode.findUnique({
      where: { code },
      select: {
        code: true,
        isActive: true,
        expiresAt: true,
        workspace: {
          select: {
            name: true,
            isActive: true,
            micrositeConfig: true,
          },
        },
      },
    });

    if (!qr || !isQrCodeAvailable(qr)) return null;

    const microsite = normalizeStoredMicrosite(qr.workspace.micrositeConfig);
    const match = findMenuItemBySlug(microsite, rawItemSlug);
    if (!match) return null;

    return {
      code: qr.code,
      workspaceName: qr.workspace.name,
      themePreset: microsite.themePreset,
      sectionTitle: match.sectionTitle,
      item: match.item,
    };
  } catch (err) {
    console.error("SSR dish lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string; itemSlug: string }>;
}): Promise<Metadata> {
  const { code, itemSlug } = await params;
  const ctx = await loadDishContext(code, itemSlug);

  if (!ctx) {
    return {
      title: "Dish Not Found",
      robots: { index: false, follow: false },
    };
  }

  const title = `${ctx.item.name} — ${ctx.workspaceName}`;
  const description =
    ctx.item.description || `${ctx.item.name} on the menu at ${ctx.workspaceName}.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      ...(ctx.item.imageUrl ? { images: [{ url: ctx.item.imageUrl, alt: ctx.item.name }] } : {}),
    },
    robots: { index: false, follow: false },
  };
}

export default async function DishDetailPage({
  params,
}: {
  params: Promise<{ code: string; itemSlug: string }>;
}) {
  const { code, itemSlug } = await params;
  const ctx = await loadDishContext(code, itemSlug);

  if (!ctx) {
    return (
      <main className="app-canvas min-h-screen flex items-center justify-center text-foreground px-4 py-8 font-sans">
        <div className="surface-card w-full max-w-md rounded-2xl p-7 text-center space-y-4">
          <h1 className="text-lg font-bold tracking-[-0.02em]">Dish Not Found</h1>
          <p className="text-sm text-muted-foreground">
            This menu item may have been updated or removed.
          </p>
          <Link
            href={`/c/${encodeURIComponent(code)}`}
            className="inline-flex h-10 px-5 rounded-full bg-foreground text-background hover:bg-foreground/90 text-xs font-semibold items-center justify-center transition-colors"
          >
            Back to Menu
          </Link>
        </div>
      </main>
    );
  }

  return (
    <DishDetailView
      cardCode={ctx.code}
      workspaceName={ctx.workspaceName}
      sectionTitle={ctx.sectionTitle}
      themePreset={ctx.themePreset}
      item={ctx.item}
    />
  );
}
