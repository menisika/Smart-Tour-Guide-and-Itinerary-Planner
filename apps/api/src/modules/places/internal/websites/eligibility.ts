import type { WebsiteHosts } from './website-data.ts';

/** The tags a Place's own website is written under, in the order they are read. */
export const WEBSITE_TAGS = ['website', 'contact:website', 'url'] as const;

/** A website address as one text: no scheme, no `www.`, no trailing slash, the host in lower case. */
export function addressKey(address: string): string | null {
  try {
    const url = new URL(address);
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${path}${url.search}`;
  } catch {
    return null;
  }
}

/** The address a tag writes, as a URL to read: `www.site.by` is read as `https://www.site.by/`. */
export function addressOf(written: string): string | null {
  const text = written.split(';')[0]?.trim() ?? '';
  if (text === '' || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Whether a host is one of the list, or under one of them. */
function listed(host: string, hosts: WebsiteHosts): boolean {
  const bare = host.toLowerCase().replace(/^www\./, '');
  return Object.values(hosts.notOwn).some((list) =>
    list.some((one) => bare === one || bare.endsWith(`.${one}`)),
  );
}

/**
 * The website a Place's tags give, when it could be the Place's own: the
 * first of {@link WEBSITE_TAGS} that holds an address of the web, unless its
 * host is a social network, a map, a listing service or another host of the
 * list (ADR-0031, point 17). `null` when there is none. Whether another Place
 * shares it is {@link ownWebsites}'.
 */
export function websiteOf(
  tags: Readonly<Record<string, string>>,
  hosts: WebsiteHosts,
): string | null {
  for (const tag of WEBSITE_TAGS) {
    const written = tags[tag];
    if (written === undefined) continue;
    const address = addressOf(written);
    if (address === null) continue;
    return listed(new URL(address).hostname, hosts) ? null : address;
  }
  return null;
}

/**
 * Of Places and their tags, those whose website belongs to them alone: a
 * website of their own ({@link websiteOf}) that no other of the Places
 * given writes too — an address of a chain or a directory is no Place's own.
 * The Places given are all those whose websites could be shared: the whole
 * base, not one area.
 */
export function ownWebsites(
  places: readonly { readonly placeId: string; readonly tags: Readonly<Record<string, string>> }[],
  hosts: WebsiteHosts,
): ReadonlyMap<string, string> {
  const addresses = new Map<string, string>();
  const holders = new Map<string, number>();
  for (const place of places) {
    const address = websiteOf(place.tags, hosts);
    if (address === null) continue;
    const key = addressKey(address);
    if (key === null) continue;
    addresses.set(place.placeId, address);
    holders.set(key, (holders.get(key) ?? 0) + 1);
  }
  const own = new Map<string, string>();
  for (const [placeId, address] of addresses) {
    const key = addressKey(address);
    if (key !== null && holders.get(key) === 1) own.set(placeId, address);
  }
  return own;
}
