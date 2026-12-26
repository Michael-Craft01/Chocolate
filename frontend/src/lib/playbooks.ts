/**
 * Reusable campaign playbooks & ClientWorkspace hydration helpers.
 * Single source of truth shared between server API routes and the 2-click Campaign Launcher UI.
 */

export type PlaybookAudience = 'DISCOVERY_ONLY' | 'VIP_ONLY' | 'BOTH';
export type PlaybookTone = 'PROFESSIONAL' | 'DIRECT' | 'FRIENDLY' | 'EDUCATIONAL';
export type PlaybookBusinessSize = 'SMALL' | 'MEDIUM' | 'LARGE' | 'ANY';

export interface CampaignPlaybook {
  id: string;
  title: string;
  shortDescription: string;
  defaultAudience: PlaybookAudience;
  defaultTone: PlaybookTone;
  defaultBusinessSize: PlaybookBusinessSize;
  campaignNameSuffix: string;
  defaultProductName: string;
  defaultProductDescription: string;
  defaultTargetPainPoints: string;
  defaultIndustries: string[];
  defaultTargetMarket: string;
}

export interface MicrositeMenuItemLike {
  name?: string | null;
  featured?: boolean | null;
}

export interface MicrositeMenuSectionLike {
  title?: string | null;
  items?: MicrositeMenuItemLike[] | null;
}

export interface MicrositeEventLike {
  title?: string | null;
  dateLabel?: string | null;
}

export interface WorkspaceHydrationContext {
  id: string;
  name: string;
  slug: string;
  industry?: string | null;
  countryCode?: string | null;
  defaultPerkTitle?: string | null;
  primaryQrUrl?: string | null;
  microsite?: {
    tagline?: string | null;
    address?: string | null;
    menuSections?: MicrositeMenuSectionLike[] | null;
    events?: MicrositeEventLike[] | null;
  } | null;
}

export interface CampaignHydrationOverrides {
  name?: string;
  audienceSource?: PlaybookAudience;
  senderName?: string;
  senderRole?: string;
  locations?: string[];
  industries?: string[];
  productName?: string;
  productDescription?: string;
  targetPainPoints?: string;
  outreachTone?: PlaybookTone;
  ctaLink?: string | null;
  targetMarket?: string | null;
  targetBusinessSize?: PlaybookBusinessSize;
}

export interface HydratedCampaignPayload {
  name: string;
  workspaceId: string;
  audienceSource: PlaybookAudience;
  senderName: string;
  senderRole: string;
  companyName: string;
  targetCountry: string;
  locations: string[];
  industries: string[];
  productName: string;
  productDescription: string;
  targetPainPoints: string;
  outreachTone: PlaybookTone;
  ctaLink: string | null;
  targetMarket: string | null;
  targetBusinessSize: PlaybookBusinessSize;
}

