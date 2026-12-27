import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadAuthorizedWorkspace, requireAuth } from '@/lib/server/auth';
import { getPrismaErrorCode } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

function detectImageMimeFromMagicBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" at 0..3 and "WEBP" at 8..11
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Content-addressed (SHA-256) venue image upload endpoint.
 * Validates real image magic bytes (JPEG/PNG/WebP only — blocks SVG/HTML/scripts)
 * and deduplicates identical uploads automatically.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { workspaceId } = await params;

  try {
    const workspace = await loadAuthorizedWorkspace(workspaceId, auth.ctx);
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const formData = await req.formData();
    const entry = formData.get('file');
    if (!(entry instanceof File)) {
      return NextResponse.json({ error: 'Missing image file.' }, { status: 400 });
    }

    if (entry.size === 0) {
      return NextResponse.json({ error: 'Uploaded file is empty.' }, { status: 400 });
    }

    if (entry.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Image must be 2 MB or smaller after compression.' },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await entry.arrayBuffer());
    const mimeType = detectImageMimeFromMagicBytes(buffer);
    if (!mimeType) {
      return NextResponse.json(
        { error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.' },
        { status: 400 }
      );
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const url = `/api/media/${sha256}`;

    const existing = await prisma.venueMedia.findUnique({
      where: { sha256 },
      select: { sha256: true, workspaceId: true, mimeType: true, sizeBytes: true },
    });

    if (existing) {
      await prisma.$transaction(async (tx) => {
        if (existing.workspaceId === null) {
          await tx.venueMedia.updateMany({
            where: { sha256, workspaceId: null },
            data: { workspaceId: workspace.id },
          });
        }
        await tx.auditLog.create({
          data: {
            workspaceId: workspace.id,
            actorUserId: auth.ctx.id,
            action: 'workspace.media_uploaded',
            targetType: 'VenueMedia',
            targetId: sha256,
            metadata: {
              sha256,
              mimeType: existing.mimeType,
              sizeBytes: existing.sizeBytes,
              deduplicated: true,
            },
          },
        });
      });

      return NextResponse.json({
        sha256: existing.sha256,
        url,
        mimeType: existing.mimeType,
        sizeBytes: existing.sizeBytes,
        deduplicated: true,
      });
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.venueMedia.create({
          data: {
            sha256,
            workspaceId: workspace.id,
            mimeType,
            sizeBytes: buffer.byteLength,
            data: buffer,
          },
        });

        await tx.auditLog.create({
          data: {
            workspaceId: workspace.id,
            actorUserId: auth.ctx.id,
            action: 'workspace.media_uploaded',
            targetType: 'VenueMedia',
            targetId: sha256,
            metadata: {
              sha256,
              mimeType,
              sizeBytes: buffer.byteLength,
            },
          },
        });
      });
    } catch (err: unknown) {
      // Handle simultaneous upload of the exact same photo cleanly.
      if (getPrismaErrorCode(err) === 'P2002') {
        return NextResponse.json({
          sha256,
          url,
          mimeType,
          sizeBytes: buffer.byteLength,
          deduplicated: true,
        });
      }
      throw err;
    }

    return NextResponse.json(
      {
        sha256,
        url,
        mimeType,
        sizeBytes: buffer.byteLength,
        deduplicated: false,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Venue media upload failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Unable to upload photo right now.' }, { status: 500 });
  }
}
