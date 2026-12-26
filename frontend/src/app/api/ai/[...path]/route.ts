import { NextRequest, NextResponse } from 'next/server';

import { aiService } from '@/lib/ai-service';
import { getAuthUser, authError } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;

  if (path.length !== 1 || path[0] !== 'refine') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const user = await getAuthUser(req);
  if (!user) return authError();

  try {
    const body = await req.json();
    const { field, value, context } = body ?? {};

    if (!field || typeof field !== 'string') {
      return NextResponse.json(
        { error: 'field is required and must be a string' },
        { status: 400 }
      );
    }
    if (field.length > 200) {
      return NextResponse.json({ error: 'field name too long' }, { status: 400 });
    }
    if (value && typeof value !== 'string') {
      return NextResponse.json({ error: 'value must be a string' }, { status: 400 });
    }
    const safeValue = typeof value === 'string' ? value.slice(0, 5000) : '';
    const safeField = field.replace(/[<>{}|`]/g, '').slice(0, 200);

    const safeContext: Record<string, unknown> = {};
    if (context && typeof context === 'object' && !Array.isArray(context)) {
      const BLOCKED = /webhook|password|secret|token|key|api|bearer|auth|credential/i;
      for (const [k, v] of Object.entries(context as Record<string, unknown>)) {
        if (!BLOCKED.test(k)) safeContext[k] = v;
      }
    }

    const refined = await aiService.refineInput(safeField, safeValue, safeContext);
    return NextResponse.json({ refined });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Internal Server Error';
    console.error('[Next AI /refine] Error for user', user.id, ':', msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
