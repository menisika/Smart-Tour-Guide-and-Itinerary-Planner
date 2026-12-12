import {
  appleMaps,
  degreesText,
  googleMaps,
  type HandoverRoute,
  linkTargets,
  type LinkTarget,
  yandexMaps,
} from '@promenade/geo';
import { describe, expect, it } from 'vitest';

import {
  cutsOf,
  faultsOf,
  FROM_HERE_STOPS,
  fromHereFaults,
  fromHereOf,
  GOOGLE_MAX_LINK_LENGTH,
  readLink,
} from './cuts.ts';

/** A Route of twenty stops on made-up coordinates, as the check hands one over: begun at the position. */
const twenty: HandoverRoute = {
  name: 'Twenty stops',
  pageAddress: 'http://192.0.2.10:8080/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
  travelMode: 'foot',
  points: Array.from({ length: 20 }, (_, index) => ({
    name: `Stop ${String(index + 1)}`,
    latitude: 10.1234567 + index / 1000,
    longitude: -20.7654321 - index / 1000,
  })),
  fromPosition: true,
  line: [],
};
const pairs = twenty.points.map(
  (point) => `${degreesText(point.latitude)},${degreesText(point.longitude)}`,
);

describe('the links of the check', () => {
  const all = cutsOf(twenty);

  it('give each target in the order "Open in…" lists them, Yandex Maps first', () => {
    expect(all.map((one) => one.target.id)).toEqual(['yandex', 'google', 'apple']);
  });

  it('cut each target at every length from two stops to all twenty, by its own function', () => {
    for (const { target, cuts } of all) {
      expect(cuts.map((cut) => cut.stops)).toEqual(
        Array.from({ length: 19 }, (_, index) => index + 2),
      );
      for (const cut of cuts) {
        expect(cut.link).toBe(
          target.link({ points: twenty.points.slice(0, cut.stops), fromPosition: false }, 'foot'),
        );
      }
    }
  });

  it('bracket the number in each target’s data and the number Google documents for its application', () => {
    for (const { target, cuts } of all) {
      const lengths = cuts.map((cut) => cut.stops);
      expect(lengths).toContain(target.pointsPerLink);
      expect(Math.min(...lengths)).toBeLessThan(target.pointsPerLink);
      expect(Math.max(...lengths)).toBeGreaterThan(target.pointsPerLink);
    }
    expect(all[1]?.cuts.map((cut) => cut.stops)).toContain(11);
  });

  it('say in how many links the Route Page hands the Route over today', () => {
    // Twenty points begun at the position: Yandex names its first, Google and Apple leave the start out.
    expect(all.map((one) => one.partsToday)).toEqual([3, 5, 5]);
  });

  it('read back to their stops in order, on foot, each Google link within its length', () => {
    expect(faultsOf(twenty, all)).toEqual([]);
    const google = all[1]?.cuts.at(-1)?.link ?? '';
    expect(google.length).toBeLessThanOrEqual(GOOGLE_MAX_LINK_LENGTH);
  });

  it('read each documented format: Yandex rtext with rtt, Google origin, waypoints and destination, Apple source, waypoint and destination', () => {
    const [yandex, google, apple] = all.map((one) => one.cuts[2]?.link ?? '');
    expect(readLink(yandex ?? '')).toEqual({
      application: 'yandex',
      points: pairs.slice(0, 4),
      startLeftOut: false,
      mode: 'pd',
    });
    expect(yandex).toMatch(/^https:\/\/yandex\.ru\/maps\/\?rtext=[^&]+~[^&]+&rtt=pd$/);
    expect(readLink(google ?? '')).toEqual({
      application: 'google',
      points: pairs.slice(0, 4),
      startLeftOut: false,
      mode: 'walking',
    });
    expect(google).toMatch(
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=[^&]+&destination=[^&]+&waypoints=[^&]+%7C[^&]+&travelmode=walking$/,
    );
    expect(readLink(apple ?? '')).toEqual({
      application: 'apple',
      points: pairs.slice(0, 4),
      startLeftOut: false,
      mode: 'walking',
    });
    expect(apple).toMatch(
      /^https:\/\/maps\.apple\.com\/directions\?source=[^&]+&destination=[^&]+&waypoint=[^&]+&waypoint=[^&]+&mode=walking$/,
    );
  });

  it('catch a link that would not give its stops in order', () => {
    const reversing: LinkTarget = {
      ...yandexMaps,
      link: (part, mode) => yandexMaps.link({ ...part, points: [...part.points].reverse() }, mode),
    };
    const faults = faultsOf(twenty, cutsOf(twenty, [reversing]));
    expect(faults).toHaveLength(19);
    expect(faults[0]).toMatch(/^yandex, 2 stops: gives /);
  });

  it('catch a link that leaves its start out or names another mode', () => {
    const fromHere: LinkTarget = {
      ...googleMaps,
      link: (part, mode) => googleMaps.link({ ...part, fromPosition: true }, mode),
    };
    expect(faultsOf(twenty, cutsOf(twenty, [fromHere]))[0]).toBe(
      'google, 2 stops: leaves its start out.',
    );
    const driving: LinkTarget = {
      ...appleMaps,
      link: (part) => appleMaps.link(part, 'car'),
    };
    expect(faultsOf(twenty, cutsOf(twenty, [driving]))[0]).toBe(
      'apple, 2 stops: the mode is driving.',
    );
  });

  it('refuse a link of an application the check does not know', () => {
    expect(() => readLink('https://example.com/maps?rtext=1,2~3,4')).toThrow(/no application/);
  });
});

describe('the links that leave the start out', () => {
  const links = fromHereOf(twenty);

  it('are those of the targets that may leave it out, with the first few stops', () => {
    expect(links.map((one) => one.target.id)).toEqual(
      linkTargets.filter((target) => target.startMayBeLeftOut).map((target) => target.id),
    );
    expect(links.map((one) => one.target.id)).toEqual(['google', 'apple']);
    for (const one of links) expect(one.stops).toBe(FROM_HERE_STOPS);
  });

  it('name no start, and give the first stops in order', () => {
    expect(fromHereFaults(twenty, links)).toEqual([]);
    for (const one of links) {
      expect(readLink(one.link)).toMatchObject({
        startLeftOut: true,
        points: pairs.slice(0, FROM_HERE_STOPS),
      });
    }
  });

  it('are caught when a link names a start after all', () => {
    const named = links.map((one) => ({
      ...one,
      link: one.target.link(
        { points: twenty.points.slice(0, one.stops), fromPosition: false },
        'foot',
      ),
    }));
    expect(fromHereFaults(twenty, named)).toEqual([
      'google, from here to stop 4: names a start.',
      'apple, from here to stop 4: names a start.',
    ]);
  });
});
