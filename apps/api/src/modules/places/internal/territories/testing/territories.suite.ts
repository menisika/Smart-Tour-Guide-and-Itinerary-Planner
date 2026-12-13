import OpeningHours from 'opening_hours';
import { beforeAll, describe, expect, it } from 'vitest';

import { type Database, sql, type UnitOfWork } from '../../../../../platform/database/index.ts';
import type { AccessRules, Boundary, CombinedAccessRules, Place } from '../../../places.api.ts';
import { type NewPlace, PlacesBase } from '../../base/places-base.ts';
import { isRejectedAsStop } from '../nested-stops.ts';
import { Territories } from '../territories.ts';

/**
 * What the tree of Territories must give, shown against a real Postgres with
 * PostGIS and the migrations applied: `apps/api/integration/` runs this suite
 * on a database of its own (`pnpm test:integration`).
 *
 * Everything here is invented and lies at a point of open sea. Each group of
 * tests loads a city of its own, and the cities lie on top of one another: a
 * Territory of one city that became the parent of a Place of another would
 * fail the group that owns the Place.
 */
export interface TerritoriesContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
}

const REGION = 'country-a';
const CALENDAR = 'calendar-a';

type Rectangle = readonly [west: number, south: number, east: number, north: number];
type Point = readonly [longitude: number, latitude: number];

function boundaryOf([west, south, east, north]: Rectangle): Boundary {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    ],
  };
}

/** A Place of a fixture: a Territory when it has a rectangle, a point otherwise. */
interface Given {
  readonly key: string;
  readonly territory?: Rectangle;
  readonly at?: Point;
  readonly manual?: boolean;
  readonly accessRules?: AccessRules;
  /** Outside every city when `null`. */
  readonly cityId?: string | null;
}

function newPlace(cityId: string, given: Given): NewPlace {
  const [west, south, east, north] = given.territory ?? [0, 0, 0, 0];
  const [longitude, latitude] = given.at ?? [(west + east) / 2, (south + north) / 2];

  return {
    regionId: REGION,
    cityId: given.cityId === undefined ? cityId : given.cityId,
    kindId: 'sight',
    status: 'open',
    typicalVisitSeconds: 600,
    parentTerritoryId: null,
    manual: given.manual ?? false,
    triggerRadiusMeters: null,
    hidden: false,
    themeScores: [],
    location: { latitude, longitude },
    boundary: given.territory === undefined ? null : boundaryOf(given.territory),
    names: [{ locale: 'eo', name: given.key, origin: 'source', local: true }],
    accessRules: given.accessRules ?? null,
    parking: [],
  };
}

/**
 * Three levels of nesting, two Territories that overlap, two that are the same
 * ground, and one that straddles the edge of another.
 *
 * ```
 * estate ─┬─ garden ─── courtyard ─── fountain
 *         │     └─ bench
 *         ├─ meadow ─── oak            (the oak stands where garden and meadow overlap)
 *         ├─ twin ─── twin ─── statue  (the same boundary twice)
 *         ├─ gate                      (on the boundary of the estate)
 *         └─ kiosk
 * annex ─┬─ lamp                       (the annex lies half outside the estate)
 *        └─ post                       (in the half that lies inside it)
 * islet
 * buoy
 * ```
 */
const nesting: readonly Given[] = [
  { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
  { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16] },
  { key: 'courtyard', territory: [0.12, 0.12, 0.13, 0.13] },
  { key: 'meadow', territory: [0.15, 0.15, 0.19, 0.19] },
  { key: 'twin-a', territory: [0.17, 0.11, 0.18, 0.12] },
  { key: 'twin-b', territory: [0.17, 0.11, 0.18, 0.12] },
  { key: 'annex', territory: [0.195, 0.195, 0.205, 0.205] },
  { key: 'islet', territory: [0.3, 0.3, 0.31, 0.31] },
  { key: 'fountain', at: [0.125, 0.125] },
  { key: 'bench', at: [0.14, 0.115] },
  { key: 'oak', at: [0.155, 0.155] },
  { key: 'gate', at: [0.1, 0.15] },
  { key: 'statue', at: [0.175, 0.115] },
  { key: 'kiosk', at: [0.105, 0.195] },
  { key: 'lamp', at: [0.203, 0.203] },
  { key: 'post', at: [0.197, 0.197] },
  { key: 'buoy', at: [0.25, 0.25] },
];

