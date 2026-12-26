import type { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaErrorCode } from './http';
import { generateQrSlug, isValidQrSlug } from './qrHelpers';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface WorkspaceQrSeed {
  id: string;
  slug: string;
  defaultPerkTitle?: string | null;
  defaultPerkTerms?: string | null;
}

const DEFAULT_PERK_TITLE = 'VIP Club Perk';
const DEFAULT_PERK_DESCRIPTION =
  'Join our VIP Club for exclusive offers, priority updates, and birthday treats.';

const QR_INCLUDE = {
  _count: { select: { subscribers: true, vouchers: true } },
} as const;

export type EnsuredWorkspaceQr = Prisma.QrCodeGetPayload<{ include: typeof QR_INCLUDE }>;

/**
 * Ensures every business workspace has one active uniform NFC/QR card linked
 * to its venue microsite. Reuses the newest active card when one already exists.
 */
export async function ensureWorkspaceQrCode(
  db: DbClient,
  workspace: WorkspaceQrSeed
): Promise<EnsuredWorkspaceQr> {
  const existing = await db.qrCode.findFirst({
    where: { workspaceId: workspace.id, isActive: true },
    orderBy: { createdAt: 'desc' },
    include: QR_INCLUDE,
  });
  if (existing) return existing;

  const candidate = workspace.slug.trim().toLowerCase();
  const preferredCode = isValidQrSlug(candidate) ? candidate : generateQrSlug(workspace.slug);
  const perkTitle = workspace.defaultPerkTitle?.trim() || DEFAULT_PERK_TITLE;
  const termsText = workspace.defaultPerkTerms?.trim() || null;

  try {
    return await db.qrCode.create({
      data: {
        workspaceId: workspace.id,
        label: 'Main Card',
        code: preferredCode,
        perkTitle,
        perkDescription: DEFAULT_PERK_DESCRIPTION,
        termsText,
      },
      include: QR_INCLUDE,
    });
  } catch (err) {
    if (getPrismaErrorCode(err) !== 'P2002') {
      throw err;
    }

    const raceWinner = await db.qrCode.findFirst({
      where: { workspaceId: workspace.id, isActive: true },
      orderBy: { createdAt: 'desc' },
      include: QR_INCLUDE,
    });
    if (raceWinner) return raceWinner;

    return await db.qrCode.create({
      data: {
        workspaceId: workspace.id,
        label: 'Main Card',
        code: generateQrSlug(workspace.slug),
        perkTitle,
        perkDescription: DEFAULT_PERK_DESCRIPTION,
        termsText,
      },
      include: QR_INCLUDE,
    });
  }
}
