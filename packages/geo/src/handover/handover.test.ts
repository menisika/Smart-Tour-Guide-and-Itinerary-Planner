import { sharedRouteOf, type RoutePlace, type RouteVersion } from '@promenade/contracts';
import { coherentRouteVersionArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fileOf, gpxOf, kmlOf, ODBL_ADDRESS, OPENSTREETMAP_CREDIT } from './files.ts';
import { readGpx, readKml } from './read-back.ts';
import { degreesText, handoverOf, type HandoverRoute } from './route.ts';
import {
  appleMaps,
  googleMaps,
  type LinkTarget,
  linksOf,
  linkTargets,
  partsOf,
  yandexMaps,
} from './targets.ts';

const PAGE = 'https://promenade.test/r/0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10';
const words = {
  start: 'Start',
  finish: 'Finish',
  place: (place: RoutePlace) => place.names[0]?.name ?? place.placeId,
};

/** A generated Route version, handed over as the application and the Route Page hand it over. */
const handedOver = (version: RouteVersion): HandoverRoute =>
  handoverOf(
    sharedRouteOf(version, {
      pageId: '0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
      name: null,
      timeZone: 'UTC',
    }),
    'A walk',
    PAGE,
    words,
  );

/** A pair of coordinates as every output writes it. */
const pair = (longitude: number, latitude: number) =>
  `${degreesText(longitude)},${degreesText(latitude)}`;

/** Every pair of coordinates written in a link. */
function pairsInLink(link: string): Set<string> {
  const query = decodeURIComponent(link.slice(link.indexOf('?') + 1));
  const found = new Set<string>();
  for (const [, first, second] of query.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
    // Every target writes latitude first but for Yandex's placemark (`pt`, `ll`), which writes longitude first.
    const lngFirst = /(?:^|&)(?:pt|ll)=/.test(query) && !query.includes('rtext=');
    found.add(lngFirst ? `${first},${second}` : `${second},${first}`);
  }
  return found;
}

/** Every pair of coordinates a file holds, as `longitude,latitude`. */
function pairsInFile(route: HandoverRoute): Set<string> {
  const found = new Set<string>();
  for (const read of [readGpx(gpxOf(route).text), readKml(kmlOf(route).text)]) {
    for (const point of read.points) found.add(pair(point.longitude, point.latitude));
    for (const [longitude, latitude] of [...read.route, ...read.track]) {
      found.add(pair(longitude, latitude));
    }
  }
  return found;
}

/** What may be handed over: the Places of the stops, the ends picked on the map, the legs between two of them. */
function allowedPairs(version: RouteVersion): Set<string> {
  const { start, finish } = version.request;
  const allowed = new Set<string>();
  for (const place of version.places)
    allowed.add(pair(place.location.longitude, place.location.latitude));
  if (start.kind === 'point') allowed.add(pair(start.longitude, start.latitude));
  if (finish.kind === 'point') allowed.add(pair(finish.longitude, finish.latitude));
  const last = version.legLines.length - 1;
  version.legLines.forEach((line, index) => {
    if ((index === 0 && start.kind === 'cell') || (index === last && finish.kind === 'cell'))
      return;
    for (const [longitude, latitude] of line ?? []) allowed.add(pair(longitude, latitude));
  });
  return allowed;
}

/** What only the person's position gave: the centre of a cell and the line of the leg that touches it. */
function positionPairs(version: RouteVersion): Set<string> {
  const { start, finish } = version.request;
  const found = new Set<string>();
  const last = version.legLines.length - 1;
  if (start.kind === 'cell') {
    found.add(pair(start.centerLongitude, start.centerLatitude));
    for (const [longitude, latitude] of version.legLines[0] ?? [])
      found.add(pair(longitude, latitude));
  }
  if (finish.kind === 'cell') {
    found.add(pair(finish.centerLongitude, finish.centerLatitude));
    for (const [longitude, latitude] of version.legLines[last] ?? []) {
      found.add(pair(longitude, latitude));
    }
  }
  const allowed = allowedPairs(version);
  return new Set([...found].filter((one) => !allowed.has(one)));
}