export const CAMPAIGN_PLAYBOOKS: readonly CampaignPlaybook[] = [
  {
    id: 'corporate-lunch-platters',
    title: 'Corporate Lunch & Platters',
    shortDescription:
      'Reach nearby offices, banks, law firms, clinics, and NGOs for weekday team lunches and sharing platters.',
    defaultAudience: 'DISCOVERY_ONLY',
    defaultTone: 'DIRECT',
    defaultBusinessSize: 'MEDIUM',
    campaignNameSuffix: 'Corporate Lunch & Platters',
    defaultProductName: 'Weekday Corporate Lunch & Platters',
    defaultProductDescription:
      '{{name}} serves reliable weekday team lunches and executive sharing platters{{highlights}}.{{tagline}} Easy pre-order and menu preview via {{cta}}.',
    defaultTargetPainPoints:
      'Slow lunch turnaround for busy teams, inconsistent catering quality, limited nearby group dining options for meetings and Fridays.',
    defaultIndustries: ['Corporate Offices', 'Banks', 'Law Firms', 'Medical Clinics', 'NGOs'],
    defaultTargetMarket:
      'Local offices, financial firms, legal practices, NGOs, and medical clinics within easy reach for team lunch orders and Friday office platters.',
  },
  {
    id: 'private-dining-events',
    title: 'Private Dining & Group Events',
    shortDescription:
      'Pitch hotels, embassies, corporate HR teams, and event planners for team dinners, launches, and functions.',
    defaultAudience: 'DISCOVERY_ONLY',
    defaultTone: 'PROFESSIONAL',
    defaultBusinessSize: 'MEDIUM',
    campaignNameSuffix: 'Private Dining & Events',
    defaultProductName: 'Private Dining & Group Hosting',
    defaultProductDescription:
      'Book private tables, executive dinners, and hosted group events at {{name}}{{highlights}}.{{tagline}} Explore the menu and reserve via {{cta}}.',
    defaultTargetPainPoints:
      'Difficulty finding polished, dependable venues for corporate dinners, visiting executives, celebrations, and hosted client nights.',
    defaultIndustries: ['Hotels', 'Embassies', 'Event Planners', 'Corporate Offices', 'Travel Agencies'],
    defaultTargetMarket:
      'Event planners, embassies, hotels, executive assistants, and corporate HR leads organizing client dinners, workshops, and team celebrations.',
  },
  {
    id: 'slow-day-vip-flash',
    title: 'Slow-Day VIP Flash Offer',
    shortDescription:
      'Bring opted-in VIP Club diners back on quiet midweek days with a featured dish or table perk.',
    defaultAudience: 'VIP_ONLY',
    defaultTone: 'FRIENDLY',
    defaultBusinessSize: 'ANY',
    campaignNameSuffix: 'Midweek VIP Flash',
    defaultProductName: 'Midweek VIP Table Offer',
    defaultProductDescription:
      'Exclusive midweek invite for {{name}} VIP Club guests{{perk}}{{highlights}}. Show your digital pass or browse specials at {{cta}}.',
    defaultTargetPainPoints:
      'Quiet Tuesday and Wednesday dining traffic needing repeat visits from opted-in local guests.',
    defaultIndustries: ['VIP Club Diners'],
    defaultTargetMarket:
      'Opted-in VIP Club guests who scanned a table QR/NFC card and agreed to receive exclusive restaurant updates and perks.',
  },
  {
    id: 'weekend-special-drop',
    title: 'New Menu & Weekend Drop',
    shortDescription:
      'Announce featured dishes or weekend events to both nearby corporate groups and your opted-in VIP Club.',
    defaultAudience: 'BOTH',
    defaultTone: 'FRIENDLY',
    defaultBusinessSize: 'ANY',
    campaignNameSuffix: 'Menu & Weekend Drop',
    defaultProductName: 'Featured Menu & Weekend Specials',
    defaultProductDescription:
      'New highlights are live at {{name}}{{highlights}}{{event}}.{{tagline}} Preview dishes and claim your table via {{cta}}.',
    defaultTargetPainPoints:
      'Low awareness of new menu additions and upcoming weekend nights among nearby teams and repeat guests.',
    defaultIndustries: ['Corporate Offices', 'Gyms', 'Salons', 'Hotels', 'Coworking Spaces'],
    defaultTargetMarket:
      'Nearby offices, lifestyle businesses, and opted-in VIP Club diners looking for standout weekend dining and new dishes.',
  },
  {
    id: 'corporate-catering',
    title: 'Corporate Catering & Recurring Orders',
    shortDescription:
      'Win recurring contracts with schools, hospitals, conference venues, and growing businesses.',
    defaultAudience: 'DISCOVERY_ONLY',
    defaultTone: 'PROFESSIONAL',
    defaultBusinessSize: 'LARGE',
    campaignNameSuffix: 'Corporate Catering',
    defaultProductName: 'Recurring Catering & Event Trays',
    defaultProductDescription:
      'Scheduled catering trays and dependable event supply from {{name}}{{highlights}}.{{tagline}} View our dishes and enquire via {{cta}}.',
    defaultTargetPainPoints:
      'Unreliable catering delivery, lack of menu variety for multi-day workshops, and high stress coordinating recurring staff meals.',
    defaultIndustries: ['Conference Centers', 'Schools', 'Hospitals', 'Corporate Offices', 'Banks'],
    defaultTargetMarket:
      'Schools, conference centers, hospitals, banks, and mid-to-large organizations that host recurring workshops, board meetings, and staff events.',
  },
  {
    id: 'custom',
    title: 'Custom Campaign',
    shortDescription:
      'Start pre-filled with this client’s name, address, menu highlights, and QR microsite link, then edit freely.',
    defaultAudience: 'DISCOVERY_ONLY',
    defaultTone: 'PROFESSIONAL',
    defaultBusinessSize: 'ANY',
    campaignNameSuffix: 'Custom Outreach',
    defaultProductName: 'Featured Dining & Offers',
    defaultProductDescription:
      'Tailored outreach for {{name}}{{highlights}}.{{tagline}} Browse the live menu and connect via {{cta}}.',
    defaultTargetPainPoints:
      'Filling tables consistently and converting nearby businesses and repeat guests.',
    defaultIndustries: ['Corporate Offices', 'Hotels'],
    defaultTargetMarket:
      'Nearby businesses and groups likely to book tables or place group orders.',
  },
] as const;

