import type { VenueThemePreset } from '@/lib/server/microsite';

export interface VenueThemePalette {
  id: VenueThemePreset;
  label: string;
  swatchBg: string;
  swatchAccent: string;
  pageBg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  accentBg: string;
  accentText: string;
  accentSoft: string;
  heroGradient: string;
  dockBg: string;
}

export const VENUE_THEMES: Record<VenueThemePreset, VenueThemePalette> = {
  crisp_orange: {
    id: 'crisp_orange',
    label: 'Modern White & Orange',
    swatchBg: '#ffffff',
    swatchAccent: 'linear-gradient(135deg, #fb923c 0%, #f97316 50%, #ea580c 100%)',
    pageBg: '#f4f4f5',
    surface: '#ffffff',
    surfaceMuted: '#fafafa',
    border: '#e4e4e7',
    text: '#09090b',
    textMuted: '#71717a',
    accentBg: 'linear-gradient(135deg, #fb923c 0%, #f97316 45%, #ea580c 100%)',
    accentText: '#ffffff',
    accentSoft: '#fff7ed',
    heroGradient: 'linear-gradient(135deg, #18181b 0%, #27272a 60%, #7c2d12 100%)',
    dockBg: 'rgba(255, 255, 255, 0.94)',
  },
  warm_cream: {
    id: 'warm_cream',
    label: 'Maison Cream',
    swatchBg: '#f7f1e8',
    swatchAccent: 'linear-gradient(135deg, #4b382a 0%, #2e2118 100%)',
    pageBg: '#f2ebe1',
    surface: '#fbf8f3',
    surfaceMuted: '#f3ece2',
    border: '#e5dacb',
    text: '#231912',
    textMuted: '#6f5c4e',
    accentBg: 'linear-gradient(135deg, #433226 0%, #2a1e16 100%)',
    accentText: '#fbf8f3',
    accentSoft: '#efe6d9',
    heroGradient: 'linear-gradient(135deg, #2a1e16 0%, #4b382a 100%)',
    dockBg: 'rgba(251, 248, 243, 0.95)',
  },
  noir_gold: {
    id: 'noir_gold',
    label: 'Noir & Gold',
    swatchBg: '#0c0c0e',
    swatchAccent: 'linear-gradient(135deg, #e5c687 0%, #c9a156 100%)',
    pageBg: '#09090b',
    surface: '#141418',
    surfaceMuted: '#1c1c22',
    border: '#27272f',
    text: '#fafafa',
    textMuted: '#a1a1aa',
    accentBg: 'linear-gradient(135deg, #e5c687 0%, #c9a156 100%)',
    accentText: '#0c0c0e',
    accentSoft: '#221e14',
    heroGradient: 'linear-gradient(135deg, #09090b 0%, #1c1917 65%, #423318 100%)',
    dockBg: 'rgba(20, 20, 24, 0.95)',
  },
  emerald_bistro: {
    id: 'emerald_bistro',
    label: 'Botanical Bistro',
    swatchBg: '#f3f7f4',
    swatchAccent: 'linear-gradient(135deg, #10b981 0%, #047857 100%)',
    pageBg: '#edf3ef',
    surface: '#ffffff',
    surfaceMuted: '#f3f7f4',
    border: '#d6e3da',
    text: '#0f2319',
    textMuted: '#4b6658',
    accentBg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)',
    accentText: '#ffffff',
    accentSoft: '#ecfdf5',
    heroGradient: 'linear-gradient(135deg, #064e3b 0%, #0f2319 100%)',
    dockBg: 'rgba(255, 255, 255, 0.95)',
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
