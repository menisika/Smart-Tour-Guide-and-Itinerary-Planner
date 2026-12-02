import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Boundary, type GeoPoint, placeKinds } from '@promenade/contracts';
import OpeningHours from 'opening_hours';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { SeedPlace } from '../seed-format.ts';
import { seedProblems } from './seed-checks.ts';
import { readSeed } from './seed-files.ts';
import { townExpectationsSchema } from './testing/town-expectations.ts';

/**
 * The fixed town of the local environment (ADR-0027, point 11; ADR-0030,
 * point 13), as the seed in `apps/api/fixtures/small-fixed-city/seed`: what
 * the plan asks it to hold, and what the base must make of it —
 * `expected.json` beside the seed, derived here a second time from the seed
 * alone, with no database.
 *
 * The town is data. This file names its Places by the keys of the seed, which
 * say what each Place is, and never by a name of the town.
 */
const apiDir = join(import.meta.dirname, '../../../../..');
const townDir = join(apiDir, 'fixtures/small-fixed-city');

const seed = await readSeed(join(townDir, 'seed'));
const [town] = seed.cities;
if (town === undefined) throw new Error('The seed holds no city.');

const expected = townExpectationsSchema.parse(
  JSON.parse(readFileSync(join(townDir, 'expected.json'), 'utf8')),
);

const byKey = new Map(seed.places.map((place) => [place.key, place]));

function placeOf(key: string): SeedPlace {
  const place = byKey.get(key);
  if (place === undefined) throw new Error(`The seed holds no Place "${key}".`);
  return place;
}

/** A Place of the seed that has a boundary. */
interface Territory {
  readonly key: string;
  readonly location: GeoPoint;
  readonly boundary: Boundary;
}

const territories: Territory[] = seed.places.flatMap((place) =>
  place.boundary === null
    ? []
    : [{ key: place.key, location: place.location, boundary: place.boundary }],
);

function territoryOf(key: string): Territory {
  const territory = territories.find((one) => one.key === key);
  if (territory === undefined) throw new Error(`The seed holds no Territory "${key}".`);
  return territory;
}

// ── Geometry, on a patch small enough to be flat ────────────────────────────

type Position = readonly [number, number];
type Ring = readonly Position[];

const METERS_PER_DEGREE = 111_320;
const shrink = Math.cos((town.boundary.coordinates.flat(2)[0]?.[1] ?? 0) * (Math.PI / 180));

/** A position in metres from the origin of the coordinates. */
const flat = ([longitude, latitude]: Position): Position => [
  longitude * METERS_PER_DEGREE * shrink,
  latitude * METERS_PER_DEGREE,
];
const positionOf = (point: GeoPoint): Position => [point.longitude, point.latitude];
const pointOf = ([longitude, latitude]: Position): GeoPoint => ({ longitude, latitude });

function metersBetween(a: GeoPoint, b: GeoPoint): number {
  const [ax, ay] = flat(positionOf(a));
  const [bx, by] = flat(positionOf(b));
  return Math.hypot(ax - bx, ay - by);
}

/** The sides of a ring: each position with the one before it, the last one before the first. */
function sidesOf(ring: Ring): [Position, Position][] {
  return ring.flatMap((to, index) => {
    const from = ring.at(index - 1);
    return from === undefined ? [] : [[from, to] satisfies [Position, Position]];
  });
}

function ringHolds(ring: Ring, [x, y]: Position): boolean {
  let inside = false;
  for (const [[xj, yj], [xi, yi]] of sidesOf(ring)) {
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether the point lies inside the boundary: in a polygon and in none of its holes. */
function holds(boundary: Boundary, point: GeoPoint): boolean {
  const position = positionOf(point);
  return boundary.coordinates.some(
    ([outer, ...holes]) =>
      outer !== undefined &&
      ringHolds(outer, position) &&
      !holes.some((hole) => ringHolds(hole, position)),
  );
}

function ringArea(ring: Ring): number {
  let twice = 0;
  for (const [from, to] of sidesOf(ring)) {
    const [xj, yj] = flat(from);
    const [xi, yi] = flat(to);
    twice += xj * yi - xi * yj;
  }
  return Math.abs(twice) / 2;
}

/** The area inside the boundary, in square metres. */
function areaOf(boundary: Boundary): number {
  return boundary.coordinates.reduce(
    (sum, [outer, ...holes]) =>
      sum +
      (outer === undefined ? 0 : ringArea(outer)) -
      holes.reduce((inner, hole) => inner + ringArea(hole), 0),
    0,
  );
}

/** How far the point is from the nearest side of the boundary, in metres. */
function metersFromEdge(boundary: Boundary, point: GeoPoint): number {
  const [px, py] = flat(positionOf(point));
  let nearest = Number.POSITIVE_INFINITY;
  for (const ring of boundary.coordinates.flat()) {
    for (const [from, to] of sidesOf(ring)) {
      const [ax, ay] = flat(from);
      const [bx, by] = flat(to);
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const along =
        length === 0
          ? 0
          : Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length));
      nearest = Math.min(
        nearest,
        Math.hypot(px - (ax + along * (bx - ax)), py - (ay + along * (by - ay))),
      );
    }
  }
  return nearest;
}

