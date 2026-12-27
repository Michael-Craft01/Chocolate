import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAMPAIGN_PLAYBOOKS,
  extractFeaturedDishNames,
  extractWorkspaceLocations,
  getPlaybookById,
  hydrateCampaignFromWorkspace,
  type WorkspaceHydrationContext,
} from '../../playbooks';

const SAMPLE_WORKSPACE: WorkspaceHydrationContext = {
  id: 'ws_pabloz',
  name: "PABLO'Z",
  slug: 'pabloz',
  industry: 'RESTAURANT',
  countryCode: 'ZW',
  defaultPerkTitle: 'Free dessert on next visit',
  primaryQrUrl: 'https://app.creatvatestudio.co.zw/c/pabloz-vip',
  microsite: {
    tagline: 'Zimbabwean + Mediterranean Soul',
    address: "12 Sam Levy's Village, Borrowdale, Harare",
    menuSections: [
      {
        title: 'Mains',
        items: [
          { name: 'Sadza Arancini', featured: true },
          { name: 'Oxtail Stew', featured: false },
          { name: 'Chilli Honey Lamb Chops', featured: true },
        ],
      },
      {
        title: 'Drinks',
        items: [{ name: 'Hibiscus Spritz', featured: false }],
      },
    ],
    events: [{ title: 'Friday Jazz Night', dateLabel: 'Fri 7pm' }],
  },
};

test('extractWorkspaceLocations strips street numbers and roads cleanly', () => {
  const locs = extractWorkspaceLocations("12 Sam Levy's Village, 45 Borrowdale Road, Borrowdale, Harare", 'ZW');
  assert.deepEqual(locs, ["Sam Levy's Village", 'Borrowdale', 'Harare']);

  assert.deepEqual(extractWorkspaceLocations('', 'ZW'), ['Harare']);
  assert.deepEqual(extractWorkspaceLocations(null, 'ZA'), ['Johannesburg']);
});

test('extractFeaturedDishNames prioritizes featured items with fallback', () => {
  const top = extractFeaturedDishNames(SAMPLE_WORKSPACE.microsite?.menuSections, 3);
  assert.deepEqual(top, ['Sadza Arancini', 'Chilli Honey Lamb Chops', 'Oxtail Stew']);

  assert.deepEqual(extractFeaturedDishNames([], 3), []);
  assert.deepEqual(
    extractFeaturedDishNames([{ items: [{ name: 'Burger', featured: false }] }], 2),
    ['Burger']
  );
});

test('hydrateCampaignFromWorkspace populates every playbook from ClientWorkspace without QR microsite links', () => {
  for (const playbook of CAMPAIGN_PLAYBOOKS) {
    const payload = hydrateCampaignFromWorkspace(playbook.id, SAMPLE_WORKSPACE);
    assert.equal(payload.workspaceId, 'ws_pabloz');
    assert.equal(payload.companyName, "PABLO'Z");
    assert.equal(payload.ctaLink, null);
    assert.equal(payload.targetCountry, 'ZW');
    assert.equal(payload.audienceSource, playbook.defaultAudience);
    assert.ok(payload.locations.includes('Harare'));
    assert.ok(payload.industries.length > 0);
    assert.ok(payload.productDescription.includes("PABLO'Z"));
    assert.ok(!payload.productDescription.includes('{{'));
    assert.ok(!payload.productDescription.includes('/c/'));
    assert.ok(!payload.productDescription.includes(SAMPLE_WORKSPACE.primaryQrUrl!));
  }
});

test('hydrateCampaignFromWorkspace interpolates featured dishes, perks, events, and respects overrides', () => {
  const vip = hydrateCampaignFromWorkspace('slow-day-vip-flash', SAMPLE_WORKSPACE);
  assert.ok(vip.productDescription.includes('Free dessert on next visit'));
  assert.ok(vip.productDescription.includes('Sadza Arancini'));

  const drop = hydrateCampaignFromWorkspace('weekend-special-drop', SAMPLE_WORKSPACE);
  assert.ok(drop.productDescription.includes('Friday Jazz Night'));

  const custom = hydrateCampaignFromWorkspace('corporate-lunch-platters', SAMPLE_WORKSPACE, {
    name: 'Custom Q1 Lunch Drive',
    audienceSource: 'BOTH',
    locations: ['Avondale', 'Belgravia'],
    senderName: 'Michael Ragu',
    senderRole: 'Account Lead',
    ctaLink: 'https://pabloz.co.zw/menu',
  });
  assert.equal(custom.name, 'Custom Q1 Lunch Drive');
  assert.equal(custom.audienceSource, 'BOTH');
  assert.deepEqual(custom.locations, ['Avondale', 'Belgravia']);
  assert.equal(custom.senderName, 'Michael Ragu');
  assert.equal(custom.senderRole, 'Account Lead');
  assert.equal(custom.ctaLink, 'https://pabloz.co.zw/menu');

  assert.equal(getPlaybookById('does-not-exist'), null);
});