describe('handing a Route over (property tests over generated Route versions)', () => {
  // None of them may call a network.
  beforeEach(() => {
    vi.stubGlobal('fetch', () => {
      throw new Error('Handing a Route over calls no network.');
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives a file that reads back to the stops in order, in GPX and in KML', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const route = handedOver(version);
        const stops = route.points.map((point) => pair(point.longitude, point.latitude));
        for (const read of [readGpx(gpxOf(route).text), readKml(kmlOf(route).text)]) {
          expect(read.points.map((point) => pair(point.longitude, point.latitude))).toEqual(stops);
          expect(read.points.map((point) => point.name.replace(/^\d+\. /, ''))).toEqual(
            route.points.map((point) => point.name),
          );
          if (stops.length > 1) {
            expect(read.route.map(([longitude, latitude]) => pair(longitude, latitude))).toEqual(
              stops,
            );
          }
          expect(read.name).toBe('A walk');
          expect(read.pageAddress).toBe(PAGE);
          expect(read.credit).toBe(OPENSTREETMAP_CREDIT);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('hands over only the stops and the legs between them, never what the position gave', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const route = handedOver(version);
        const allowed = allowedPairs(version);
        const position = positionPairs(version);
        const outputs = [
          pairsInFile(route),
          ...linkTargets.flatMap((target) => linksOf(route, target).map(pairsInLink)),
        ];
        for (const held of outputs) {
          for (const one of held) expect(allowed).toContain(one);
          for (const one of position) expect(held).not.toContain(one);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('splits a Route into parts that give every point once, in order, joined at their ends', () => {
    fc.assert(
      fc.property(
        coherentRouteVersionArbitrary,
        fc.integer({ min: 2, max: 12 }),
        fc.boolean(),
        (version, pointsPerLink, startMayBeLeftOut) => {
          const route = handedOver(version);
          const parts = partsOf(route, { pointsPerLink, startMayBeLeftOut });
          if (route.points.length === 0) {
            expect(parts).toEqual([]);
            return;
          }
          const joined = parts.flatMap((part, index) =>
            index === 0 ? part.points : part.points.slice(1),
          );
          expect(joined).toEqual(route.points);
          parts.forEach((part, index) => {
            expect(part.points.length).toBeGreaterThan(0);
            const room = part.fromPosition ? pointsPerLink - 1 : pointsPerLink;
            expect(part.points.length).toBeLessThanOrEqual(room);
            const before = parts[index - 1];
            if (before !== undefined) {
              expect(part.points[0]).toEqual(before.points[before.points.length - 1]);
              expect(part.fromPosition).toBe(false);
            }
          });
          expect(parts[0]?.fromPosition).toBe(route.fromPosition && startMayBeLeftOut);
        },
      ),
      { numRuns: 300 },
    );
  });
});

// ── The documented formats, on a fixture Route ─────────────────────────────

const stop = (name: string, latitude: number, longitude: number) => ({ name, latitude, longitude });

/** A Route of seven stops, the first a point picked on the map. */
const fixture: HandoverRoute = {
  name: 'Seven stops',
  pageAddress: PAGE,
  travelMode: 'foot',
  points: [
    stop('Start', 10.1, 20.1),
    stop('One', 10.2, 20.2),
    stop('Two', 10.3, 20.3),
    stop('Three', 10.4, 20.4),
    stop('Four', 10.5, 20.5),
    stop('Five', 10.6, 20.6),
    stop('Six', 10.7, 20.7),
  ],
  fromPosition: false,
  line: [
    [
      [20.1, 10.1],
      [20.15, 10.12],
      [20.2, 10.2],
    ],
  ],
};

const fromPosition = (points: number): HandoverRoute => ({
  ...fixture,
  points: fixture.points.slice(1, points + 1),
  fromPosition: true,
});

describe('Yandex Maps', () => {
  it('is rtext of latitude,longitude points joined by ~, with rtt=pd on foot', () => {
    expect(linksOf({ ...fixture, points: fixture.points.slice(0, 3) }, yandexMaps)).toEqual([
      'https://yandex.ru/maps/?rtext=10.1,20.1~10.2,20.2~10.3,20.3&rtt=pd',
    ]);
  });

  it('begins at the first Place when the start came from the position: it has no empty start', () => {
    expect(linksOf(fromPosition(2), yandexMaps)).toEqual([
      'https://yandex.ru/maps/?rtext=10.2,20.2~10.3,20.3&rtt=pd',
    ]);
  });

  it('shows a lone point as a placemark, longitude first', () => {
    expect(linksOf(fromPosition(1), yandexMaps)).toEqual([
      'https://yandex.ru/maps/?ll=20.2,10.2&pt=20.2,10.2&z=17',
    ]);
  });
});

describe('Google Maps', () => {
  it('is the directions link with origin, destination, waypoints joined by | and travelmode=walking', () => {
    expect(linksOf({ ...fixture, points: fixture.points.slice(0, 4) }, googleMaps)).toEqual([
      'https://www.google.com/maps/dir/?api=1&origin=10.1,20.1&destination=10.4,20.4&waypoints=10.2,20.2%7C10.3,20.3&travelmode=walking',
    ]);
  });

  it('leaves the origin out when the start came from the position', () => {
    expect(linksOf(fromPosition(3), googleMaps)).toEqual([
      'https://www.google.com/maps/dir/?api=1&destination=10.4,20.4&waypoints=10.2,20.2%7C10.3,20.3&travelmode=walking',
    ]);
  });

  it('holds three waypoints between its two ends, so seven points go in two parts', () => {
    const links = linksOf(fixture, googleMaps);
    expect(links).toEqual([
      'https://www.google.com/maps/dir/?api=1&origin=10.1,20.1&destination=10.5,20.5&waypoints=10.2,20.2%7C10.3,20.3%7C10.4,20.4&travelmode=walking',
      'https://www.google.com/maps/dir/?api=1&origin=10.5,20.5&destination=10.7,20.7&waypoints=10.6,20.6&travelmode=walking',
    ]);
    for (const link of links) expect(link.length).toBeLessThanOrEqual(2048);
  });
});

describe('Apple Maps', () => {
  it('is the unified directions URL with source, destination, a waypoint each and mode=walking', () => {
    expect(linksOf({ ...fixture, points: fixture.points.slice(0, 4) }, appleMaps)).toEqual([
      'https://maps.apple.com/directions?source=10.1,20.1&destination=10.4,20.4&waypoint=10.2,20.2&waypoint=10.3,20.3&mode=walking',
    ]);
  });

  it('leaves the source out when the start came from the position', () => {
    expect(linksOf(fromPosition(2), appleMaps)).toEqual([
      'https://maps.apple.com/directions?destination=10.3,20.3&waypoint=10.2,20.2&mode=walking',
    ]);
  });
});

describe('the targets', () => {
  it('list Yandex Maps first', () => {
    expect(linkTargets.map((target) => target.id)).toEqual(['yandex', 'google', 'apple']);
  });

  it('follow the Travel Mode of the Route', () => {
    const two = { ...fixture, points: fixture.points.slice(0, 2) };
    expect(linksOf({ ...two, travelMode: 'bicycle' }, yandexMaps)[0]).toContain('rtt=bc');
    expect(linksOf({ ...two, travelMode: 'bicycle' }, googleMaps)[0]).toContain(
      'travelmode=bicycling',
    );
    expect(linksOf({ ...two, travelMode: 'car' }, appleMaps)[0]).toContain('mode=driving');
  });

  // The longest Route (5–20 stops): the split S1.2-06 checks on the phones follows each target's data.
  it('split a Route of twenty stops by the number in their data, every part but the last full', () => {
    const twenty: HandoverRoute = {
      ...fixture,
      points: Array.from({ length: 20 }, (_, index) =>
        stop(`Stop ${String(index + 1)}`, 10 + index / 100, 20 + index / 100),
      ),
    };
    for (const target of linkTargets) {
      const parts = partsOf(twenty, target);
      expect(parts, target.id).toHaveLength(Math.ceil(19 / (target.pointsPerLink - 1)));
      for (const part of parts.slice(0, -1)) {
        expect(part.points, target.id).toHaveLength(target.pointsPerLink);
      }
      expect(linksOf(twenty, target), target.id).toHaveLength(parts.length);
    }
  });

  it('split by their limit alone: changing it changes the parts, and not the link of a part', () => {
    const roomier: LinkTarget = { ...googleMaps, pointsPerLink: 7 };
    expect(linksOf(fixture, roomier)).toHaveLength(1);
    const [part] = partsOf(fixture, roomier);
    if (part === undefined) throw new Error('One part.');
    expect(roomier.link(part, 'foot')).toBe(googleMaps.link(part, 'foot'));
    expect(linksOf(fixture, { ...googleMaps, pointsPerLink: 2 })).toHaveLength(6);
  });
});

describe('the files', () => {
  it('carry the name, the Route Page and the attribution, and nothing else of the Route', () => {
    const gpx = fileOf(fixture, 'gpx');
    expect(gpx.fileName).toBe('Seven stops.gpx');
    expect(gpx.mediaType).toBe('application/gpx+xml');
    expect(gpx.text).toContain('<gpx version="1.1"');
    expect(gpx.text).toContain(ODBL_ADDRESS);
    const kml = fileOf(fixture, 'kml');
    expect(kml.fileName).toBe('Seven stops.kml');
    expect(kml.text).toContain('xmlns="http://www.opengis.net/kml/2.2"');
    expect(readKml(kml.text).track).toEqual([
      [20.1, 10.1],
      [20.15, 10.12],
      [20.2, 10.2],
    ]);
  });

  it('write a name that holds markup as text', () => {
    const route = { ...fixture, name: 'Tom & Jerry <walk>', points: [stop('"A" & <B>', 1, 2)] };
    expect(readGpx(gpxOf(route).text).name).toBe('Tom & Jerry <walk>');
    expect(readKml(kmlOf(route).text).points[0]?.name).toBe('1. "A" & <B>');
    expect(gpxOf(route).fileName).toBe('Tom & Jerry walk.gpx');
  });

  it('leave the Route Page out while the server does not hold the Route', () => {
    const route = { ...fixture, pageAddress: null };
    expect(readGpx(gpxOf(route).text).pageAddress).toBeNull();
    expect(readKml(kmlOf(route).text).pageAddress).toBeNull();
  });
});
