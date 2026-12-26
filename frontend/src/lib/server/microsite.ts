/**
 * Strict validation, sanitization, and normalization for per-restaurant
 * NFC/QR microsite configuration stored in ClientWorkspace.micrositeConfig.
 */

export interface VenueMenuItem {
  name: string;
  description: string | null;
  price: string | null;
  tag: string | null;
}

export interface VenueMenuSection {
  title: string;
  items: VenueMenuItem[];
}

export interface VenueEventItem {
  title: string;
  dateLabel: string | null;
  description: string | null;
}

export interface VenueSocialLinks {
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  website: string | null;
  phone: string | null;
}

export interface VenueMicrositeConfig {
  tagline: string | null;
  address: string | null;
  openingHours: string | null;
  menuSections: VenueMenuSection[];
  events: VenueEventItem[];
  socials: VenueSocialLinks;
}

export const EMPTY_MICROSITE_CONFIG: VenueMicrositeConfig = {
  tagline: null,
  address: null,
  openingHours: null,
  menuSections: [],
  events: [],
  socials: {
    instagram: null,
    facebook: null,
    tiktok: null,
    website: null,
    phone: null,
  },
};

const PHONE_RE = /^[+\d\s()-]{6,32}$/;

function sanitizeHttpsUrl(
  value: unknown,
  fieldLabel: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${fieldLabel} must be a URL string.` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: `${fieldLabel} must use HTTPS (https://...).` };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: `${fieldLabel} must be a valid HTTPS URL.` };
  }
}

function asOptionalText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function coerceHttpsUrl(value: unknown): string | null {
  const res = sanitizeHttpsUrl(value, 'url');
  return res.ok ? res.value : null;
}

export function validateAndSanitizeMicrosite(
  raw: Record<string, unknown>
):
  | {
      ok: true;
      data: {
        microsite: VenueMicrositeConfig;
        googleReviewUrl?: string | null;
      };
      error?: never;
    }
  | { ok: false; error: string; data?: never } {
  let googleReviewUrl: string | null | undefined = undefined;
  if (raw.googleReviewUrl !== undefined) {
    const check = sanitizeHttpsUrl(raw.googleReviewUrl, 'Google Review URL');
    if (!check.ok) return { ok: false, error: check.error };
    googleReviewUrl = check.value;
  }

  const input =
    raw.microsite && typeof raw.microsite === 'object' && !Array.isArray(raw.microsite)
      ? (raw.microsite as Record<string, unknown>)
      : raw;

  const tagline = asOptionalText(input.tagline, 160);
  const address = asOptionalText(input.address, 200);
  const openingHours = asOptionalText(input.openingHours, 160);

  // Menu sections
  const menuSections: VenueMenuSection[] = [];
  if (input.menuSections !== undefined) {
    if (!Array.isArray(input.menuSections)) {
      return { ok: false, error: 'menuSections must be an array.' };
    }
    if (input.menuSections.length > 12) {
      return { ok: false, error: 'You can add up to 12 menu sections.' };
    }
    for (const rawSection of input.menuSections) {
      if (!rawSection || typeof rawSection !== 'object' || Array.isArray(rawSection)) continue;
      const section = rawSection as Record<string, unknown>;
      const title = asOptionalText(section.title, 80);
      const rawItems = Array.isArray(section.items) ? section.items : [];
      if (rawItems.length > 40) {
        return { ok: false, error: 'Each menu section can have up to 40 items.' };
      }

      const items: VenueMenuItem[] = [];
      for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const item = rawItem as Record<string, unknown>;
        const name = asOptionalText(item.name, 100);
        if (!name) continue;
        items.push({
          name,
          description: asOptionalText(item.description, 300),
          price: asOptionalText(item.price, 32),
          tag: asOptionalText(item.tag, 32),
        });
      }

      if (!title || items.length === 0) continue;
      menuSections.push({ title, items });
    }
  }

  // Upcoming events & news
  const events: VenueEventItem[] = [];
  if (input.events !== undefined) {
    if (!Array.isArray(input.events)) {
      return { ok: false, error: 'events must be an array.' };
    }
    if (input.events.length > 20) {
      return { ok: false, error: 'You can add up to 20 events or news items.' };
    }
    for (const rawEvent of input.events) {
      if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) continue;
      const event = rawEvent as Record<string, unknown>;
      const title = asOptionalText(event.title, 120);
      if (!title) continue;
      events.push({
        title,
        dateLabel: asOptionalText(event.dateLabel, 80),
        description: asOptionalText(event.description, 400),
      });
    }
  }

  // Socials & contact
  const rawSocials =
    input.socials && typeof input.socials === 'object' && !Array.isArray(input.socials)
      ? (input.socials as Record<string, unknown>)
      : {};

  const instagram = sanitizeHttpsUrl(rawSocials.instagram, 'Instagram URL');
  if (!instagram.ok) return { ok: false, error: instagram.error };
  const facebook = sanitizeHttpsUrl(rawSocials.facebook, 'Facebook URL');
  if (!facebook.ok) return { ok: false, error: facebook.error };
  const tiktok = sanitizeHttpsUrl(rawSocials.tiktok, 'TikTok URL');
  if (!tiktok.ok) return { ok: false, error: tiktok.error };
  const website = sanitizeHttpsUrl(rawSocials.website, 'Website URL');
  if (!website.ok) return { ok: false, error: website.error };

  let phone: string | null = null;
  if (rawSocials.phone !== undefined && rawSocials.phone !== null && rawSocials.phone !== '') {
    if (typeof rawSocials.phone !== 'string') {
      return { ok: false, error: 'Venue phone must be text.' };
    }
    const trimmed = rawSocials.phone.trim();
    if (trimmed) {
      if (!PHONE_RE.test(trimmed)) {
        return { ok: false, error: 'Venue phone format is invalid.' };
      }
      phone = trimmed;
    }
  }

  return {
    ok: true,
    data: {
      googleReviewUrl,
      microsite: {
        tagline,
        address,
        openingHours,
        menuSections,
        events,
        socials: {
          instagram: instagram.value,
          facebook: facebook.value,
          tiktok: tiktok.value,
          website: website.value,
          phone,
        },
      },
    },
  };
}

