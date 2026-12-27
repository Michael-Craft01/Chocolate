/**
 * Shared helpers for keeping B2B cold outreach copy and VIP warm return invites
 * cleanly separated within Campaign.productDescription (no schema migration needed).
 */

export type CampaignAudienceMode = 'DISCOVERY_ONLY' | 'VIP_ONLY' | 'BOTH';

export const VIP_MESSAGE_MARKER = '\n\n[VIP_MESSAGE]\n';

const GREETING_RE = /^(hi|hey|hello|dear)\b/i;
const SIGNOFF_RE =
  /(hope to see you|see you soon|see you there|see you tonight|see you today|we look forward to seeing you)[^.!?]*[.!?]*$/i;
const OPT_OUT_RE = /reply\s+stop/i;

export function splitCampaignOfferCopy(raw: string | null | undefined): {
  b2bOffer: string;
  vipMessage: string | null;
} {
  const value = typeof raw === 'string' ? raw : '';
  const idx = value.indexOf('[VIP_MESSAGE]');
  if (idx === -1) {
    return { b2bOffer: value.trim(), vipMessage: null };
  }

  const b2bOffer = value.slice(0, idx).trim();
  const afterMarker = value.slice(idx + '[VIP_MESSAGE]'.length).trim();
  return {
    b2bOffer,
    vipMessage: afterMarker || null,
  };
}

export function composeCampaignOfferCopy(input: {
  audienceSource: CampaignAudienceMode;
  b2bOffer?: string;
  vipMessage?: string;
}): string {
  const b2b = (input.b2bOffer || '').trim();
  const vip = (input.vipMessage || '').trim();

  if (input.audienceSource === 'VIP_ONLY') {
    return vip || b2b;
  }

  if (input.audienceSource === 'DISCOVERY_ONLY') {
    return b2b;
  }

  // BOTH — keep both messages distinctly delimited
  if (b2b && vip) {
    return `${b2b}${VIP_MESSAGE_MARKER}${vip}`;
  }
  return b2b || vip;
}

export function buildDishHook(dishes: string[]): string | null {
  const clean = dishes
    .map((d) => (typeof d === 'string' ? d.trim() : ''))
    .filter(Boolean)
    .slice(0, 3);

  if (clean.length === 0) return null;
  if (clean.length === 1) return `Since you love ${clean[0]}`;
  if (clean.length === 2) return `Since you love ${clean[0]} & ${clean[1]}`;
  return `Since you love ${clean[0]}, ${clean[1]} & ${clean[2]}`;
}

function ensureSentenceEnd(text: string): string {
  const trimmed = text.trim().replace(/[.!?\s]+$/g, (match) => {
    const clean = match.trim();
    if (!clean) return '';
    return clean.slice(-1);
  });
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function renderVipCampaignMessage(input: {
  guestName?: string | null;
  venueName: string;
  favoriteDishes?: string[];
  vipMessage?: string | null;
  fallbackOfferTitle?: string | null;
  includeOptOut?: boolean;
}): string {
  const name = input.guestName?.trim() || 'there';
  const venue = input.venueName.trim() || 'our venue';
  const cleanDishes = (input.favoriteDishes || [])
    .map((d) => (typeof d === 'string' ? d.trim() : ''))
    .filter(Boolean)
    .slice(0, 3);
  const dishHook = buildDishHook(cleanDishes);

  let rawMessage = (input.vipMessage || '').trim();
  rawMessage = rawMessage
    .replace(/\{\{\s*name\s*\}\}|\{\s*name\s*\}/gi, name)
    .replace(/\{\{\s*venue\s*\}\}|\{\s*venue\s*\}/gi, venue)
    .replace(/\s{2,}/g, ' ')
    .trim();

  const lowerMsg = rawMessage.toLowerCase();
  const mentionsAnyDish =
    cleanDishes.length > 0 && cleanDishes.some((dish) => lowerMsg.includes(dish.toLowerCase()));

  let body: string;

  if (rawMessage && GREETING_RE.test(rawMessage)) {
    body = ensureSentenceEnd(rawMessage);
    if (dishHook && !mentionsAnyDish) {
      const signoffMatch = body.match(SIGNOFF_RE);
      if (signoffMatch && signoffMatch.index !== undefined) {
        const before = body.slice(0, signoffMatch.index).trim();
        const signoff = body.slice(signoffMatch.index).trim();
        const lowerSignoff = signoff.charAt(0).toLowerCase() + signoff.slice(1);
        body = `${before} ${dishHook}, ${lowerSignoff}`;
      } else {
        body = `${body} ${dishHook}, we'd love to see you back!`;
      }
    }
  } else {
    const fallback = (input.fallbackOfferTitle || '').trim();
    const coreText = ensureSentenceEnd(
      rawMessage || fallback || 'We have something special waiting for you today'
    );

    if (dishHook && !mentionsAnyDish) {
      body = `Hi ${name}, come in again at ${venue}! ${coreText} ${dishHook}, hope to see you!`;
    } else {
      const hasSignoff = SIGNOFF_RE.test(coreText);
      body = hasSignoff
        ? `Hi ${name}, come in again at ${venue}! ${coreText}`
        : `Hi ${name}, come in again at ${venue}! ${coreText} Hope to see you!`;
    }
  }

  body = body.replace(/\.\./g, '.').replace(/!\./g, '!').replace(/\s{2,}/g, ' ').trim();

  if (input.includeOptOut !== false && !OPT_OUT_RE.test(body)) {
    body = `${body} Reply STOP anytime to opt out.`;
  }

  return body;
}