type Identifiers = Readonly<Record<string, string>>;

function identifierOf(ids: Identifiers, key: string): string {
  const id = ids[key];
  if (id === undefined) throw new Error(`The fixture has no Place "${key}".`);
  return id;
}

/** The parent each Place of `nesting` must get, by key; `null` for none. */
function expectedParents(ids: Identifiers): Record<string, string | null> {
  // Two Territories of the same size: the one with the smaller identifier is the smaller.
  const [lowerTwin, upperTwin] =
    BigInt(identifierOf(ids, 'twin-a')) < BigInt(identifierOf(ids, 'twin-b'))
      ? ['twin-a', 'twin-b']
      : ['twin-b', 'twin-a'];

  return {
    estate: null,
    garden: 'estate',
    courtyard: 'garden',
    meadow: 'estate',
    [lowerTwin]: upperTwin,
    [upperTwin]: 'estate',
    annex: null,
    islet: null,
    fountain: 'courtyard',
    bench: 'garden',
    oak: 'meadow',
    gate: 'estate',
    statue: lowerTwin,
    kiosk: 'estate',
    lamp: 'annex',
    post: 'annex',
    buoy: null,
  };
}

/** The same items in another order, the same one for the same seed. */
function shuffled<Item>(items: readonly Item[], seed: number): Item[] {
  const result = [...items];
  let state = seed;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 48271) % 2147483647;
    const other = state % (index + 1);
    [result[index], result[other]] = [result[other] as Item, result[index] as Item];
  }
  return result;
}

const MINUTES_OF_DAY = 24 * 60;
const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
type Weekday = (typeof weekdays)[number];

function clock(minute: number): string {
  const hours = String(Math.floor(minute / 60)).padStart(2, '0');
  return `${hours}:${String(minute % 60).padStart(2, '0')}`;
}

/**
 * When a visit is possible in an ordinary week, read from the rule set alone:
 * the minutes at which every level with known hours is open, by the standard
 * parser. This is a check of the rule set, not the resolver — it knows no
 * calendar and no time zone, and walks a week of wall-clock minutes.
 */
function availability(combined: CombinedAccessRules): Record<Weekday, string[]> {
  const known = combined.levels.flatMap(({ rules }) =>
    rules?.hoursConfidence === 'known' && rules.openingHours !== null
      ? [new OpeningHours(rules.openingHours)]
      : [],
  );
  const week = {} as Record<Weekday, string[]>;

  weekdays.forEach((weekday, day) => {
    const spans: string[] = [];
    let openedAt: number | null = null;

    for (let minute = 0; minute <= MINUTES_OF_DAY; minute += 1) {
      // The fifth of a January that starts on a Thursday is a Monday.
      const open =
        minute < MINUTES_OF_DAY &&
        known.every((hours) => hours.getState(new Date(2026, 0, 5 + day, 0, minute)));

      if (open && openedAt === null) openedAt = minute;
      if (!open && openedAt !== null) {
        spans.push(`${clock(openedAt)}-${clock(minute)}`);
        openedAt = null;
      }
    }
    week[weekday] = spans;
  });

  return week;
}

function known(openingHours: string, amountMinor: number | null, ticket: boolean | null) {
  return {
    openingHours,
    hoursConfidence: 'known',
    price: amountMinor === null ? null : { amountMinor, currency: 'XTS' },
    ticketRequired: ticket,
  } satisfies AccessRules;
}