export function getPlaybookById(id: string | null | undefined): CampaignPlaybook | null {
  if (!id) return null;
  const trimmed = id.trim();
  return CAMPAIGN_PLAYBOOKS.find((p) => p.id === trimmed) ?? null;
}

const DEFAULT_COUNTRY_CITY: Record<string, string> = {
  ZW: 'Harare',
  ZA: 'Johannesburg',
  BW: 'Gaborone',
  ZM: 'Lusaka',
  KE: 'Nairobi',
  UK: 'London',
  GB: 'London',
  US: 'New York',
};

/**
 * Extracts clean city/suburb tokens from a venue's microsite address for B2B discovery.
 * Strips leading street numbers and skips empty or purely numeric parts.
 */
export function extractWorkspaceLocations(
  address: string | null | undefined,
  countryCode?: string | null
): string[] {
  const cc = (countryCode || 'ZW').trim().toUpperCase();
  const fallback = [DEFAULT_COUNTRY_CITY[cc] || 'Harare'];

  if (!address || !address.trim()) return fallback;

  const parts = address
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .map((p) => p.replace(/^\d+[a-zA-Z]?\s+/, '').trim())
    .filter((p) => p.length >= 3 && p.length <= 60)
    .filter((p) => !/^(po\s*box|p\.o\.?\s*box|\d+)$/i.test(p))
    .filter((p) => !/\b(road|rd|street|st|avenue|ave|lane|drive|dr|close)\b/i.test(p));

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(part);
    if (unique.length >= 5) break;
  }

  return unique.length > 0 ? unique : fallback;
}

/**
 * Extracts featured dish names (or falls back to the first menu items) for menu-grounded outreach copy.
 */
export function extractFeaturedDishNames(
  menuSections: MicrositeMenuSectionLike[] | null | undefined,
  max = 3
): string[] {
  if (!Array.isArray(menuSections) || max <= 0) return [];

  const featured: string[] = [];
  const fallback: string[] = [];
  const seen = new Set<string>();

  for (const section of menuSections) {
    const items = Array.isArray(section?.items) ? section.items : [];
    for (const item of items) {
      const name = typeof item?.name === 'string' ? item.name.trim() : '';
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (item?.featured) {
        featured.push(name);
      } else {
        fallback.push(name);
      }
    }
  }

  return [...featured, ...fallback].slice(0, max);
}

