import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/server/auth';
import { runSpacedDispatchTick } from '@/lib/server/spacedDispatchWorker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const summary = await runSpacedDispatchTick();
    await prisma.auditLog.create({
      data: {
        actorUserId: auth.ctx.id,
        action: 'dispatch.manual_tick',
        targetType: 'System',
        targetId: 'spacedDispatchWorker',
        metadata: summary as unknown as object,
      },
    });
    return NextResponse.json(summary);
  } catch (err) {
    console.error('Manual dispatch tick failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
