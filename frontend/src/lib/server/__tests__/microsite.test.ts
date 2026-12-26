import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeStoredMicrosite,
  validateAndSanitizeMicrosite,
} from '../microsite';

const SAMPLE_HASH_A = 'a'.repeat(64);
const SAMPLE_HASH_B = 'b'.repeat(64);

test('validateAndSanitizeMicrosite persists full menu sections, dishes, details, and media paths', () => {
  const result = validateAndSanitizeMicrosite({
    googleReviewUrl: 'https://g.page/r/example-venue/review',
    microsite: {
      themePreset: 'warm_cream',
      tagline: 'Wood-fired grill & cocktails',
      address: '12 Sam Levy Village',
      openingHours: 'Tue-Sun 11:00 - 22:00',
      heroImages: [`/api/media/${SAMPLE_HASH_A}`, 'https://cdn.example.com/hero.jpg'],
      menuSections: [
        {
          title: 'Mains',
          items: [
            {
              name: 'Herb Grilled Chicken',
              description: 'Chargrilled chicken with roasted seasonal vegetables.',
              price: '$14.90',
              tag: 'Popular',
              imageUrl: `/api/media/${SAMPLE_HASH_B}`,
              featured: true,
              portions: ['Regular', 'Half Rack', 'Large'],
              extras: ['Extra Sauce', 'Avocado'],
            },
            {
              name: 'Ribeye Steak',
              description: 'Aged prime cut.',
              price: '$24.00',
              imageUrl: 'https://cdn.example.com/ribeye.webp',
              featured: false,
              portions: [],
              extras: [],
            },
          ],
        },
      ],
      events: [
        {
          title: 'Acoustic Friday',
          dateLabel: 'Fri 7:00 PM',
          description: 'Live set on the terrace.',
        },
      ],
      socials: {
        instagram: 'https://instagram.com/examplevenue',
        facebook: 'https://facebook.com/examplevenue',
        tiktok: 'https://tiktok.com/@examplevenue',
        website: 'https://example.com',
        phone: '+263 77 123 4567',
      },
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.data?.googleReviewUrl, 'https://g.page/r/example-venue/review');
  const microsite = result.data!.microsite;
  assert.equal(microsite.themePreset, 'warm_cream');
  assert.deepEqual(microsite.heroImages, [
    `/api/media/${SAMPLE_HASH_A}`,
    'https://cdn.example.com/hero.jpg',
  ]);
  assert.equal(microsite.menuSections.length, 1);
  assert.equal(microsite.menuSections[0].title, 'Mains');
  assert.equal(microsite.menuSections[0].items.length, 2);

  const chicken = microsite.menuSections[0].items[0];
  assert.equal(chicken.slug, 'herb-grilled-chicken');
  assert.equal(chicken.name, 'Herb Grilled Chicken');
  assert.equal(chicken.description, 'Chargrilled chicken with roasted seasonal vegetables.');
  assert.equal(chicken.price, '$14.90');
  assert.equal(chicken.tag, 'Popular');
  assert.equal(chicken.imageUrl, `/api/media/${SAMPLE_HASH_B}`);
  assert.equal(chicken.featured, true);
  assert.deepEqual(chicken.portions, ['Regular', 'Half Rack', 'Large']);
  assert.deepEqual(chicken.extras, ['Extra Sauce', 'Avocado']);
});

test('validateAndSanitizeMicrosite rejects dishes with photo or details but blank name', () => {
  const withPhoto = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Mains',
          items: [
            {
              name: '',
              imageUrl: `/api/media/${SAMPLE_HASH_A}`,
            },
          ],
        },
      ],
    },
  });
  assert.equal(withPhoto.ok, false);
  assert.match(withPhoto.error ?? '', /dish name/i);

  const withPrice = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Mains',
          items: [
            {
              name: '   ',
              price: '$12.00',
              description: 'Freshly grilled.',
            },
          ],
        },
      ],
    },
  });
  assert.equal(withPrice.ok, false);
  assert.match(withPrice.error ?? '', /dish name/i);

  const withPortions = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Mains',
          items: [
            {
              name: '',
              portions: ['Regular'],
            },
          ],
        },
      ],
    },
  });
  assert.equal(withPortions.ok, false);
  assert.match(withPortions.error ?? '', /dish name/i);
});

test('validateAndSanitizeMicrosite rejects sections with dishes but blank title', () => {
  const res = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: '   ',
          items: [{ name: 'Beef Burger', price: '$9.50' }],
        },
      ],
    },
  });
  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /section title/i);
});

test('validateAndSanitizeMicrosite ignores completely blank placeholder rows and empty sections', () => {
  const res = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Mains',
          items: [
            { name: 'Grilled Fish', price: '$16.00' },
            {
              name: '',
              description: '',
              price: '',
              tag: '',
              imageUrl: '',
              featured: false,
              portions: ['', '   '],
              extras: [],
            },
          ],
        },
        {
          title: 'Empty Section',
          items: [{ name: '', description: '', imageUrl: '' }],
        },
      ],
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.data?.microsite.menuSections.length, 1);
  assert.equal(res.data?.microsite.menuSections[0].items.length, 1);
  assert.equal(res.data?.microsite.menuSections[0].items[0].name, 'Grilled Fish');
});

test('validateAndSanitizeMicrosite rejects unsafe http and javascript URLs', () => {
  const httpDishImage = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Mains',
          items: [{ name: 'Pasta', imageUrl: 'http://example.com/pasta.jpg' }],
        },
      ],
    },
  });
  assert.equal(httpDishImage.ok, false);

  const jsHeroImage = validateAndSanitizeMicrosite({
    microsite: {
      heroImages: ['javascript:alert(1)'],
    },
  });
  assert.equal(jsHeroImage.ok, false);

  const httpSocial = validateAndSanitizeMicrosite({
    microsite: {
      socials: { instagram: 'http://instagram.com/bad' },
    },
  });
  assert.equal(httpSocial.ok, false);
});

test('validateAndSanitizeMicrosite and normalizeStoredMicrosite deduplicate dish slugs deterministically', () => {
  const validated = validateAndSanitizeMicrosite({
    microsite: {
      menuSections: [
        {
          title: 'Specials',
          items: [
            { name: 'House Burger', price: '$10' },
            { name: 'House Burger', price: '$12' },
            { name: 'House Burger', slug: 'house-burger', price: '$14' },
          ],
        },
      ],
    },
  });
  assert.equal(validated.ok, true);
  assert.deepEqual(
    validated.data?.microsite.menuSections[0].items.map((i) => i.slug),
    ['house-burger', 'house-burger-2', 'house-burger-3']
  );

  const hydrated = normalizeStoredMicrosite({
    menuSections: [
      {
        title: 'Specials',
        items: [
          { name: 'House Burger', imageUrl: 'http://insecure.example/x.png' },
          { name: 'House Burger', imageUrl: `/api/media/${SAMPLE_HASH_A}` },
        ],
      },
    ],
  });
  assert.deepEqual(
    hydrated.menuSections[0].items.map((i) => i.slug),
    ['house-burger', 'house-burger-2']
  );
  assert.equal(hydrated.menuSections[0].items[0].imageUrl, null);
  assert.equal(hydrated.menuSections[0].items[1].imageUrl, `/api/media/${SAMPLE_HASH_A}`);
});
