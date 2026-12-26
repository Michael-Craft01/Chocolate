import type { VenueThemePreset } from '@/lib/server/microsite';

export interface VenueThemePalette {
  id: VenueThemePreset;
  label: string;
  swatchBg: string;
  swatchAccent: string;
  pageBg: string;
  pageBackdrop: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  accentBg: string;
  accentText: string;
  accentSoft: string;
  heroGradient: string;
  heroTitle: string;
  cardDarkBg: string;
  cardDarkBorder: string;
  cardDarkText: string;
  cardDarkMuted: string;
  ctaPillBg: string;
  ctaPillText: string;
  inputBg: string;
  glassBg: string;
  glassBorder: string;
  glassDarkBg: string;
  glassDarkBorder: string;
  dockBg: string;
  dockActionBg: string;
  dockActionIcon: string;
  dockRing: string;
}

export const VENUE_THEMES: Record<VenueThemePreset, VenueThemePalette> = {
  crisp_orange: {
    id: 'crisp_orange',
    label: 'Classic Editorial',
    swatchBg: '#FFFFFF',
    swatchAccent: '#141414',
    pageBg: '#ECEAE5',
    pageBackdrop:
      'radial-gradient(120% 80% at 20% 0%, rgba(223, 192, 134, 0.20) 0%, transparent 55%), radial-gradient(100% 70% at 90% 100%, rgba(20, 20, 20, 0.08) 0%, transparent 55%), #ECEAE5',
    surface: '#FFFFFF',
    surfaceMuted: 'rgba(247, 245, 240, 0.72)',
    border: 'rgba(20, 20, 20, 0.09)',
    text: '#141414',
    textMuted: '#6D6962',
    accentBg: '#141414',
    accentText: '#FFFFFF',
    accentSoft: 'rgba(223, 192, 134, 0.20)',
    heroGradient: 'linear-gradient(155deg, #0D0C0B 0%, #1C1915 58%, #2E2418 100%)',
    heroTitle: '#E3C48A',
    cardDarkBg: 'rgba(18, 18, 18, 0.84)',
    cardDarkBorder: 'rgba(255, 255, 255, 0.12)',
    cardDarkText: '#FAF9F6',
    cardDarkMuted: '#B2ADA4',
    ctaPillBg: '#DFC086',
    ctaPillText: '#141414',
    inputBg: 'rgba(255, 255, 255, 0.62)',
    glassBg: 'rgba(255, 255, 255, 0.78)',
    glassBorder: 'rgba(20, 20, 20, 0.08)',
    glassDarkBg: 'rgba(18, 18, 18, 0.76)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.12)',
    dockBg: 'rgba(255, 255, 255, 0.78)',
    dockActionBg: '#141414',
    dockActionIcon: '#DFC086',
    dockRing: '#FFFFFF',
  },
  warm_cream: {
    id: 'warm_cream',
    label: 'Maison Cream',
    swatchBg: '#F7F1E8',
    swatchAccent: '#2B2018',
    pageBg: '#E7DED2',
    pageBackdrop:
      'radial-gradient(120% 80% at 15% 0%, rgba(228, 200, 149, 0.28) 0%, transparent 55%), radial-gradient(100% 70% at 95% 100%, rgba(43, 32, 24, 0.10) 0%, transparent 55%), #E7DED2',
    surface: '#FAF6F0',
    surfaceMuted: 'rgba(242, 236, 226, 0.72)',
    border: 'rgba(35, 25, 18, 0.10)',
    text: '#231912',
    textMuted: '#6E5D4F',
    accentBg: '#2B2018',
    accentText: '#FAF6F0',
    accentSoft: 'rgba(228, 200, 149, 0.24)',
    heroGradient: 'linear-gradient(155deg, #1E1610 0%, #2F231A 60%, #4A3828 100%)',
    heroTitle: '#E7CFA1',
    cardDarkBg: 'rgba(36, 27, 20, 0.84)',
    cardDarkBorder: 'rgba(255, 255, 255, 0.12)',
    cardDarkText: '#FAF6F0',
    cardDarkMuted: '#C3B6A8',
    ctaPillBg: '#E4C895',
    ctaPillText: '#231912',
    inputBg: 'rgba(250, 246, 240, 0.68)',
    glassBg: 'rgba(250, 246, 240, 0.80)',
    glassBorder: 'rgba(35, 25, 18, 0.10)',
    glassDarkBg: 'rgba(34, 25, 18, 0.78)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.12)',
    dockBg: 'rgba(250, 246, 240, 0.80)',
    dockActionBg: '#241B14',
    dockActionIcon: '#E4C895',
    dockRing: '#FAF6F0',
  },
  noir_gold: {
    id: 'noir_gold',
    label: 'Noir & Gold',
    swatchBg: '#0E0E10',
    swatchAccent: '#DFC086',
    pageBg: '#08080A',
    pageBackdrop:
      'radial-gradient(110% 70% at 20% 0%, rgba(223, 192, 134, 0.14) 0%, transparent 50%), radial-gradient(90% 60% at 90% 100%, rgba(223, 192, 134, 0.08) 0%, transparent 55%), #08080A',
    surface: '#111113',
    surfaceMuted: 'rgba(26, 26, 29, 0.72)',
    border: 'rgba(255, 255, 255, 0.10)',
    text: '#F7F5F0',
    textMuted: '#A19D95',
    accentBg: '#DFC086',
    accentText: '#111113',
    accentSoft: 'rgba(223, 192, 134, 0.14)',
    heroGradient: 'linear-gradient(155deg, #070708 0%, #151412 60%, #332815 100%)',
    heroTitle: '#E7CA92',
    cardDarkBg: 'rgba(24, 24, 27, 0.78)',
    cardDarkBorder: 'rgba(255, 255, 255, 0.11)',
    cardDarkText: '#F7F5F0',
    cardDarkMuted: '#A7A299',
    ctaPillBg: '#DFC086',
    ctaPillText: '#111113',
    inputBg: 'rgba(255, 255, 255, 0.06)',
    glassBg: 'rgba(18, 18, 20, 0.76)',
    glassBorder: 'rgba(255, 255, 255, 0.12)',
    glassDarkBg: 'rgba(14, 14, 16, 0.76)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.12)',
    dockBg: 'rgba(17, 17, 19, 0.78)',
    dockActionBg: '#DFC086',
    dockActionIcon: '#111113',
    dockRing: '#111113',
  },
  emerald_bistro: {
    id: 'emerald_bistro',
    label: 'Botanical Bistro',
    swatchBg: '#F4F7F4',
    swatchAccent: '#132A1F',
    pageBg: '#E3EAE4',
    pageBackdrop:
      'radial-gradient(120% 80% at 15% 0%, rgba(19, 42, 31, 0.11) 0%, transparent 55%), radial-gradient(100% 70% at 95% 100%, rgba(222, 201, 152, 0.22) 0%, transparent 55%), #E3EAE4',
    surface: '#FFFFFF',
    surfaceMuted: 'rgba(243, 246, 243, 0.74)',
    border: 'rgba(19, 36, 27, 0.10)',
    text: '#13241B',
    textMuted: '#54665C',
    accentBg: '#132A1F',
    accentText: '#F5F7F5',
    accentSoft: 'rgba(19, 42, 31, 0.08)',
    heroGradient: 'linear-gradient(155deg, #0B1912 0%, #132A1F 60%, #1F3D2D 100%)',
    heroTitle: '#E3D3AC',
    cardDarkBg: 'rgba(18, 34, 25, 0.84)',
    cardDarkBorder: 'rgba(255, 255, 255, 0.12)',
    cardDarkText: '#F5F7F5',
    cardDarkMuted: '#ADBCB3',
    ctaPillBg: '#DEC998',
    ctaPillText: '#122219',
    inputBg: 'rgba(255, 255, 255, 0.65)',
    glassBg: 'rgba(255, 255, 255, 0.78)',
    glassBorder: 'rgba(19, 36, 27, 0.09)',
    glassDarkBg: 'rgba(16, 32, 24, 0.78)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.12)',
    dockBg: 'rgba(255, 255, 255, 0.78)',
    dockActionBg: '#122219',
    dockActionIcon: '#DEC998',
    dockRing: '#FFFFFF',
  },
};

export const VENUE_THEME_LIST: VenueThemePalette[] = [
  VENUE_THEMES.crisp_orange,
  VENUE_THEMES.warm_cream,
  VENUE_THEMES.noir_gold,
  VENUE_THEMES.emerald_bistro,
];

export function getVenueTheme(preset: VenueThemePreset | undefined): VenueThemePalette {
  if (preset && preset in VENUE_THEMES) {
    return VENUE_THEMES[preset];
  }
  return VENUE_THEMES.crisp_orange;
}

/**
 * Display-only editorial title formatting.
 * Title-cases all-lowercase strings (e.g. "king" -> "King", "wood grill" -> "Wood Grill")
 * while preserving intentional mixed or uppercase branding (e.g. "PABLO'Z", "iCafe").
 */
export function formatEditorialTitle(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (trimmed === trimmed.toLowerCase()) {
    return trimmed.replace(/\b([a-z])/g, (char) => char.toUpperCase());
  }
  return trimmed;
}
