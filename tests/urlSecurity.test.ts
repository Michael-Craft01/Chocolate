import test from 'node:test';
import assert from 'node:assert/strict';
import {
    assertSafeCrawlUrl,
    isBlockedHostname,
    isBlockedIpAddress,
    isSameSiteCrawlTarget,
    UnsafeUrlError,
} from '../src/lib/urlSecurity.ts';

test('isBlockedIpAddress blocks loopback, private, CGNAT, IMDS, and multicast IPs', () => {
    const blocked = [
        '127.0.0.1',
        '127.255.255.254',
        '10.0.0.1',
        '172.16.0.1',
        '172.31.255.255',
        '192.168.1.10',
        '169.254.169.254',
        '100.64.0.1',
        '0.0.0.0',
        '224.0.0.1',
        '255.255.255.255',
        '::1',
        '::',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        'ff02::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
        '::ffff:7f00:1',
    ];

    for (const ip of blocked) {
        assert.equal(isBlockedIpAddress(ip), true, `Expected IP ${ip} to be blocked`);
    }
});

test('isBlockedIpAddress allows public routable IPv4 and IPv6 addresses', () => {
    const allowed = [
        '8.8.8.8',
        '1.1.1.1',
        '172.15.255.255',
        '172.32.0.1',
        '192.169.0.1',
        '2606:4700:4700::1111',
    ];

    for (const ip of allowed) {
        assert.equal(isBlockedIpAddress(ip), false, `Expected IP ${ip} to be allowed`);
    }
});

test('isBlockedHostname blocks localhost, internal TLDs, single-label hosts, and obfuscated IPs', () => {
    assert.equal(isBlockedHostname('localhost'), true);
    assert.equal(isBlockedHostname('api.localhost'), true);
    assert.equal(isBlockedHostname('metadata.google.internal'), true);
    assert.equal(isBlockedHostname('printer.local'), true);
    assert.equal(isBlockedHostname('postgres'), true);
    assert.equal(isBlockedHostname('2130706433'), true);
    assert.equal(isBlockedHostname('0x7f000001'), true);
    assert.equal(isBlockedHostname('example.co.zw'), false);
});

test('assertSafeCrawlUrl enforces protocol, credentials, and DNS resolution to public IPs', async () => {
    const publicResolver = async () => ['93.184.216.34'];
    const privateResolver = async () => ['93.184.216.34', '10.0.0.12'];
    const metadataResolver = async () => ['169.254.169.254'];

    const okUrl = await assertSafeCrawlUrl('https://restaurant.co.zw/contact', publicResolver);
    assert.equal(okUrl.hostname, 'restaurant.co.zw');

    await assert.rejects(
        () => assertSafeCrawlUrl('file:///etc/passwd', publicResolver),
        UnsafeUrlError
    );
    await assert.rejects(
        () => assertSafeCrawlUrl('https://user:pass@restaurant.co.zw', publicResolver),
        UnsafeUrlError
    );
    await assert.rejects(
        () => assertSafeCrawlUrl('http://169.254.169.254/latest/meta-data/', publicResolver),
        UnsafeUrlError
    );
    await assert.rejects(
        () => assertSafeCrawlUrl('https://dual-homed.example.com', privateResolver),
        UnsafeUrlError
    );
    await assert.rejects(
        () => assertSafeCrawlUrl('https://rebind.example.com', metadataResolver),
        UnsafeUrlError
    );
});

test('isSameSiteCrawlTarget keeps sub-page crawling on the same website host', () => {
    const base = new URL('https://www.pabloz.co.zw/');
    assert.equal(isSameSiteCrawlTarget(base, 'https://pabloz.co.zw/contact'), true);
    assert.equal(isSameSiteCrawlTarget(base, 'https://www.pabloz.co.zw/about'), true);
    assert.equal(isSameSiteCrawlTarget(base, 'https://evil.example.com/contact'), false);
    assert.equal(isSameSiteCrawlTarget(base, 'javascript:alert(1)'), false);
});
