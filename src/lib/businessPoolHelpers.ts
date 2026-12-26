/**
 * Pure helpers for matching already-scraped Business directory records to new campaigns
 * so multiple nearby clients share one clean pool before invoking Playwright scraping.
 */

export interface PooledBusinessCandidate {
    id: string;
    name: string;
    address: string | null;
    category: string | null;
    description: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
}

const STOP_WORDS = new Set([
    'and',
    'the',
    'for',
    'with',
    'from',
    'near',
    'local',
    'services',
    'service',
    'business',
    'businesses',
    'company',
    'companies',
]);

function normalizeTokenList(values: string[], max = 12): string[] {
    const seen = new Set<string>();
    const out: string[] = [];

    for (const raw of values) {
        const cleaned = raw.trim().toLowerCase();
        if (cleaned.length < 2) continue;
        if (!seen.has(cleaned)) {
            seen.add(cleaned);
            out.push(cleaned);
            if (out.length >= max) break;
        }
    }
    return out;
}

export function extractPoolKeywords(
    locations: string[],
    industries: string[]
): { locationTokens: string[]; industryTokens: string[] } {
    const locationTokens = normalizeTokenList(locations, 10);
    const expandedIndustry: string[] = [];

    for (const raw of industries) {
        const trimmed = raw.trim().toLowerCase();
        if (!trimmed) continue;
        expandedIndustry.push(trimmed);
        for (const word of trimmed.split(/[^a-z0-9]+/)) {
            if (word.length >= 3 && !STOP_WORDS.has(word)) {
                expandedIndustry.push(word);
            }
        }
    }

    return {
        locationTokens,
        industryTokens: normalizeTokenList(expandedIndustry, 20),
    };
}

/**
 * Scores a stored Business against a campaign's target locations and industries.
 * Returns 0 if the business lacks usable contact info or fails location matching.
 */
export function scorePooledBusinessMatch(
    business: PooledBusinessCandidate,
    locations: string[],
    industries: string[]
): number {
    const hasPhone = Boolean(business.phone && business.phone.trim().length >= 6);
    const hasEmail = Boolean(business.email && business.email.includes('@'));
    if (!hasPhone && !hasEmail) return 0;

    const { locationTokens, industryTokens } = extractPoolKeywords(locations, industries);
    const addressHaystack = (business.address || '').toLowerCase();
    const sectorHaystack = `${business.category || ''} ${business.name || ''} ${business.description || ''}`.toLowerCase();

    let locationMatches = 0;
    for (const loc of locationTokens) {
        if (addressHaystack.includes(loc)) {
            locationMatches++;
        }
    }

    if (locationTokens.length > 0 && locationMatches === 0) {
        return 0;
    }

    let industryMatches = 0;
    for (const ind of industryTokens) {
        if (sectorHaystack.includes(ind)) {
            industryMatches++;
        }
    }

    // Require at least one industry match when specific industries are provided.
    if (industryTokens.length > 0 && industryMatches === 0) {
        return 0;
    }

    let score = locationMatches * 10 + industryMatches * 8;
    if (hasPhone) score += 4;
    if (hasEmail) score += 3;
    if (business.website) score += 1;
    return score;
}
