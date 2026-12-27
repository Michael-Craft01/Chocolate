import OpenAI from 'openai';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { readJsonObject } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type CopyKind =
  | 'tagline'
  | 'dish_description'
  | 'event_description'
  | 'perk_description'
  | 'campaign_offer'
  | 'vip_campaign_message';

const ALLOWED_KINDS = new Set<CopyKind>([
  'tagline',
  'dish_description',
  'event_description',
  'perk_description',
  'campaign_offer',
  'vip_campaign_message',
]);

const ALLOWED_AUDIENCES = new Set(['DISCOVERY_ONLY', 'VIP_ONLY', 'BOTH']);
const ALLOWED_TONES = new Set(['PROFESSIONAL', 'DIRECT', 'FRIENDLY', 'EDUCATIONAL']);

function cleanPlainText(raw: string, maxLen = 300): string {
  return raw
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\|channel>thought[\s\S]*?<channel\|>/gi, '')
    .replace(/<thought>[\s\S]*$/gi, '')
    .replace(/<thinking>[\s\S]*$/gi, '')
    .replace(/<\|channel>thought[\s\S]*$/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

interface AiErrorInfo {
  status?: number;
  name: string;
  message: string;
  isAuthError: boolean;
  isTimeout: boolean;
  isRateLimit: boolean;
}

function classifyAiError(err: unknown): AiErrorInfo {
  const obj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  const name = typeof obj.name === 'string' ? obj.name : err instanceof Error ? err.name : 'Error';
  const rawMessage =
    typeof obj.message === 'string' ? obj.message : err instanceof Error ? err.message : String(err);
  const message = rawMessage.slice(0, 300);
  const isAuthError =
    status === 401 ||
    status === 403 ||
    (status === 400 && /api[\s_-]*key|invalid_argument.*key/i.test(message));
  const isTimeout =
    name === 'AbortError' ||
    name === 'APIConnectionTimeoutError' ||
    /timed?\s*out|abort/i.test(message);
  const isRateLimit = status === 429 || obj.code === 'rate_limit_exceeded';

  return { status, name, message, isAuthError, isTimeout, isRateLimit };
}

function buildInstruction(input: {
  kind: CopyKind;
  venueName: string;
  title?: string;
  sectionTitle?: string;
  dateLabel?: string;
  draft?: string;
  audience?: string;
  tone?: string;
}): string {
  const ctx: string[] = [`Venue: ${input.venueName}`];
  if (input.sectionTitle) ctx.push(`Category: ${input.sectionTitle}`);
  if (input.title) ctx.push(`Title: ${input.title}`);
  if (input.dateLabel) ctx.push(`Date/Time: ${input.dateLabel}`);
  if (input.audience) {
    const audienceLabel =
      input.audience === 'VIP_ONLY'
        ? 'Opted-in VIP Club diners'
        : input.audience === 'BOTH'
          ? 'Nearby local businesses and opted-in VIP Club diners'
          : 'Nearby local businesses (B2B group orders and events)';
    ctx.push(`Audience: ${audienceLabel}`);
  }
  if (input.tone) ctx.push(`Tone: ${input.tone}`);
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
    case 'vip_campaign_message':
      return `${ctx.join('\n')}\n\nWrite ONE warm, friendly WhatsApp return invite to a known past VIP diner (max 320 characters). Start with "Hi {{name}},", welcome them back to ${input.venueName} with the details from the title/draft (e.g. what is happening today or this week), and close warmly like "Hope to see you!". Plain text only, no quotes, no markdown, no hashtags, no emojis, no corporate jargon, and no URLs or links.`;
    case 'campaign_offer':
      if (input.audience === 'VIP_ONLY') {
        return `${ctx.join('\n')}\n\nWrite ONE warm, friendly WhatsApp return invite to a known past VIP diner (max 320 characters). Start with "Hi {{name}},", welcome them back to ${input.venueName} with the details from the title/draft (e.g. what is happening today or this week), and close warmly like "Hope to see you!". Plain text only, no quotes, no markdown, no hashtags, no emojis, no corporate jargon, and no URLs or links.`;
      }
      return `${ctx.join('\n')}\n\nWrite a sharp, professional cold B2B WhatsApp invitation (2 to 3 short sentences, max 360 characters) pitched to nearby corporate teams, offices, or groups for ${input.venueName} using the title, draft details, and tone. Plain text only, no quotes, no markdown, no hashtags, no emojis, and do NOT invent or include any URLs or links.`;
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_AI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'AI writing helper is not configured (GEMINI_API_KEY missing in Vercel).' },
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
  const isLongCopy = kind === 'campaign_offer' || kind === 'vip_campaign_message';
  const draft =
    typeof body.draft === 'string'
      ? body.draft.trim().slice(0, isLongCopy ? 1000 : 300)
      : undefined;
  const rawAudience = typeof body.audience === 'string' ? body.audience.trim().toUpperCase() : '';
  const audience = ALLOWED_AUDIENCES.has(rawAudience) ? rawAudience : undefined;
  const rawTone = typeof body.tone === 'string' ? body.tone.trim().toUpperCase() : '';
  const tone = ALLOWED_TONES.has(rawTone) ? rawTone : undefined;

  if (kind !== 'tagline' && !title && !draft) {
    return NextResponse.json(
      { error: 'Enter a name/title first so AI can write the description.' },
      { status: 400 }
    );
  }

  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [configuredModel, 'gemma-4-26b-a4b-it', 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  const client = new OpenAI({
    apiKey,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    maxRetries: 0,
  });

  const instruction = buildInstruction({
    kind,
    venueName,
    title,
    sectionTitle,
    dateLabel,
    draft,
    audience,
    tone,
  });
  const deadline = Date.now() + 26_000;
  let lastError: AiErrorInfo | null = null;
  let hadEmptyResponse = false;

  for (const model of models) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 1_500) {
      if (!lastError) {
        lastError = {
          name: 'AbortError',
          message: 'Request deadline reached before completing.',
          isAuthError: false,
          isTimeout: true,
          isRateLimit: false,
        };
      }
      break;
    }

    try {
      const response = await client.chat.completions.create(
        {
          model,
          messages: [
            {
              role: 'system',
              content:
                'You are a concise hospitality copywriter. Output ONLY the final copy in plain text. No quotes, no markdown, no bullets, no reasoning.',
            },
            {
              role: 'user',
              content: instruction,
            },
          ],
          temperature: 0.6,
          max_tokens: 2000,
        },
        { timeout: Math.min(12_000, remainingMs) }
      );

      const text = cleanPlainText(
        response.choices[0]?.message?.content ?? '',
        isLongCopy ? 500 : 300
      );
      if (text) {
        return NextResponse.json({ text, model });
      }

      hadEmptyResponse = true;
      console.warn(`venue-copy AI empty response (model=${model})`);
    } catch (err) {
      const info = classifyAiError(err);
      lastError = info;
      console.error(
        `venue-copy AI error (model=${model}, status=${info.status ?? 'unknown'}, name=${info.name}):`,
        info.message
      );

      if (info.isAuthError) {
        return NextResponse.json(
          { error: 'Gemini API key is invalid or unauthorized. Check GEMINI_API_KEY in Vercel.' },
          { status: 502 }
        );
      }
    }
  }

  if (lastError?.isRateLimit) {
    return NextResponse.json(
      { error: 'AI rate limit or quota reached. Wait a moment and try again.' },
      { status: 502 }
    );
  }
  if (lastError?.isTimeout) {
    return NextResponse.json(
      { error: 'AI request timed out. Try again.' },
      { status: 502 }
    );
  }
  if (hadEmptyResponse && !lastError) {
    return NextResponse.json(
      { error: 'AI returned empty copy. Try again.' },
      { status: 502 }
    );
  }

  return NextResponse.json(
    {
      error: lastError?.status
        ? `AI write failed (status ${lastError.status}). Check Vercel function logs.`
        : hadEmptyResponse
          ? 'AI returned empty copy. Try again.'
          : 'AI write failed. Check Vercel function logs.',
    },
    { status: 502 }
  );
}
