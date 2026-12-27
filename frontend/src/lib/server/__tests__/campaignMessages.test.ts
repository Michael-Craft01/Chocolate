import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VIP_MESSAGE_MARKER,
  buildDishHook,
  composeCampaignOfferCopy,
  renderVipCampaignMessage,
  splitCampaignOfferCopy,
} from '../../campaignMessages';

test('composeCampaignOfferCopy and splitCampaignOfferCopy round-trip for all audience modes', () => {
  const b2bOnly = composeCampaignOfferCopy({
    audienceSource: 'DISCOVERY_ONLY',
    b2bOffer: 'Weekday team platters for offices.',
    vipMessage: 'Ignored for B2B.',
  });
  assert.equal(b2bOnly, 'Weekday team platters for offices.');
  assert.deepEqual(splitCampaignOfferCopy(b2bOnly), {
    b2bOffer: 'Weekday team platters for offices.',
    vipMessage: null,
  });

  const vipOnly = composeCampaignOfferCopy({
    audienceSource: 'VIP_ONLY',
    b2bOffer: 'Ignored when VIP is provided.',
    vipMessage: 'Hi {{name}}, come in tonight for live jazz!',
  });
  assert.equal(vipOnly, 'Hi {{name}}, come in tonight for live jazz!');

  const both = composeCampaignOfferCopy({
    audienceSource: 'BOTH',
    b2bOffer: 'Corporate Friday platters for teams of 10+.',
    vipMessage: 'Hi {{name}}, live jazz and lamb chops tonight at Pabloz!',
  });
  assert.ok(both.includes(VIP_MESSAGE_MARKER));
  assert.deepEqual(splitCampaignOfferCopy(both), {
    b2bOffer: 'Corporate Friday platters for teams of 10+.',
    vipMessage: 'Hi {{name}}, live jazz and lamb chops tonight at Pabloz!',
  });

  const bothSingleOnly = composeCampaignOfferCopy({
    audienceSource: 'BOTH',
    b2bOffer: 'Only B2B filled in.',
    vipMessage: '   ',
  });
  assert.equal(bothSingleOnly, 'Only B2B filled in.');
});

test('buildDishHook formats 0, 1, 2, and 3 favourite dishes cleanly', () => {
  assert.equal(buildDishHook([]), null);
  assert.equal(buildDishHook(['  ']), null);
  assert.equal(buildDishHook(['Lamb Chops']), 'Since you love Lamb Chops');
  assert.equal(buildDishHook(['Lamb Chops', 'Sadza Arancini']), 'Since you love Lamb Chops & Sadza Arancini');
  assert.equal(
    buildDishHook(['Lamb Chops', 'Sadza Arancini', 'Oxtail Stew', 'Extra Dish']),
    'Since you love Lamb Chops, Sadza Arancini & Oxtail Stew'
  );
});

test('renderVipCampaignMessage supports custom greetings, placeholders, dishes, and opt-out deduplication', () => {
  const customGreeting = renderVipCampaignMessage({
    guestName: 'Michael',
    venueName: "Pablo'z",
    favoriteDishes: ['Lamb Chops'],
    vipMessage: 'Hi {{name}}, come in again today at {{venue}} — fresh grill specials are on. Hope to see you!',
  });
  assert.equal(
    customGreeting,
    "Hi Michael, come in again today at Pablo'z — fresh grill specials are on. Since you love Lamb Chops, hope to see you! Reply STOP anytime to opt out."
  );

  // Does not duplicate dish hook when dish is already mentioned
  const alreadyMentionsDish = renderVipCampaignMessage({
    guestName: 'Sarah',
    venueName: "Pablo'z",
    favoriteDishes: ['Oxtail Stew'],
    vipMessage: 'Hey {{name}}, Oxtail Stew is back on the menu tonight! Reply STOP to opt out.',
  });
  assert.equal(
    alreadyMentionsDish,
    'Hey Sarah, Oxtail Stew is back on the menu tonight! Reply STOP to opt out.'
  );

  // Builds a warm return invite when no greeting is written
  const withoutGreeting = renderVipCampaignMessage({
    guestName: 'Michael',
    venueName: "Pablo'z",
    favoriteDishes: ['Lamb Chops', 'Oxtail Stew'],
    vipMessage: 'We have live acoustic jazz and 2-for-1 starters tonight',
    includeOptOut: false,
  });
  assert.equal(
    withoutGreeting,
    "Hi Michael, come in again at Pablo'z! We have live acoustic jazz and 2-for-1 starters tonight. Since you love Lamb Chops & Oxtail Stew, hope to see you!"
  );

  // Falls back cleanly without dishes or double punctuation
  const fallbackNoDishes = renderVipCampaignMessage({
    guestName: '',
    venueName: "Pablo'z",
    vipMessage: '',
    fallbackOfferTitle: 'Live Jazz Tonight!',
    includeOptOut: false,
  });
  assert.equal(
    fallbackNoDishes,
    "Hi there, come in again at Pablo'z! Live Jazz Tonight! Hope to see you!"
  );
});