/** The Territories that contain the Place, the smallest first; never the Place itself. */
function territoriesAround(place: SeedPlace): Territory[] {
  return territories
    .filter((territory) => territory.key !== place.key && holds(territory.boundary, place.location))
    .sort((a, b) => areaOf(a.boundary) - areaOf(b.boundary));
}

const parentOf = (place: SeedPlace): string | null => territoriesAround(place)[0]?.key ?? null;

// ── Opening hours, as the parser of ADR-0029 reads them ─────────────────────

/**
 * Whether the parser reads the hours. A rule for public holidays is put aside
 * first: the parser would look them up in a table of its own by country, and
 * the town has none — its calendar is data, expanded into dates before the
 * hours are parsed (ADR-0029, point 1).
 */
function readable(openingHours: string): boolean {
  try {
    new OpeningHours(openingHours.replace(/;\s*PH[^;]*/g, ''));
    return true;
  } catch {
    return false;
  }
}

/** The open spans of one plain week, as offsets in minutes from its Monday 00:00. */
function weekOf(openingHours: string): [number, number][] {
  // A Monday of a month in which no zone moves its clocks: whatever the zone
  // of the process, the week is seven whole days.
  const monday = new Date(2031, 0, 6);
  const nextMonday = new Date(2031, 0, 13);
  const minutes = (instant: Date) => Math.round((instant.getTime() - monday.getTime()) / 60_000);

  return new OpeningHours(openingHours)
    .getOpenIntervals(monday, nextMonday)
    .map(([from, to]) => [minutes(from), minutes(to)]);
}

const DAY = 24 * 60;

const experienceOf = (place: SeedPlace) =>
  place.experience ?? placeKinds.find((kind) => kind.kindId === place.kindId)?.defaultExperience;

const sorted = (values: Iterable<string>): string[] => [...values].sort();

