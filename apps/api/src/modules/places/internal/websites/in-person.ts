import type { InPersonReason } from '@promenade/contracts';

import { ownWebsites } from './eligibility.ts';
import type { WebsiteHosts } from './website-data.ts';
import type { Reading, WatchedPlace } from './website-store.ts';

/** A Place on the list to check in person, and why. */
export interface InPersonEntry {
  readonly place: WatchedPlace;
  readonly reason: InPersonReason;
}

function byNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/** The day of an instant in UTC: `2026-12-14`. */
function dayOf(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/**
 * The order of the list to check in person (ADR-0031, point 19): how long
 * ago each Place was confirmed, then how much it matters.
 *
 * 1. A Place never confirmed — its status last confirmed by no confirmation
 *    record since it was gathered — comes first.
 * 2. Then by the day, in UTC, its status was last confirmed: the oldest first.
 * 3. On one day — and among those never confirmed — a Key Place before any
 *    other,
 * 4. then the more popular: more page views first, none last,
 * 5. then by identifier, as numbers.
 *
 * So a Place confirmed today goes to the end of the list, behind those
 * confirmed earlier, and a test computes the order by hand from the days of
 * the confirmations, the Key Places and the views.
 */
export function inPersonOrder(a: WatchedPlace, b: WatchedPlace): number {
  if (a.lastConfirmedAt === null && b.lastConfirmedAt !== null) return -1;
  if (a.lastConfirmedAt !== null && b.lastConfirmedAt === null) return 1;
  if (a.lastConfirmedAt !== null && b.lastConfirmedAt !== null) {
    const days = dayOf(a.lastConfirmedAt).localeCompare(dayOf(b.lastConfirmedAt));
    if (days !== 0) return days;
  }
  const keyA = a.keyPlace === null ? 1 : 0;
  const keyB = b.keyPlace === null ? 1 : 0;
  if (keyA !== keyB) return keyA - keyB;
  if (a.views !== b.views) {
    if (a.views === null) return 1;
    if (b.views === null) return -1;
    return b.views - a.views;
  }
  return byNumber(a.placeId, b.placeId);
}

/**
 * The list to check in person (ADR-0031, points 8 and 19): of the Places of
 * the areas opened to a Curator — not closed for good, merged, removed or
 * hidden —, those with no website of their own, and those whose website was
 * gone at its last reading; in {@link inPersonOrder}.
 */
export function inPersonList(
  watched: readonly WatchedPlace[],
  everyWebsite: readonly {
    readonly placeId: string;
    readonly tags: Readonly<Record<string, string>>;
  }[],
  lastReadings: ReadonlyMap<string, Reading>,
  hosts: WebsiteHosts,
): InPersonEntry[] {
  const own = ownWebsites(everyWebsite, hosts);
  const entries: InPersonEntry[] = [];
  for (const place of watched) {
    if (place.hidden) continue;
    if (lastReadings.get(place.placeId)?.outcome === 'gone') {
      entries.push({ place, reason: 'website-gone' });
    } else if (!own.has(place.placeId)) {
      entries.push({ place, reason: 'no-website' });
    }
  }
  return entries.sort((a, b) => inPersonOrder(a.place, b.place));
}
