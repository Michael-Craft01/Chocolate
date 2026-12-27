import dns from 'node:dns/promises';
import net from 'node:net';

export class UnsafeUrlError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UnsafeUrlError';
    }
}

export type HostResolver = (hostname: string) => Promise<string[]>;

const BLOCKED_HOSTNAME_EXACT = new Set([
    'localhost',
    'localhost.localdomain',
    'ip6-localhost',
    'ip6-loopback',
    'metadata',
    'metadata.google.internal',
    'metadata.goog',
    'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
    '.localhost',
    '.local',
    '.internal',
    '.home.arpa',
    '.arpa',
];

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    const nums: number[] = [];
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        if (part.length > 1 && part.startsWith('0')) return null;
        const n = Number(part);
        if (!Number.isInteger(n) || n < 0 || n > 255) return null;
        nums.push(n);
    }
    return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isBlockedIpv4(ip: string): boolean {
    const octets = parseIpv4Octets(ip);
    if (!octets) return true;
    const [a, b, c] = octets;

    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud IMDS
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
    if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast

    return false;
}

function extractMappedIpv4FromIpv6(normalized: string): string | null {
    // Dotted-quad form: ::ffff:127.0.0.1
    const dottedMatch = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(normalized);
    if (dottedMatch?.[1]) return dottedMatch[1];

    // Hex form: ::ffff:7f00:1 or 0:0:0:0:0:ffff:7f00:0001
    const hexMatch = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(normalized);
    if (hexMatch?.[1] && hexMatch?.[2]) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }

    return null;
}

function isBlockedIpv6(rawIp: string): boolean {
    const ip = rawIp.toLowerCase().replace(/%.*$/, ''); // strip zone ID
    if (ip === '::' || ip === '::1') return true;
    if (/^(?:0{1,4}:){7}0{1,3}[01]$/.test(ip)) return true;

    const mappedV4 = extractMappedIpv4FromIpv6(ip);
    if (mappedV4) return isBlockedIpv4(mappedV4);

    // Strip leading :: if present to check first hextet when non-compressed
    const firstSegment = ip.split(':')[0] || '';
    if (firstSegment) {
        const firstVal = parseInt(firstSegment, 16);
        if (!Number.isNaN(firstVal)) {
            if ((firstVal & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA private
            if ((firstVal & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
            if ((firstVal & 0xff00) === 0xff00) return true; // ff00::/8 multicast
            if ((firstVal & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
        }
    }

    // Documentation 2001:db8::/32
    if (/^2001:0?db8:/i.test(ip)) return true;

    return false;
}

/**
 * Returns true if the given IPv4 or IPv6 address is private, loopback, link-local,
 * cloud metadata, multicast, reserved, or malformed.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
    const trimmed = rawIp.trim().replace(/^\[|\]$/g, '');
    const version = net.isIP(trimmed);
    if (version === 4) return isBlockedIpv4(trimmed);
    if (version === 6) return isBlockedIpv6(trimmed);
    return true;
}

export function isBlockedHostname(rawHostname: string): boolean {
    const hostname = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
    if (!hostname) return true;

    const bare = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bare) !== 0) {
        return isBlockedIpAddress(bare);
    }

    // Block single-label non-FQDN hostnames (e.g. "redis", "postgres", "intranet")
    if (!hostname.includes('.')) return true;

    // Block numeric-only obfuscated IP encodings like http://2130706433 or http://0x7f000001
    if (/^(0x[0-9a-f]+|\d+|0[0-7]+)$/i.test(bare)) return true;

    if (BLOCKED_HOSTNAME_EXACT.has(hostname)) return true;
    if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return true;

    return false;
}

async function defaultHostResolver(hostname: string): Promise<string[]> {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    return records.map((r) => r.address);
}

/**
 * Validates that a URL is safe to crawl from a headless browser (anti-SSRF).
 * Enforces http/https only, blocks credentials in URL, blocks internal hostnames,
 * and resolves DNS to verify all A/AAAA records are public routable IPs.
 */
export async function assertSafeCrawlUrl(
    rawUrl: string,
    resolveHost: HostResolver = defaultHostResolver
): Promise<URL> {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        throw new UnsafeUrlError('URL is empty');
    }

    let parsed: URL;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new UnsafeUrlError(`Invalid URL: ${rawUrl.slice(0, 120)}`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new UnsafeUrlError(`Blocked non-HTTP protocol: ${parsed.protocol}`);
    }

    if (parsed.username || parsed.password) {
        throw new UnsafeUrlError('Blocked URL containing embedded credentials');
    }

    const hostname = parsed.hostname.trim().toLowerCase();
    if (isBlockedHostname(hostname)) {
        throw new UnsafeUrlError(`Blocked unsafe hostname: ${hostname}`);
    }

    const bareHost = hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bareHost) !== 0) {
        if (isBlockedIpAddress(bareHost)) {
            throw new UnsafeUrlError(`Blocked non-public IP address: ${bareHost}`);
        }
        return parsed;
    }

    let resolvedIps: string[];
    try {
        resolvedIps = await resolveHost(bareHost);
    } catch {
        throw new UnsafeUrlError(`DNS resolution failed for host: ${bareHost}`);
    }

    if (!Array.isArray(resolvedIps) || resolvedIps.length === 0) {
        throw new UnsafeUrlError(`No DNS records resolved for host: ${bareHost}`);
    }

    for (const ip of resolvedIps) {
        if (isBlockedIpAddress(ip)) {
            throw new UnsafeUrlError(`Host ${bareHost} resolved to blocked IP: ${ip}`);
        }
    }

    return parsed;
}

function normalizeHostForCompare(hostname: string): string {
    return hostname.trim().toLowerCase().replace(/^www\./, '');
}

/**
 * Ensures sub-page links discovered during crawling stay on the same website host
 * (allowing optional www. prefix difference) and use HTTP/HTTPS.
 */
export function isSameSiteCrawlTarget(baseUrl: URL, candidateRawUrl: string): boolean {
    try {
        const candidate = new URL(candidateRawUrl);
        if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') return false;
        return normalizeHostForCompare(candidate.hostname) === normalizeHostForCompare(baseUrl.hostname);
    } catch {
        return false;
    }
}
