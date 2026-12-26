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
    swatchBg: '#F4F4F2',
    swatchAccent: '#141416',
    pageBg: '#F4F4F2',
    pageBackdrop:
      'radial-gradient(80% 50% at 12% 0%, rgba(234, 88, 12, 0.035) 0%, transparent 55%), radial-gradient(70% 50% at 92% 100%, rgba(20, 20, 22, 0.03) 0%, transparent 55%), #F4F4F2',
    surface: '#FFFFFF',
    surfaceMuted: '#F6F6F4',
    border: 'rgba(20, 20, 22, 0.08)',
    text: '#141416',
    textMuted: '#6C6C72',
    accentBg: '#141416',
    accentText: '#FFFFFF',
    accentSoft: '#F0EFEA',
    heroGradient: 'linear-gradient(155deg, #141416 0%, #1C1C20 60%, #26262C 100%)',
    heroTitle: '#FFFFFF',
    cardDarkBg: '#141416',
    cardDarkBorder: '#232327',
    cardDarkText: '#FAFAFA',
    cardDarkMuted: '#A1A1AA',
    ctaPillBg: '#FFFFFF',
    ctaPillText: '#141416',
    inputBg: '#FFFFFF',
    glassBg: 'rgba(255, 255, 255, 0.92)',
    glassBorder: 'rgba(20, 20, 22, 0.08)',
    glassDarkBg: 'rgba(20, 20, 22, 0.94)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.10)',
    dockBg: 'rgba(255, 255, 255, 0.88)',
    dockActionBg: '#141416',
    dockActionIcon: '#FFFFFF',
    dockRing: '#FFFFFF',
  },
  warm_cream: {
    id: 'warm_cream',
    label: 'Maison Cream',
    swatchBg: '#F4F1EC',
    swatchAccent: '#1C1917',
    pageBg: '#F4F1EC',
    pageBackdrop:
      'radial-gradient(80% 50% at 12% 0%, rgba(168, 128, 82, 0.06) 0%, transparent 55%), radial-gradient(70% 50% at 92% 100%, rgba(28, 25, 23, 0.04) 0%, transparent 55%), #F4F1EC',
    surface: '#FFFFFF',
    surfaceMuted: '#F5F2EC',
    border: 'rgba(28, 25, 23, 0.08)',
    text: '#1C1917',
    textMuted: '#6E6861',
    accentBg: '#1C1917',
    accentText: '#FFFFFF',
    accentSoft: '#EDE8DF',
    heroGradient: 'linear-gradient(155deg, #1C1917 0%, #26221F 60%, #342E29 100%)',
    heroTitle: '#FFFFFF',
    cardDarkBg: '#1C1917',
    cardDarkBorder: '#2C2723',
    cardDarkText: '#FAF9F6',
    cardDarkMuted: '#B2AAA0',
    ctaPillBg: '#FFFFFF',
    ctaPillText: '#1C1917',
    inputBg: '#FFFFFF',
    glassBg: 'rgba(255, 255, 255, 0.92)',
    glassBorder: 'rgba(28, 25, 23, 0.08)',
    glassDarkBg: 'rgba(28, 25, 23, 0.94)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.10)',
    dockBg: 'rgba(255, 255, 255, 0.88)',
    dockActionBg: '#1C1917',
    dockActionIcon: '#FFFFFF',
    dockRing: '#FFFFFF',
  },
  noir_gold: {
    id: 'noir_gold',
    label: 'Noir & Gold',
    swatchBg: '#0B0B0D',
    swatchAccent: '#FAFAFA',
    pageBg: '#0B0B0D',
    pageBackdrop:
      'radial-gradient(80% 50% at 12% 0%, rgba(249, 115, 22, 0.07) 0%, transparent 55%), radial-gradient(70% 50% at 92% 100%, rgba(255, 255, 255, 0.025) 0%, transparent 55%), #0B0B0D',
    surface: '#131316',
    surfaceMuted: '#1B1B1F',
    border: 'rgba(255, 255, 255, 0.09)',
    text: '#F5F5F4',
    textMuted: '#9A9AA2',
    accentBg: '#FAFAFA',
    accentText: '#141416',
    accentSoft: '#1F1F24',
    heroGradient: 'linear-gradient(155deg, #121215 0%, #1A1A1F 60%, #24242A 100%)',
    heroTitle: '#FAFAFA',
    cardDarkBg: '#1C1C21',
    cardDarkBorder: 'rgba(255, 255, 255, 0.11)',
    cardDarkText: '#FAFAFA',
    cardDarkMuted: '#A1A1AA',
    ctaPillBg: '#FAFAFA',
    ctaPillText: '#141416',
    inputBg: '#16161A',
    glassBg: 'rgba(19, 19, 22, 0.90)',
    glassBorder: 'rgba(255, 255, 255, 0.09)',
    glassDarkBg: 'rgba(28, 28, 33, 0.92)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.11)',
    dockBg: 'rgba(14, 14, 17, 0.88)',
    dockActionBg: '#FAFAFA',
    dockActionIcon: '#141416',
    dockRing: '#131316',
  },
  emerald_bistro: {
    id: 'emerald_bistro',
    label: 'Botanical Bistro',
    swatchBg: '#F1F4F2',
    swatchAccent: '#132A1F',
    pageBg: '#F1F4F2',
    pageBackdrop:
      'radial-gradient(80% 50% at 12% 0%, rgba(19, 42, 31, 0.06) 0%, transparent 55%), radial-gradient(70% 50% at 92% 100%, rgba(19, 42, 31, 0.03) 0%, transparent 55%), #F1F4F2',
    surface: '#FFFFFF',
    surfaceMuted: '#EEF2EF',
    border: 'rgba(19, 36, 27, 0.08)',
    text: '#13241B',
    textMuted: '#5B6B62',
    accentBg: '#132A1F',
    accentText: '#FFFFFF',
    accentSoft: '#E5ECE7',
    heroGradient: 'linear-gradient(155deg, #0D1E16 0%, #132A1F 60%, #1D3B2C 100%)',
    heroTitle: '#FFFFFF',
    cardDarkBg: '#132A1F',
    cardDarkBorder: '#1E3C2D',
    cardDarkText: '#F5F7F5',
    cardDarkMuted: '#A8B8AF',
    ctaPillBg: '#FFFFFF',
    ctaPillText: '#132A1F',
    inputBg: '#FFFFFF',
    glassBg: 'rgba(255, 255, 255, 0.92)',
    glassBorder: 'rgba(19, 36, 27, 0.08)',
    glassDarkBg: 'rgba(19, 42, 31, 0.94)',
    glassDarkBorder: 'rgba(255, 255, 255, 0.10)',
    dockBg: 'rgba(255, 255, 255, 0.88)',
    dockActionBg: '#132A1F',
    dockActionIcon: '#FFFFFF',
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
