import { NextRequest, NextResponse } from 'next/server';
import { verifyEngineTriggerSecret } from '@/lib/server/auth';
import { runSpacedDispatchTick } from '@/lib/server/spacedDispatchWorker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const authFailure = verifyEngineTriggerSecret(req);
  if (authFailure) return authFailure;

  try {
    const summary = await runSpacedDispatchTick();
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    console.error('Internal spaced dispatch tick failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Dispatch tick failed' }, { status: 500 });
  }
}
