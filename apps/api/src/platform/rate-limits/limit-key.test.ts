import { describe, expect, it } from 'vitest';

import { coarseNetworkPrefix, limitKeyOf, UNKNOWN_NETWORK } from './limit-key.ts';

/**
 * The addresses below are of the ranges reserved for documentation
 * (RFC 5737, RFC 3849): they belong to nobody.
 */
describe('the key a limit attaches to (ADR-0028, point 1)', () => {
  it('is the identifier of the person when a token named one, whatever the address', () => {
    expect(limitKeyOf({ personId: 'person-1', networkAddress: '203.0.113.77' })).toEqual({
      kind: 'person',
      value: 'person-1',
    });
  });

  it('is the first 24 bits of an IPv4 address when no person is known', () => {
    expect(limitKeyOf({ personId: null, networkAddress: '203.0.113.77' })).toEqual({
      kind: 'network',
      value: '203.0.113.0/24',
    });
  });

  it('is the same for two addresses of one coarse prefix, and differs across prefixes', () => {
    const key = (networkAddress: string) => limitKeyOf({ personId: null, networkAddress }).value;

    expect(key('198.51.100.1')).toBe(key('198.51.100.254'));
    expect(key('198.51.100.1')).not.toBe(key('198.51.101.1'));
    expect(key('2001:db8:aaaa:1::1')).toBe(key('2001:db8:aaaa:ffff:1:2:3:4'));
    expect(key('2001:db8:aaaa::1')).not.toBe(key('2001:db8:aaab::1'));
  });

  it.each([
    ['2001:db8:12:3456:789a:bcde:f012:3456', '2001:db8:12::/48'],
    ['2001:0DB8:00AB::1', '2001:db8:ab::/48'],
    ['2001:db8::1', '2001:db8:0::/48'],
    ['::1', '0:0:0::/48'],
    ['fe80::1%eth0', 'fe80:0:0::/48'],
  ])('cuts the IPv6 address %s to its first 48 bits', (address, prefix) => {
    expect(coarseNetworkPrefix(address)).toBe(prefix);
  });

  it.each([
    ['::ffff:203.0.113.77', '203.0.113.0/24'],
    ['::FFFF:203.0.113.77', '203.0.113.0/24'],
    ['::ffff:cb00:714d', '203.0.113.0/24'],
    ['0:0:0:0:0:ffff:cb00:714d', '203.0.113.0/24'],
  ])('treats the IPv4-mapped address %s as IPv4', (address, prefix) => {
    expect(coarseNetworkPrefix(address)).toBe(prefix);
  });

  it.each([[null], [''], ['not an address'], ['203.0.113'], ['203.0.113.77.1'], ['1::2::3']])(
    'keys a caller with no readable address (%s) as the one shared unknown caller',
    (networkAddress) => {
      expect(limitKeyOf({ personId: null, networkAddress })).toEqual({
        kind: 'network',
        value: UNKNOWN_NETWORK,
      });
    },
  );

  it('never holds the full address', () => {
    for (const address of ['203.0.113.77', '2001:db8:12:3456:789a:bcde:f012:3456']) {
      const key = limitKeyOf({ personId: null, networkAddress: address });

      expect(key.value).not.toContain(address);
      expect(key.value).not.toContain('77');
      expect(key.value).not.toContain('3456');
    }
  });
});
