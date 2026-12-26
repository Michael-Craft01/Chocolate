import assert from 'node:assert/strict';
import test from 'node:test';
import { VENUE_THEME_PRESETS } from '../microsite';
import {
  VENUE_THEMES,
  VENUE_THEME_LIST,
  formatEditorialTitle,
  getVenueTheme,
} from '../../../components/vip/venueThemes';

const REQUIRED_EDITORIAL_TOKENS = [
  'pageBackdrop',
  'heroTitle',
  'cardDarkBg',
  'cardDarkBorder',
  'cardDarkText',
  'cardDarkMuted',
  'ctaPillBg',
  'ctaPillText',
  'inputBg',
  'glassBg',
  'glassBorder',
  'glassDarkBg',
  'glassDarkBorder',
  'dockBg',
  'dockActionBg',
  'dockActionIcon',
  'dockRing',
] as const;

test('every VenueThemePreset has complete editorial and glass tokens', () => {
  assert.equal(VENUE_THEME_LIST.length, VENUE_THEME_PRESETS.size);

  for (const preset of VENUE_THEME_PRESETS) {
    const theme = VENUE_THEMES[preset];
    assert.ok(theme, `Missing theme definition for preset "${preset}"`);
    assert.equal(theme.id, preset);
    assert.ok(theme.label.trim().length > 0);
    assert.ok(theme.swatchBg.trim().length > 0);
    assert.ok(theme.swatchAccent.trim().length > 0);

    for (const token of REQUIRED_EDITORIAL_TOKENS) {
      assert.equal(typeof theme[token], 'string');
      assert.ok(theme[token].trim().length > 0, `Preset "${preset}" missing token "${token}"`);
    }
  }
});

test('getVenueTheme falls back to crisp_orange when preset is undefined', () => {
  const fallback = getVenueTheme(undefined);
  assert.equal(fallback.id, 'crisp_orange');
  assert.equal(fallback.label, 'Classic Editorial');
});

test('formatEditorialTitle title-cases lowercase entries and preserves intentional casing', () => {
  assert.equal(formatEditorialTitle('king'), 'King');
  assert.equal(formatEditorialTitle('wood grill'), 'Wood Grill');
  assert.equal(formatEditorialTitle("PABLO'Z"), "PABLO'Z");
  assert.equal(formatEditorialTitle('The Grill Garden'), 'The Grill Garden');
  assert.equal(formatEditorialTitle('iCafe'), 'iCafe');
  assert.equal(formatEditorialTitle('  '), '');
});