/**
 * Safely hydrates stored ClientWorkspace.micrositeConfig JSON for SSR/client rendering.
 * Never throws and always drops unsafe non-HTTPS URLs.
 */
export function normalizeStoredMicrosite(raw: unknown): VenueMicrositeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...EMPTY_MICROSITE_CONFIG,
      socials: { ...EMPTY_MICROSITE_CONFIG.socials },
    };
  }

  const obj = raw as Record<string, unknown>;
  const menuSections: VenueMenuSection[] = [];
  if (Array.isArray(obj.menuSections)) {
    for (const rawSection of obj.menuSections.slice(0, 12)) {
      if (!rawSection || typeof rawSection !== 'object' || Array.isArray(rawSection)) continue;
      const section = rawSection as Record<string, unknown>;
      const title = asOptionalText(section.title, 80);
      if (!title || !Array.isArray(section.items)) continue;
      const items: VenueMenuItem[] = [];
      for (const rawItem of section.items.slice(0, 40)) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const item = rawItem as Record<string, unknown>;
        const name = asOptionalText(item.name, 100);
        if (!name) continue;
        items.push({
          name,
          description: asOptionalText(item.description, 300),
          price: asOptionalText(item.price, 32),
          tag: asOptionalText(item.tag, 32),
        });
      }
      if (items.length > 0) menuSections.push({ title, items });
    }
  }

  const events: VenueEventItem[] = [];
  if (Array.isArray(obj.events)) {
    for (const rawEvent of obj.events.slice(0, 20)) {
      if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) continue;
      const event = rawEvent as Record<string, unknown>;
      const title = asOptionalText(event.title, 120);
      if (!title) continue;
      events.push({
        title,
        dateLabel: asOptionalText(event.dateLabel, 80),
        description: asOptionalText(event.description, 400),
      });
    }
  }

  const rawSocials =
    obj.socials && typeof obj.socials === 'object' && !Array.isArray(obj.socials)
      ? (obj.socials as Record<string, unknown>)
      : {};
  const rawPhone = typeof rawSocials.phone === 'string' ? rawSocials.phone.trim() : '';

  return {
    tagline: asOptionalText(obj.tagline, 160),
    address: asOptionalText(obj.address, 200),
    openingHours: asOptionalText(obj.openingHours, 160),
    menuSections,
    events,
    socials: {
      instagram: coerceHttpsUrl(rawSocials.instagram),
      facebook: coerceHttpsUrl(rawSocials.facebook),
      tiktok: coerceHttpsUrl(rawSocials.tiktok),
      website: coerceHttpsUrl(rawSocials.website),
      phone: rawPhone && PHONE_RE.test(rawPhone) ? rawPhone : null,
    },
  };
}
