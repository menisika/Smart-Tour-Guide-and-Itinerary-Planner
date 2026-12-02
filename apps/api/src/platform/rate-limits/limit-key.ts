import { isIPv4, isIPv6 } from 'node:net';

import type { RequestCaller } from '../http/index.ts';

/**
 * What a limit attaches to (ADR-0028, point 1): the person a verified token
 * names, or — where there is none yet — the coarse prefix of the network
 * address. The kinds are those of `platform.costly_request_count.key_kind`.
 */
export interface LimitKey {
  readonly kind: 'person' | 'network';
  readonly value: string;
}

/**
 * The key of every caller whose address is not known or cannot be read. They
 * share one count rather than pass unlimited.
 */
export const UNKNOWN_NETWORK = 'unknown';

/** How many leading bits of an address make its coarse prefix. */
const IPV4_PREFIX_BITS = 24;
const IPV6_PREFIX_BITS = 48;

/**
 * The key of a caller. The full network address goes no further than this
 * function: what it returns is all that the limiter keeps in memory, the
 * counter writes to the database and either of them logs.
 */
export function limitKeyOf(caller: RequestCaller): LimitKey {
  if (caller.personId !== null) return { kind: 'person', value: caller.personId };

  const prefix = caller.networkAddress === null ? null : coarseNetworkPrefix(caller.networkAddress);
  return { kind: 'network', value: prefix ?? UNKNOWN_NETWORK };
}

/**
 * Cuts a network address to its coarse prefix: the first 24 bits of an IPv4
 * address, as `a.b.c.0/24`, and the first 48 bits of an IPv6 one, as
 * `x:y:z::/48`. An IPv4 address carried in an IPv6 one (`::ffff:a.b.c.d`) is
 * an IPv4 address. `null` when the text is not an address.
 */
export function coarseNetworkPrefix(address: string): string | null {
  // A link-local IPv6 address may name its interface: `fe80::1%eth0`.
  const [bare = ''] = address.trim().split('%', 1);

  if (isIPv4(bare)) return ipv4Prefix(bare.split('.').map(Number));
  if (!isIPv6(bare)) return null;

  const groups = ipv6Groups(bare);
  if (groups === null) return null;

  const mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (mapped) {
    const [high = 0, low = 0] = groups.slice(6);
    return ipv4Prefix([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  }

  const kept = groups.slice(0, IPV6_PREFIX_BITS / 16).map((group) => group.toString(16));
  return `${kept.join(':')}::/${IPV6_PREFIX_BITS}`;
}

function ipv4Prefix(octets: readonly number[]): string {
  return `${octets.slice(0, IPV4_PREFIX_BITS / 8).join('.')}.0/${IPV4_PREFIX_BITS}`;
}

/** The eight 16-bit groups of an IPv6 address that `isIPv6` accepted. */
function ipv6Groups(address: string): number[] | null {
  const halves = address.split('::');
  if (halves.length > 2) return null;

  const [head = '', tail = ''] = halves;
  const headGroups = groupsOf(head);
  const tailGroups = groupsOf(tail);
  const written = headGroups.length + tailGroups.length;
  // `::` stands for the groups of zeros that were left out.
  const omitted = halves.length === 2 ? 8 - written : 0;
  if (omitted < 0 || written + omitted !== 8) return null;

  return [...headGroups, ...new Array<number>(omitted).fill(0), ...tailGroups];
}

/** The groups of one side of `::`; a dotted IPv4 ending counts as two groups. */
function groupsOf(part: string): number[] {
  if (part === '') return [];

  return part.split(':').flatMap((group) => {
    if (!group.includes('.')) return [Number.parseInt(group, 16)];

    const [a = 0, b = 0, c = 0, d = 0] = group.split('.').map(Number);
    return [(a << 8) | b, (c << 8) | d];
  });
}