function interpolateTemplate(
  template: string,
  vars: Record<string, string>
): string {
  return template
    .replace(/\{\{([a-z]+)\}\}/gi, (_match, key: string) => vars[key.toLowerCase()] ?? '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+\./g, '.')
    .trim();
}

function normalizeStringList(
  value: string[] | undefined,
  fallback: string[],
  maxItems = 50
): string[] {
  if (!Array.isArray(value)) return fallback;
  const cleaned = value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && item.length <= 120)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Hydrates a complete, ready-to-save Campaign payload from a Playbook + ClientWorkspace.
 * Explicit overrides always win over derived defaults.
 */
export function hydrateCampaignFromWorkspace(
  playbookId: string | null | undefined,
  workspace: WorkspaceHydrationContext,
  overrides: CampaignHydrationOverrides = {}
): HydratedCampaignPayload {
  const playbook = getPlaybookById(playbookId) ?? CAMPAIGN_PLAYBOOKS[0]!;
  const countryCode = (workspace.countryCode || 'ZW').trim().toUpperCase().slice(0, 2) || 'ZW';
  const derivedLocations = extractWorkspaceLocations(workspace.microsite?.address, countryCode);
  const featuredDishes = extractFeaturedDishNames(workspace.microsite?.menuSections, 3);
  const firstEvent = workspace.microsite?.events?.find((ev) => ev?.title?.trim());
  const ctaLink =
    overrides.ctaLink !== undefined
      ? overrides.ctaLink && overrides.ctaLink.trim()
        ? overrides.ctaLink.trim().slice(0, 500)
        : null
      : workspace.primaryQrUrl || null;

  const taglineText = workspace.microsite?.tagline?.trim();
  const perkText = workspace.defaultPerkTitle?.trim();

  const templateVars: Record<string, string> = {
    name: workspace.name.trim(),
    highlights:
      featuredDishes.length > 0 ? ` — featuring ${featuredDishes.join(', ')}` : '',
    tagline: taglineText ? ` ${taglineText.replace(/\.+$/, '')}.` : '',
    perk: perkText ? ` (${perkText})` : '',
    event: firstEvent?.title?.trim()
      ? ` — upcoming: ${firstEvent.title.trim()}${firstEvent.dateLabel?.trim() ? ` (${firstEvent.dateLabel.trim()})` : ''}`
      : '',
    cta: ctaLink || `${workspace.name.trim()} digital menu`,
  };

  const name = (overrides.name?.trim() || `${workspace.name.trim()} — ${playbook.campaignNameSuffix}`).slice(0, 120);
  const senderName = (overrides.senderName?.trim() || `${workspace.name.trim()} Team`).slice(0, 120);
  const senderRole = (overrides.senderRole?.trim() || 'Hospitality & Bookings').slice(0, 120);
  const productName = (overrides.productName?.trim() || playbook.defaultProductName).slice(0, 120);
  const productDescription = (
    overrides.productDescription?.trim() ||
    interpolateTemplate(playbook.defaultProductDescription, templateVars)
  ).slice(0, 2000);
  const targetPainPoints = (
    overrides.targetPainPoints?.trim() || playbook.defaultTargetPainPoints
  ).slice(0, 2000);
  const targetMarket = (
    overrides.targetMarket !== undefined
      ? overrides.targetMarket?.trim() || null
      : playbook.defaultTargetMarket
  );

  return {
    name,
    workspaceId: workspace.id,
    audienceSource: overrides.audienceSource ?? playbook.defaultAudience,
    senderName,
    senderRole,
    companyName: workspace.name.trim().slice(0, 120),
    targetCountry: countryCode,
    locations: normalizeStringList(overrides.locations, derivedLocations),
    industries: normalizeStringList(overrides.industries, [...playbook.defaultIndustries]),
    productName,
    productDescription: productDescription || productName,
    targetPainPoints,
    outreachTone: overrides.outreachTone ?? playbook.defaultTone,
    ctaLink,
    targetMarket: targetMarket ? targetMarket.slice(0, 2000) : null,
    targetBusinessSize: overrides.targetBusinessSize ?? playbook.defaultBusinessSize,
  };
}