export function describeTerritories(context: () => TerritoriesContext): void {
  describe('the tree of Territories', () => {
    let base: PlacesBase;
    let territories: Territories;
    let unitOfWork: UnitOfWork;

    beforeAll(async () => {
      const given = context();
      unitOfWork = given.unitOfWork;
      base = new PlacesBase(given.database);
      territories = new Territories(given.database);

      await unitOfWork.run(async (tx) => {
        await base.addHolidayCalendar(tx, CALENDAR);
        await base.addRegion(tx, { regionId: REGION, parentRegionId: null });
      });
    });

    /** Loads a city of its own with the Places given, in the order given. */
    async function load(cityId: string, places: readonly Given[]): Promise<Identifiers> {
      return unitOfWork.run(async (tx) => {
        await base.addCity(tx, {
          cityId,
          regionId: REGION,
          boundary: boundaryOf([0, 0, 1, 1]),
          timeZone: 'Etc/GMT-3',
          holidayCalendarId: CALENDAR,
          graphMarginMeters: 0,
          languages: ['eo'],
        });

        const ids: Record<string, string> = {};
        for (const given of places) {
          ids[given.key] = (await base.createPlace(tx, newPlace(cityId, given))).placeId;
        }
        return ids;
      });
    }

    const assignParents = (cityId: string) =>
      unitOfWork.run((tx) => territories.assignParents(tx, cityId));

    async function placeOf(ids: Identifiers, key: string): Promise<Place> {
      const place = await base.findPlace(identifierOf(ids, key));
      if (place === null) throw new Error(`The base lost the Place "${key}".`);
      return place;
    }

    /** The parent of every Place loaded, as the key of the fixture. */
    async function parentsOf(ids: Identifiers): Promise<Record<string, string | null>> {
      const keyOf = new Map(Object.entries(ids).map(([key, id]) => [id, key]));
      const parents: Record<string, string | null> = {};

      for (const key of Object.keys(ids)) {
        const parentId = (await placeOf(ids, key)).parentTerritoryId;
        parents[key] = parentId === null ? null : (keyOf.get(parentId) ?? `not ours: ${parentId}`);
      }
      return parents;
    }

    // Declared first: in the database of its own that the suite is given, the
    // identifiers issued here run from one digit into two.
    describe('a Territory with no known Entrance', () => {
      const plots: readonly Given[] = Array.from({ length: 12 }, (_, index) => ({
        key: `plot-${index}`,
        territory: [0.1 + index * 0.01, 0.4, 0.105 + index * 0.01, 0.405],
      }));

      it('is flagged for the Curator, and one with an Entrance is not', async () => {
        const ids = await load('city-entrances', [
          { key: 'walled', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'open', territory: [0.3, 0.3, 0.4, 0.4] },
          { key: 'stone', at: [0.35, 0.35] },
        ]);
        await unitOfWork.run((tx) =>
          base.addEntrance(tx, identifierOf(ids, 'walled'), { latitude: 0.1, longitude: 0.15 }),
        );

        expect(await territories.territoriesWithoutEntrance('city-entrances')).toEqual([
          identifierOf(ids, 'open'),
        ]);
      });

      it('is open on all sides: it takes its place in the tree like any other', async () => {
        const ids = await load('city-open-sides', [
          { key: 'open', territory: [0.3, 0.3, 0.4, 0.4], accessRules: known('24/7', 300, true) },
          { key: 'stone', at: [0.35, 0.35] },
        ]);

        await assignParents('city-open-sides');

        expect(await territories.territoriesWithoutEntrance('city-open-sides')).toEqual([
          identifierOf(ids, 'open'),
        ]);
        expect((await placeOf(ids, 'stone')).parentTerritoryId).toBe(identifierOf(ids, 'open'));
        expect(await territories.combinedAccessRules(identifierOf(ids, 'stone'))).toMatchObject({
          prices: [{ amountMinor: 300, currency: 'XTS' }],
          ticketRequired: true,
        });
      });

      it('is listed in the order of the identifiers as numbers, not as texts', async () => {
        const ids = await load('city-many-plots', plots);
        const issued = plots.map((plot) => identifierOf(ids, plot.key));

        const flagged = await territories.territoriesWithoutEntrance('city-many-plots');

        // Identifiers are issued in ascending order, so the order of loading is the order asked for.
        expect(flagged).toEqual(issued);
      });

      it('is flagged in its own city only, and a city that was not loaded has none', async () => {
        await load('city-plots-a', [{ key: 'plot', territory: [0.1, 0.1, 0.2, 0.2] }]);
        const other = await load('city-plots-b', [
          { key: 'plot', territory: [0.1, 0.1, 0.2, 0.2] },
        ]);

        expect(await territories.territoriesWithoutEntrance('city-plots-b')).toEqual([
          identifierOf(other, 'plot'),
        ]);
        expect(await territories.territoriesWithoutEntrance('city-nowhere')).toEqual([]);
      });
    });

    describe('the parent of a Place', () => {
      const orders: readonly (readonly [string, readonly Given[]])[] = [
        ['as written', nesting],
        ['reversed', nesting.toReversed()],
        ['shuffled once', shuffled(nesting, 7)],
        ['shuffled again', shuffled(nesting, 1009)],
        ['shuffled a third time', shuffled(nesting, 65537)],
      ];

      it('the orders of loading differ, and the twins swap places among them', () => {
        const written = orders.map(([, places]) => places.map((given) => given.key).join(' '));
        const twinAFirst = orders.map(
          ([, places]) =>
            places.findIndex((given) => given.key === 'twin-a') <
            places.findIndex((given) => given.key === 'twin-b'),
        );

        expect(new Set(written).size).toBe(orders.length);
        expect(new Set(twinAFirst)).toEqual(new Set([true, false]));
      });

      it.each(orders)(
        'is the smallest Territory that contains it, loaded %s',
        async (name, places) => {
          const cityId = `city-order-${name.replaceAll(' ', '-')}`;
          const ids = await load(cityId, places);
          const expected = expectedParents(ids);

          const changed = await assignParents(cityId);

          expect(await parentsOf(ids)).toEqual(expected);
          expect(changed).toBe(Object.values(expected).filter((parent) => parent !== null).length);
        },
      );

      it('does not change when the parents are computed a second time', async () => {
        const ids = await load('city-twice', nesting);

        await assignParents('city-twice');
        const first = await parentsOf(ids);
        const changedAgain = await assignParents('city-twice');

        expect(changedAgain).toBe(0);
        expect(await parentsOf(ids)).toEqual(first);
      });

      it('is computed over a parent that was stated: a wrong one is replaced, or removed', async () => {
        const ids = await load('city-stated', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'islet', territory: [0.3, 0.3, 0.31, 0.31] },
          { key: 'kiosk', at: [0.105, 0.195] },
          { key: 'buoy', at: [0.25, 0.25] },
        ]);
        // Both are said to stand on the islet; neither does.
        await unitOfWork.run((tx) =>
          tx.query(sql`
            update places.place
               set parent_territory_id = ${identifierOf(ids, 'islet')}
             where place_id = any (${[identifierOf(ids, 'kiosk'), identifierOf(ids, 'buoy')]}::bigint[])
          `),
        );

        const changed = await assignParents('city-stated');

        expect(changed).toBe(2);
        expect(await parentsOf(ids)).toEqual({
          estate: null,
          islet: null,
          kiosk: 'estate',
          buoy: null,
        });
      });

      it('follows a Territory that appears later, and only the Places inside it change', async () => {
        const ids = await load('city-later', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'fountain', at: [0.125, 0.125] },
          { key: 'bench', at: [0.14, 0.115] },
          { key: 'kiosk', at: [0.105, 0.195] },
        ]);
        await assignParents('city-later');

        const garden = await unitOfWork.run((tx) =>
          base.createPlace(
            tx,
            newPlace('city-later', { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16] }),
          ),
        );
        const changed = await assignParents('city-later');

        // The garden itself, and the two Places that stand in it.
        expect(changed).toBe(3);
        expect(await parentsOf({ ...ids, garden: garden.placeId })).toEqual({
          estate: null,
          garden: 'estate',
          fountain: 'garden',
          bench: 'garden',
          kiosk: 'estate',
        });
      });

      it('writes a change of parent as a change record of its own, and a Place whose parent stays keeps its references', async () => {
        const ids = await load('city-provenance', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'kiosk', at: [0.105, 0.195] },
          { key: 'buoy', at: [0.25, 0.25] },
        ]);
        await unitOfWork.run((tx) =>
          tx.query(sql`
            with record as (
              insert into places.change_record default values returning change_record_id
            )
            update places.place
               set parent_territory_set_by = record.change_record_id,
                   parent_territory_confirmed_by = record.change_record_id
              from record
             where place_id = any (${[identifierOf(ids, 'kiosk'), identifierOf(ids, 'buoy')]}::bigint[])
          `),
        );

        await assignParents('city-provenance');

        const kiosk = await base.referencesOfPlace(identifierOf(ids, 'kiosk'));
        const buoy = await base.referencesOfPlace(identifierOf(ids, 'buoy'));
        // The kiosk got a parent, and the change is a record of its own.
        expect(kiosk?.attributes.parentTerritoryId.setBy).not.toBeNull();
        expect(kiosk?.attributes.parentTerritoryId.confirmedBy).toBe(
          kiosk?.attributes.parentTerritoryId.setBy,
        );
        expect(kiosk?.attributes.parentTerritoryId.setBy).not.toBe(
          buoy?.attributes.parentTerritoryId.setBy,
        );
        // The buoy has no parent before and after: nothing was replaced.
        expect(buoy?.attributes.parentTerritoryId.setBy).not.toBeNull();
        expect(buoy?.attributes.parentTerritoryId.confirmedBy).not.toBeNull();
      });

      it('is computed for the Places of the city asked for, and for no other', async () => {
        const asked = await load('city-asked', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'kiosk', at: [0.105, 0.195] },
          // Stands on the same ground and belongs to no city.
          { key: 'wanderer', at: [0.15, 0.15], cityId: null },
        ]);
        const other = await load('city-not-asked', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2] },
          { key: 'kiosk', at: [0.105, 0.195] },
        ]);

        const changed = await assignParents('city-asked');

        expect(changed).toBe(1);
        expect(await parentsOf(asked)).toEqual({ estate: null, kiosk: 'estate', wanderer: null });
        expect(await parentsOf(other)).toEqual({ estate: null, kiosk: null });
        expect(await assignParents('city-nowhere')).toBe(0);
      });
    });

    describe('the Access Rules that bind a Place', () => {
      // The example of specification §3.2: a garden with paid entry, open
      // 10:00–20:00, and a greenhouse in it with a ticket of its own, closed on
      // Mondays. The greenhouse opens before the garden does and closes before it.
      const gardenRules = known('Mo-Su 10:00-20:00', 1500, true);
      const greenhouseRules = known('Tu-Su 09:00-18:00', 700, true);
      let ids: Identifiers;

      beforeAll(async () => {
        ids = await load('city-garden', [
          { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16], accessRules: gardenRules },
          { key: 'greenhouse', at: [0.125, 0.125], accessRules: greenhouseRules },
        ]);
        await assignParents('city-garden');
      });

      it('are its own, then those of each Territory above it, with both tickets summed', async () => {
        const greenhouse = identifierOf(ids, 'greenhouse');

        expect(await territories.combinedAccessRules(greenhouse)).toEqual({
          placeId: greenhouse,
          levels: [
            { placeId: greenhouse, rules: greenhouseRules },
            { placeId: identifierOf(ids, 'garden'), rules: gardenRules },
          ],
          prices: [{ amountMinor: 2200, currency: 'XTS' }],
          pricesComplete: true,
          ticketRequired: true,
        } satisfies CombinedAccessRules);
      });

      it('leave the greenhouse no availability on Mondays, and on other days only inside both sets of hours', async () => {
        const combined = await territories.combinedAccessRules(identifierOf(ids, 'greenhouse'));
        if (combined === null) throw new Error('The greenhouse has no rules.');

        expect(availability(combined)).toEqual({
          Mo: [],
          Tu: ['10:00-18:00'],
          We: ['10:00-18:00'],
          Th: ['10:00-18:00'],
          Fr: ['10:00-18:00'],
          Sa: ['10:00-18:00'],
          Su: ['10:00-18:00'],
        });
      });

      it('are the garden’s own for the garden: nothing below a Territory binds it', async () => {
        const garden = identifierOf(ids, 'garden');
        const combined = await territories.combinedAccessRules(garden);
        if (combined === null) throw new Error('The garden has no rules.');

        expect(combined.levels).toEqual([{ placeId: garden, rules: gardenRules }]);
        expect(combined.prices).toEqual([{ amountMinor: 1500, currency: 'XTS' }]);
        expect(availability(combined).Mo).toEqual(['10:00-20:00']);
      });

      it('run up three levels, past a Territory that states none, to one open around the clock', async () => {
        const closing = {
          openingHours: 'Mo-Fr 09:00-17:00',
          hoursConfidence: 'known',
          price: null,
          ticketRequired: false,
        } satisfies AccessRules;
        const aroundTheClock = known('24/7', 250, false);
        const deep = await load('city-three-levels', [
          { key: 'estate', territory: [0.1, 0.1, 0.2, 0.2], accessRules: aroundTheClock },
          { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16] },
          { key: 'courtyard', territory: [0.12, 0.12, 0.13, 0.13], accessRules: gardenRules },
          { key: 'fountain', at: [0.125, 0.125], accessRules: closing },
        ]);
        await assignParents('city-three-levels');
        const fountain = identifierOf(deep, 'fountain');

        const combined = await territories.combinedAccessRules(fountain);
        if (combined === null) throw new Error('The fountain has no rules.');

        expect(combined).toEqual({
          placeId: fountain,
          levels: [
            { placeId: fountain, rules: closing },
            { placeId: identifierOf(deep, 'courtyard'), rules: gardenRules },
            { placeId: identifierOf(deep, 'garden'), rules: null },
            { placeId: identifierOf(deep, 'estate'), rules: aroundTheClock },
          ],
          // The fountain does not say what it costs, and the garden says nothing.
          prices: [{ amountMinor: 1750, currency: 'XTS' }],
          pricesComplete: false,
          ticketRequired: true,
        } satisfies CombinedAccessRules);
        // A Territory open around the clock with a nested Place that closes (§4.3).
        expect(availability(combined)).toMatchObject({
          Fr: ['10:00-17:00'],
          Sa: [],
        });
      });

      it('are nothing known for a Place that states none and stands in no Territory', async () => {
        const alone = await load('city-alone', [{ key: 'buoy', at: [0.25, 0.25] }]);
        await assignParents('city-alone');
        const buoy = identifierOf(alone, 'buoy');

        expect(await territories.combinedAccessRules(buoy)).toEqual({
          placeId: buoy,
          levels: [{ placeId: buoy, rules: null }],
          prices: [],
          pricesComplete: false,
          ticketRequired: null,
        } satisfies CombinedAccessRules);
      });

      it('are read inside the unit of work that computed the parents', async () => {
        const fresh = await load('city-same-transaction', [
          { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16], accessRules: gardenRules },
          { key: 'greenhouse', at: [0.125, 0.125], accessRules: greenhouseRules },
        ]);

        const combined = await unitOfWork.run(async (tx) => {
          await territories.assignParents(tx, 'city-same-transaction');
          return territories.combinedAccessRules(identifierOf(fresh, 'greenhouse'));
        });

        expect(combined?.levels.map((level) => level.placeId)).toEqual([
          identifierOf(fresh, 'greenhouse'),
          identifierOf(fresh, 'garden'),
        ]);
      });

      it('do not exist for a Place the base does not hold', async () => {
        expect(await territories.combinedAccessRules('999999999999')).toBeNull();
        expect(await territories.combinedAccessRules('place-1')).toBeNull();
      });

      it('end when parents written by hand form a ring: each level is met once', async () => {
        const ring = await load('city-ring', [
          { key: 'one', territory: [0.1, 0.1, 0.2, 0.2], accessRules: known('24/7', 100, null) },
          { key: 'two', territory: [0.1, 0.1, 0.2, 0.2], accessRules: known('24/7', 20, null) },
          { key: 'three', territory: [0.1, 0.1, 0.2, 0.2], accessRules: known('24/7', 3, null) },
        ]);
        const one = identifierOf(ring, 'one');
        const two = identifierOf(ring, 'two');
        const three = identifierOf(ring, 'three');
        await unitOfWork.run(async (tx) => {
          await tx.query(
            sql`update places.place set parent_territory_id = ${two} where place_id = ${one}`,
          );
          await tx.query(
            sql`update places.place set parent_territory_id = ${three} where place_id = ${two}`,
          );
          await tx.query(
            sql`update places.place set parent_territory_id = ${one} where place_id = ${three}`,
          );
        });

        const combined = await territories.combinedAccessRules(two);

        expect(combined?.levels.map((level) => level.placeId)).toEqual([two, three, one]);
        expect(combined?.prices).toEqual([{ amountMinor: 123, currency: 'XTS' }]);
      });
    });

    describe('a nested Place that positioning cannot find', () => {
      const places: readonly Given[] = [
        { key: 'garden', territory: [0.11, 0.11, 0.16, 0.16] },
        { key: 'courtyard', territory: [0.12, 0.12, 0.13, 0.13], manual: true },
        { key: 'hall', at: [0.125, 0.125], manual: true },
        { key: 'bench', at: [0.14, 0.115] },
        { key: 'cellar', at: [0.25, 0.25], manual: true },
        { key: 'buoy', at: [0.26, 0.26] },
      ];
      let ids: Identifiers;

      beforeAll(async () => {
        ids = await load('city-indoors', places);
        await assignParents('city-indoors');
      });

      it('is rejected as a stop, and a manual Place inside no Territory is not', async () => {
        // The hall stands in the courtyard, the courtyard in the garden: both are nested and manual.
        expect(await territories.nestedPlacesRejectedAsStops('city-indoors')).toEqual(
          [identifierOf(ids, 'courtyard'), identifierOf(ids, 'hall')].sort((a, b) =>
            BigInt(a) < BigInt(b) ? -1 : 1,
          ),
        );
        expect(await territories.nestedPlacesRejectedAsStops('city-nowhere')).toEqual([]);
      });

      it('stays in the base, marked manual, with the parent it has', async () => {
        const hall = await placeOf(ids, 'hall');

        expect(hall.manual).toBe(true);
        expect(hall.hidden).toBe(false);
        expect(hall.status).toBe('open');
        expect(hall.parentTerritoryId).toBe(identifierOf(ids, 'courtyard'));
      });

      it('is the Place the rule for one Place rejects', async () => {
        const rejected = new Set(await territories.nestedPlacesRejectedAsStops('city-indoors'));

        for (const { key } of places) {
          const place = await placeOf(ids, key);
          expect([key, isRejectedAsStop(place)]).toEqual([key, rejected.has(place.placeId)]);
        }
      });
    });
  });
}
