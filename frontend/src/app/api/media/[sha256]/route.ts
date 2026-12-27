import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SHA256_RE = /^[0-9a-f]{64}$/;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Serves content-addressed venue photos immutably by SHA-256 hash.
 * Protected against MIME sniffing and active content execution via strict headers.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sha256: string }> }
) {
  const { sha256: rawHash } = await params;
  const sha256 = (rawHash || '').trim().toLowerCase();

  if (!SHA256_RE.test(sha256)) {
    return NextResponse.json({ error: 'Invalid media identifier' }, { status: 400 });
  }

  const etag = `"${sha256}"`;
  const ifNoneMatch = req.headers.get('if-none-match');
  const matchesEtag =
    typeof ifNoneMatch === 'string' &&
    ifNoneMatch
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''))
      .some((tag) => tag === etag || tag === '*');

  try {
    if (matchesEtag) {
      // Lightweight existence check without transferring the BYTEA payload from Postgres.
      const exists = await prisma.venueMedia.findUnique({
        where: { sha256 },
        select: { mimeType: true },
      });
      if (!exists || !ALLOWED_MIME_TYPES.has(exists.mimeType)) {
        return NextResponse.json({ error: 'Media not found' }, { status: 404 });
      }
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const record = await prisma.venueMedia.findUnique({
      where: { sha256 },
      select: { mimeType: true, data: true },
    });

    if (!record || !ALLOWED_MIME_TYPES.has(record.mimeType)) {
      return NextResponse.json({ error: 'Media not found' }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(record.data), {
      status: 200,
      headers: {
        'Content-Type': record.mimeType,
        ETag: etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    });
  } catch (err) {
    console.error('Failed serving venue media:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
