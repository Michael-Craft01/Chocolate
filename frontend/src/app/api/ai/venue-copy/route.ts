import OpenAI from 'openai';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type CopyKind = 'tagline' | 'dish_description' | 'event_description' | 'perk_description';

const ALLOWED_KINDS = new Set<CopyKind>([
  'tagline',
  'dish_description',
  'event_description',
  'perk_description',
]);

function cleanPlainText(raw: string): string {
  return raw
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\|channel>thought[\s\S]*?<channel\|>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function buildInstruction(input: {
  kind: CopyKind;
  venueName: string;
  title?: string;
  sectionTitle?: string;
  dateLabel?: string;
  draft?: string;
}): string {
  const ctx: string[] = [`Venue: ${input.venueName}`];
  if (input.sectionTitle) ctx.push(`Category: ${input.sectionTitle}`);
  if (input.title) ctx.push(`Title: ${input.title}`);
  if (input.dateLabel) ctx.push(`Date/Time: ${input.dateLabel}`);
  if (input.draft) ctx.push(`Rough draft: ${input.draft}`);

  switch (input.kind) {
    case 'tagline':
      return `${ctx.join('\n')}\n\nWrite ONE crisp, appealing restaurant tagline (8 to 14 words). Plain text only, no quotes, no markdown, no hashtags.`;
    case 'dish_description':
      return `${ctx.join('\n')}\n\nWrite ONE appetizing, concise menu description (1 to 2 short sentences, max 190 characters). Plain text only, no quotes, no emojis, no markdown.`;
    case 'event_description':
      return `${ctx.join('\n')}\n\nWrite ONE punchy promo description for this venue event or special (1 to 2 short sentences, max 200 characters). Plain text only, no quotes, no emojis, no markdown.`;
    case 'perk_description':
      return `${ctx.join('\n')}\n\nWrite ONE short, inviting description for joining the venue's VIP Club to claim this perk (max 160 characters). Plain text only, no quotes, no emojis, no markdown.`;
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'AI writing helper is not configured (GEMINI_API_KEY missing).' },
      { status: 503 }
    );
  }

  const bodyRes = await readJsonObject(req, 16 * 1024);
  if (bodyRes.error !== null) {
    return NextResponse.json({ error: bodyRes.error }, { status: 400 });
  }
  const body = bodyRes.data;

  const kind = typeof body.kind === 'string' ? (body.kind.trim() as CopyKind) : null;
  if (!kind || !ALLOWED_KINDS.has(kind)) {
    return NextResponse.json({ error: 'Invalid copy kind.' }, { status: 400 });
  }

  const venueName =
    typeof body.venueName === 'string' ? body.venueName.trim().slice(0, 120) : '';
  if (!venueName) {
    return NextResponse.json({ error: 'venueName is required.' }, { status: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : undefined;
  const sectionTitle =
    typeof body.sectionTitle === 'string' ? body.sectionTitle.trim().slice(0, 80) : undefined;
  const dateLabel =
    typeof body.dateLabel === 'string' ? body.dateLabel.trim().slice(0, 80) : undefined;
  const draft = typeof body.draft === 'string' ? body.draft.trim().slice(0, 300) : undefined;

  if (kind !== 'tagline' && !title && !draft) {
    return NextResponse.json(
      { error: 'Enter a name/title first so AI can write the description.' },
      { status: 400 }
    );
  }

  try {
    const client = new OpenAI({
      apiKey,
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      timeout: 25_000,
    });

    const response = await client.chat.completions.create({
      model: 'gemma-4-26b-a4b-it',
      messages: [
        {
          role: 'system',
          content:
            'You are a concise hospitality copywriter. Output ONLY the final copy in plain text. No quotes, no markdown, no bullets, no reasoning.',
        },
        {
          role: 'user',
          content: buildInstruction({ kind, venueName, title, sectionTitle, dateLabel, draft }),
        },
      ],
      temperature: 0.6,
      max_tokens: 800,
    });

    const text = cleanPlainText(response.choices[0]?.message?.content ?? '');
    if (!text) {
      return NextResponse.json({ error: 'AI returned empty copy. Try again.' }, { status: 502 });
    }

    return NextResponse.json({ text });
  } catch (err) {
    console.error('venue-copy AI error:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Could not generate copy right now. Try again.' },
      { status: 502 }
    );
  }
}
