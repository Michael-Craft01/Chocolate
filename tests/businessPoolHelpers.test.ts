import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractPoolKeywords,
    scorePooledBusinessMatch,
    type PooledBusinessCandidate,
} from '../src/lib/businessPoolHelpers.ts';

const LAW_FIRM: PooledBusinessCandidate = {
    id: 'b1',
    name: 'Moyo & Partners Legal',
    address: '14 Borrowdale Road, Borrowdale, Harare',
    category: 'Law Firm',
    description: 'Commercial and corporate legal services',
    phone: '+263771234567',
    email: 'office@moyolegal.co.zw',
    website: 'https://moyolegal.co.zw',
};

const BAKERY: PooledBusinessCandidate = {
    id: 'b2',
    name: 'Sunrise Bakery',
    address: '99 Samora Machel Ave, Harare',
    category: 'Bakery',
    description: 'Artisan bread and pastries',
    phone: '+263771111111',
    email: null,
    website: null,
};

const NO_CONTACT: PooledBusinessCandidate = {
    id: 'b3',
    name: 'Silent Law Chambers',
    address: 'Borrowdale, Harare',
    category: 'Law Firm',
    description: null,
    phone: null,
    email: null,
    website: null,
};

test('extractPoolKeywords deduplicates and strips stop words', () => {
    const res = extractPoolKeywords(
        ['Harare', 'harare', 'Borrowdale'],
        ['Corporate Offices', 'Law Firms']
    );
    assert.deepEqual(res.locationTokens, ['harare', 'borrowdale']);
    assert.ok(res.industryTokens.includes('corporate'));
    assert.ok(res.industryTokens.includes('law'));
    assert.ok(res.industryTokens.includes('firms'));
});

test('scorePooledBusinessMatch rewards matching location, industry, and contact richness', () => {
    const high = scorePooledBusinessMatch(LAW_FIRM, ['Borrowdale', 'Harare'], ['Law Firms', 'Corporate Offices']);
    assert.ok(high >= 25);

    const wrongSector = scorePooledBusinessMatch(BAKERY, ['Harare'], ['Law Firms', 'Banks']);
    assert.equal(wrongSector, 0);

    const wrongLocation = scorePooledBusinessMatch(LAW_FIRM, ['Bulawayo'], ['Law Firms']);
    assert.equal(wrongLocation, 0);

    const unusable = scorePooledBusinessMatch(NO_CONTACT, ['Borrowdale'], ['Law Firms']);
    assert.equal(unusable, 0);
});