describe('the fixed town, as a seed', () => {
  it('is read whole, and its files agree', () => {
    expect(seedProblems(seed)).toEqual([]);
    expect(seed.places.length).toBeGreaterThanOrEqual(20);
    // Small on purpose: its streets are drawn by hand around its Places.
    expect(seed.places.length).toBeLessThanOrEqual(40);
  });

  describe('is invented', () => {
    it('keeps time in a zone whose name is no place', () => {
      expect(town.timeZone).toMatch(/^Etc\//);
    });

    it('counts money in the currency code that is kept for tests and belongs to no country', () => {
      const currencies = seed.places.flatMap((place) => place.accessRules?.price?.currency ?? []);

      expect(new Set(currencies)).toEqual(new Set(['XTS']));
    });

    it('has every identifier that names it or its country on the list of names kept out of code', () => {
      const { names } = z
        .object({ names: z.array(z.string()) })
        .parse(
          JSON.parse(readFileSync(join(apiDir, 'fixtures/names-kept-out-of-code.json'), 'utf8')),
        );
      const kept = names.map((name) => name.toLowerCase());
      const identifiers = [
        town.cityId,
        ...seed.regions.map((region) => region.regionId),
        ...seed.holidayCalendars.map((calendar) => calendar.holidayCalendarId),
        ...seed.areas.map((area) => area.areaId),
      ];

      expect(
        identifiers.filter((id) => !kept.some((name) => id.toLowerCase().includes(name))),
      ).toEqual([]);
    });

    it('names no Place by a key that carries a name of the town', () => {
      const words = new Set([town.cityId, ...seed.regions.map((region) => region.regionId)]);

      expect(
        seed.places.filter((place) => [...words].some((word) => place.key.includes(word))),
      ).toEqual([]);
    });
  });

  describe('holds what the plan asks of it', () => {
    it('a garden Territory with Entrances, and a greenhouse inside it with a ticket of its own', () => {
      const garden = placeOf('botanical-garden');
      const greenhouse = placeOf('greenhouse');

      expect(garden.boundary).not.toBeNull();
      expect(seed.entrances.filter((entrance) => entrance.territory === garden.key)).toHaveLength(
        2,
      );
      expect(garden.accessRules).toMatchObject({ hoursConfidence: 'known', ticketRequired: true });
      expect(garden.accessRules?.price?.amountMinor).toBeGreaterThan(0);

      expect(parentOf(greenhouse)).toBe(garden.key);
      expect(greenhouse.accessRules).toMatchObject({
        hoursConfidence: 'known',
        ticketRequired: true,
      });
      expect(greenhouse.accessRules?.price?.amountMinor).toBeGreaterThan(0);
    });

    it('the greenhouse is closed on Mondays, and open only while the garden is', () => {
      const garden = weekOf(placeOf('botanical-garden').accessRules?.openingHours ?? '');
      const greenhouse = weekOf(placeOf('greenhouse').accessRules?.openingHours ?? '');

      expect(greenhouse.length).toBeGreaterThan(0);
      // The week starts on its Monday.
      expect(greenhouse.filter(([from]) => from < DAY)).toEqual([]);
      expect(garden.filter(([from]) => from < DAY)).toHaveLength(1);
      for (const [from, to] of greenhouse) {
        expect(garden.some(([opens, closes]) => opens <= from && to <= closes)).toBe(true);
      }
    });

    it('Venues a Curator has selected and Venues nobody has', () => {
      const venues = seed.places.filter((place) => place.kindId === 'venue');

      expect(venues.filter((venue) => venue.curatorSelected).length).toBeGreaterThanOrEqual(2);
      expect(venues.filter((venue) => !venue.curatorSelected).length).toBeGreaterThanOrEqual(2);
      // Only a Curator selects, and only a Venue needs it (`PLC-6`).
      expect(
        seed.places.filter((place) => place.curatorSelected && place.kindId !== 'venue'),
      ).toEqual([]);
    });

    it('lodging, a memorial plaque, a memorial of a war, and a Place of which nothing is known but its name', () => {
      expect(
        seed.places.filter((place) => place.kindId === 'lodging').length,
      ).toBeGreaterThanOrEqual(2);
      expect(placeOf('memorial-plaque').kindId).toBe('memorial-plaque');
      expect(placeOf('war-memorial').tags).toMatchObject({ memorial: 'war_memorial' });

      const bare = placeOf('old-well');
      expect(bare.tags).toEqual({});
      expect(bare.themeScores).toEqual([]);
      expect(bare.accessRules).toBeNull();
      expect(bare.names).toHaveLength(1);
    });

    it('at least one Place of every kind the base keeps', () => {
      expect(sorted(new Set(seed.places.map((place) => place.kindId)))).toEqual(
        sorted(placeKinds.map((kind) => kind.kindId)),
      );
    });

    it('every status but "unknown" a Place of a source can have', () => {
      expect(new Set(seed.places.map((place) => place.status))).toEqual(
        new Set(['open', 'temporarily-closed', 'permanently-closed']),
      );
    });

    it('two Places marked manual: one nested in a Territory, which is therefore no stop, and one that stands in none', () => {
      const manual = seed.places.filter((place) => place.manual);

      expect(manual.map((place) => [place.key, parentOf(place)])).toEqual([
        ['herbarium-hall', 'botanical-garden'],
        ['arcade-mosaic', null],
      ]);
      expect(manual.filter((place) => parentOf(place) !== null).map((place) => place.key)).toEqual(
        expected.nestedPlacesRejectedAsStops,
      );
    });

    it('theme scores on a few Places only, so that the others fall back on kind and tags', () => {
      const scored = seed.places.filter((place) => place.themeScores.length > 0);

      expect(scored.length).toBeGreaterThan(0);
      expect(scored.length).toBeLessThan(seed.places.length / 2);
    });
  });

  describe('names', () => {
    const [local, ...others] = town.languages;

    it('are in two languages', () => {
      expect(town.languages).toHaveLength(2);
    });

    it('every Place has its local name in the first language of the town', () => {
      for (const place of seed.places) {
        expect(
          place.names.filter((name) => name.local).map((name) => name.locale),
          place.key,
        ).toEqual([local]);
      }
    });

    it('every Place but the one nothing is known of is named in the other language too', () => {
      const unnamed = seed.places.filter((place) =>
        others.some((language) => !place.names.some((name) => name.locale === language)),
      );

      expect(unnamed.map((place) => place.key)).toEqual(['old-well']);
    });

    it('some names in the other language are transliterated, and marked so', () => {
      const origins = seed.places.flatMap((place) =>
        place.names.filter((name) => !name.local).map((name) => name.origin),
      );

      expect(new Set(origins)).toEqual(new Set(['source', 'transliterated']));
    });
  });

  describe('on the ground', () => {
    it('every Place, Entrance and parking point lies inside the town', () => {
      const points = [
        ...seed.places.flatMap((place) => [
          place.location,
          ...place.parking.map((parked) => parked.location),
        ]),
        ...seed.entrances.map((entrance) => entrance.location),
      ];

      expect(points.filter((point) => !holds(town.boundary, point))).toEqual([]);
    });

    it('every Territory lies inside the town, around its own point', () => {
      for (const territory of territories) {
        expect(holds(territory.boundary, territory.location), territory.key).toBe(true);
        for (const corner of territory.boundary.coordinates.flat(2)) {
          expect(holds(town.boundary, pointOf(corner)), territory.key).toBe(true);
        }
      }
    });

    it('an Entrance lies on the boundary of its Territory', () => {
      for (const entrance of seed.entrances) {
        const { boundary } = territoryOf(entrance.territory);

        expect(metersFromEdge(boundary, entrance.location), entrance.territory).toBeLessThan(1);
      }
    });

    it('no two Places stand closer than thirty metres, so that arriving at one is not arriving at another', () => {
      const close: string[] = [];
      seed.places.forEach((a, index) => {
        for (const b of seed.places.slice(index + 1)) {
          if (metersBetween(a.location, b.location) < 30) close.push(`${a.key} and ${b.key}`);
        }
      });

      expect(close).toEqual([]);
    });

    it('the areas of the town lie inside it, and one area lies outside every city', () => {
      for (const area of seed.areas.filter((one) => one.cityId !== null)) {
        // An area may share a side with the town: its corners are pulled a metre inwards.
        const corners = area.boundary.coordinates.flat(2).map(pointOf);
        const centre = {
          longitude: corners.reduce((sum, corner) => sum + corner.longitude, 0) / corners.length,
          latitude: corners.reduce((sum, corner) => sum + corner.latitude, 0) / corners.length,
        };
        for (const corner of corners) {
          const inwards = {
            longitude: corner.longitude + (centre.longitude - corner.longitude) * 0.01,
            latitude: corner.latitude + (centre.latitude - corner.latitude) * 0.01,
          };
          expect(holds(town.boundary, inwards), area.areaId).toBe(true);
        }
      }
      expect(seed.areas.filter((area) => area.cityId === null)).toHaveLength(1);
      expect(seed.areas.filter((area) => area.openedToCurator).length).toBeGreaterThan(0);
      expect(seed.areas.filter((area) => !area.openedToCurator).length).toBeGreaterThan(0);
    });
  });

  describe('the tree of Territories it must give', () => {
    it('is the one written in expected.json: the smallest Territory around each Place', () => {
      const parents = Object.fromEntries(
        seed.places.flatMap((place) => {
          const parent = parentOf(place);
          return parent === null ? [] : [[place.key, parent]];
        }),
      );

      expect(parents).toEqual(expected.parents);
    });

    it('is three levels deep under the garden', () => {
      expect(territoriesAround(placeOf('sundial')).map((territory) => territory.key)).toEqual([
        'rose-garden',
        'botanical-garden',
      ]);
    });

    it('has a Place inside two Territories that overlap, neither inside the other', () => {
      const around = territoriesAround(placeOf('fountain'));

      expect(around.map((territory) => territory.key)).toEqual(['market-square', 'city-park']);
      expect(parentOf(placeOf('market-square'))).toBeNull();
      expect(parentOf(placeOf('city-park'))).toBeNull();
      // Not a tie: the square is several times smaller than the park.
      expect(areaOf(territoryOf('city-park').boundary)).toBeGreaterThan(
        3 * areaOf(territoryOf('market-square').boundary),
      );
    });

    it('never rests on a tie: no Place lies on the boundary of a Territory, and no two Territories around one Place are of a size', () => {
      for (const place of seed.places) {
        for (const territory of territories.filter((one) => one.key !== place.key)) {
          expect(
            metersFromEdge(territory.boundary, place.location),
            `${place.key} by ${territory.key}`,
          ).toBeGreaterThan(5);
        }
        const sizes = territoriesAround(place).map((territory) =>
          Math.round(areaOf(territory.boundary)),
        );
        expect(new Set(sizes).size, place.key).toBe(sizes.length);
      }
    });

    it('has one Territory with no known Entrance, open around the clock, with a Place inside that closes', () => {
      const withEntrance = new Set(seed.entrances.map((entrance) => entrance.territory));
      const without = territories.filter((territory) => !withEntrance.has(territory.key));

      expect(without.map((territory) => territory.key)).toEqual(
        expected.territoriesWithoutEntrance,
      );
      expect(placeOf('city-park').accessRules?.openingHours).toBe('24/7');
      expect(parentOf(placeOf('park-cafe'))).toBe('city-park');
      expect(weekOf(placeOf('park-cafe').accessRules?.openingHours ?? '')).toHaveLength(7);
    });
  });

  describe('the opening hours it must give', () => {
    const stated = seed.places.filter((place) => place.accessRules?.hoursConfidence === 'known');

    it('are known where expected.json says so: the parser reads what the Place states', () => {
      const known = stated.filter((place) => readable(place.accessRules?.openingHours ?? ''));

      expect(sorted(known.map((place) => place.key))).toEqual(expected.hours.known);
    });

    it('include hours a source wrote in words, which no parser reads', () => {
      const unread = stated.filter((place) => !readable(place.accessRules?.openingHours ?? ''));

      expect(unread.map((place) => place.key)).toEqual(['planetarium']);
    });

    it('raise the warning where expected.json says so: unknown, at a Place visited inside', () => {
      const warned = seed.places.filter(
        (place) => !expected.hours.known.includes(place.key) && experienceOf(place) === 'inside',
      );

      expect(sorted(warned.map((place) => place.key))).toEqual(expected.hours.warnsOfUnknownHours);
    });

    it('include rules for public holidays, and hours that run past midnight', () => {
      const texts = stated.map((place) => place.accessRules?.openingHours ?? '');

      expect(texts.filter((text) => /\bPH\b/.test(text)).length).toBeGreaterThanOrEqual(2);
      expect(
        weekOf(placeOf('tavern').accessRules?.openingHours ?? '').some(
          ([from, to]) => Math.floor(from / DAY) !== Math.floor((to - 1) / DAY),
        ),
      ).toBe(true);
    });

    it('state unknown hours in both ways: no Access Rules at all, and rules without hours', () => {
      expect(placeOf('hostel').accessRules).toBeNull();
      expect(placeOf('tea-room').accessRules).toMatchObject({
        openingHours: null,
        hoursConfidence: 'unknown',
      });
    });
  });

  describe('its calendar', () => {
    const [calendar] = seed.holidayCalendars;
    const days = calendar?.days ?? [];
    const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

    it('is the one the town follows, with its days in ascending order', () => {
      expect(calendar?.holidayCalendarId).toBe(town.holidayCalendarId);
      expect(days.map((one) => one.day)).toEqual(sorted(days.map((one) => one.day)));
    });

    it('has holidays on working days of the week, and days off that are worked instead', () => {
      const holidays = days.filter((one) => one.kind === 'holiday');
      const worked = days.filter((one) => one.kind === 'working-day');

      expect(holidays.some((one) => weekday(one.day) >= 1 && weekday(one.day) <= 5)).toBe(true);
      expect(worked.length).toBeGreaterThan(0);
      // A day that is worked instead is a day that would have been off: a Saturday or a Sunday.
      expect(worked.filter((one) => weekday(one.day) !== 6 && weekday(one.day) !== 0)).toEqual([]);
    });

    it('covers three years in a row', () => {
      const years = sorted(new Set(days.map((one) => one.day.slice(0, 4)))).map(Number);

      expect(years).toHaveLength(3);
      expect((years[2] ?? 0) - (years[0] ?? 0)).toBe(2);
      for (const year of years) {
        expect(
          days.some((one) => one.kind === 'working-day' && one.day.startsWith(`${year}`)),
        ).toBe(true);
      }
    });
  });
});
