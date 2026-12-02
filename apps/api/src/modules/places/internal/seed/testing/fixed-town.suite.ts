import { beforeAll, describe, expect, it } from 'vitest';

import type { Database, UnitOfWork } from '../../../../../platform/database/index.ts';
import type {
  HoursApi,
  HoursHorizon,
  ResolvedHours,
  ResolvedInterval,
  SeedApi,
  SeedSummary,
  TerritoriesApi,
} from '../../../places.api.ts';
import { PlacesBase } from '../../base/places-base.ts';
import type { Seed } from '../../seed-format.ts';
import { readSeed } from '../seed-files.ts';
import { type TownExpectations, townExpectationsSchema } from './town-expectations.ts';

/**
 * The fixed town through the three parts of the module together (S1.1-02):
 * its seed loaded into an empty base, the parents computed, the hours
 * resolved. `apps/api/integration/` runs this suite against a real Postgres
 * with the migrations applied and nothing in it.
 *
 * It is written against the interfaces of `places.api.ts` alone, so that it
 * holds whichever classes are bound to them. The town is data: the suite is
 * handed its folder and the file of what is expected of it, and names its
 * Places by the keys of the seed.
 */
export interface FixedTownContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  readonly seed: SeedApi;
  readonly territories: TerritoriesApi;
  readonly hours: HoursApi;
  /** The folder of the fixed town's seed. */
  readonly townSeedDir: string;
  /** The content of `expected.json` beside the seed, as JSON gives it. */
  readonly expectations: unknown;
}

const HOUR = 3600;

/** Two plain weeks from a Monday, in a year the calendar of the town does not reach. */
const twoWeeks: HoursHorizon = { firstDay: '2031-01-06', days: 14 };

export function describeFixedTown(context: () => FixedTownContext): void {
  describe('the fixed town, loaded from its seed', () => {
    let base: PlacesBase;
    let unitOfWork: UnitOfWork;
    let territories: TerritoriesApi;
    let hours: HoursApi;

    let town: Seed;
    let expected: TownExpectations;
    let summary: SeedSummary;
    let parentsChanged: number;
    let timeZone: string;

    beforeAll(async () => {
      const given = context();
      unitOfWork = given.unitOfWork;
      territories = given.territories;
      hours = given.hours;
      base = new PlacesBase(given.database);

      town = await readSeed(given.townSeedDir);
      expected = townExpectationsSchema.parse(given.expectations);
      timeZone = town.cities[0]?.timeZone ?? '';

      summary = await unitOfWork.run((tx) => given.seed.loadSeed(tx, given.townSeedDir));
      parentsChanged = await unitOfWork.run((tx) => territories.assignParents(tx, summary.cityId));
    });

    const idOf = (key: string): string => {
      const placeId = summary.placeIds[key];
      if (placeId === undefined) throw new Error(`The summary has no Place "${key}".`);
      return placeId;
    };

    const keyOf = (placeId: string): string => {
      const found = Object.entries(summary.placeIds).find(([, id]) => id === placeId);
      if (found === undefined) throw new Error(`The summary has no Place with "${placeId}".`);
      return found[0];
    };

    const rulesOf = (key: string) => {
      const rules = town.places.find((place) => place.key === key)?.accessRules;
      if (rules === undefined || rules === null) {
        throw new Error(`The seed states no Access Rules for "${key}".`);
      }
      return rules;
    };

    const hoursOf = async (key: string, horizon = twoWeeks): Promise<ResolvedHours> => {
      const resolved = await hours.resolveHours(idOf(key), horizon);
      if (resolved === null) throw new Error(`No hours for the Place "${key}".`);
      return resolved;
    };

    /** The day of the week an instant falls on in the town, whatever the zone of the process. */
    const weekdayOf = (instant: number): string =>
      new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(
        new Date(instant * 1000),
      );

    /** The time of day of an instant in the town, as `HH:MM`. */
    const clockOf = (instant: number): string =>
      new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(instant * 1000));

    const lasts = (interval: ResolvedInterval): number => interval.closesAt - interval.opensAt;

    describe('the tree of Territories', () => {
      it('gives every Place the smallest Territory around it for a parent, and no other Place any', async () => {
        const parents: Record<string, string> = {};
        for (const place of town.places) {
          const stored = await base.findPlace(idOf(place.key));
          if (stored === null) throw new Error(`The base holds no Place "${place.key}".`);
          if (stored.parentTerritoryId !== null) {
            parents[place.key] = keyOf(stored.parentTerritoryId);
          }
        }

        expect(parents).toEqual(expected.parents);
        expect(parentsChanged).toBe(Object.keys(expected.parents).length);
      });

      it('changes nothing when the parents are computed again', async () => {
        expect(await unitOfWork.run((tx) => territories.assignParents(tx, summary.cityId))).toBe(0);
      });

      it('flags the Territory with no known Entrance for the Curator', async () => {
        const flagged = await territories.territoriesWithoutEntrance(summary.cityId);

        expect(flagged.map(keyOf)).toEqual(expected.territoriesWithoutEntrance);
      });

      it('keeps the nested Place marked manual out of the stops, and in the base', async () => {
        const rejected = await territories.nestedPlacesRejectedAsStops(summary.cityId);

        expect(rejected.map(keyOf)).toEqual(expected.nestedPlacesRejectedAsStops);
      });

      it('binds the greenhouse by its own rules and the garden above it: two tickets, both prices', async () => {
        const combined = await territories.combinedAccessRules(idOf('greenhouse'));
        const own = rulesOf('greenhouse');
        const above = rulesOf('botanical-garden');
        if (own.price === null || above.price === null) {
          throw new Error('The seed states no price for the greenhouse or for the garden.');
        }

        expect(combined?.levels.map((level) => keyOf(level.placeId))).toEqual([
          'greenhouse',
          'botanical-garden',
        ]);
        expect(combined?.levels.map((level) => level.rules)).toEqual([own, above]);
        expect(combined?.prices).toEqual([
          {
            amountMinor: own.price.amountMinor + above.price.amountMinor,
            currency: own.price.currency,
          },
        ]);
        expect(combined?.pricesComplete).toBe(true);
        expect(combined?.ticketRequired).toBe(true);
      });

      it('binds the sundial by three levels: itself, the rose garden, the garden', async () => {
        const combined = await territories.combinedAccessRules(idOf('sundial'));

        expect(combined?.levels.map((level) => keyOf(level.placeId))).toEqual([
          'sundial',
          'rose-garden',
          'botanical-garden',
        ]);
      });
    });

    describe('the opening hours over two weeks', () => {
      it('the greenhouse has no interval on a Monday, and the garden has', async () => {
        const greenhouse = await hoursOf('greenhouse');
        const garden = await hoursOf('botanical-garden');

        expect(greenhouse.confidence).toBe('known');
        expect(greenhouse.intervals?.length).toBeGreaterThan(0);
        expect(
          greenhouse.intervals?.filter((interval) => weekdayOf(interval.opensAt) === 'Mon'),
        ).toEqual([]);
        expect(
          garden.intervals?.filter((interval) => weekdayOf(interval.opensAt) === 'Mon'),
        ).toHaveLength(2);
      });

      it('every other interval of the greenhouse lies inside one of the garden', async () => {
        const greenhouse = (await hoursOf('greenhouse')).intervals ?? [];
        const garden = (await hoursOf('botanical-garden')).intervals ?? [];

        // Six days a week, for two weeks.
        expect(greenhouse).toHaveLength(12);
        for (const interval of greenhouse) {
          expect(
            garden.some(
              (around) =>
                around.opensAt <= interval.opensAt && interval.closesAt <= around.closesAt,
            ),
          ).toBe(true);
        }
      });

      it('the intervals are in the time of the town', async () => {
        const garden = (await hoursOf('botanical-garden')).intervals ?? [];
        const stated = rulesOf('botanical-garden').openingHours;

        expect(garden).toHaveLength(14);
        for (const interval of garden) {
          expect(stated).toContain(`${clockOf(interval.opensAt)}-${clockOf(interval.closesAt)}`);
        }
      });

      it('a Place that states no hours, three levels down, is bound by the garden above it', async () => {
        const sundial = await hoursOf('sundial');
        const garden = await hoursOf('botanical-garden');

        expect(sundial.confidence).toBe('unknown');
        expect(sundial.intervals).toEqual(garden.intervals);
        expect(sundial.warnsOfUnknownHours).toBe(false);
      });

      it('a Place that closes, inside a Territory open around the clock, keeps its own hours', async () => {
        const cafe = (await hoursOf('park-cafe')).intervals ?? [];

        expect(cafe).toHaveLength(14);
        expect(new Set(cafe.map(lasts))).toEqual(new Set([12 * HOUR]));
      });

      it('hours that run past midnight end on the next day', async () => {
        const tavern = (await hoursOf('tavern')).intervals ?? [];
        const late = tavern.filter(
          (interval) => weekdayOf(interval.closesAt - 1) !== weekdayOf(interval.opensAt),
        );

        expect(late.map((interval) => weekdayOf(interval.opensAt))).toEqual([
          'Fri',
          'Sat',
          'Fri',
          'Sat',
        ]);
        expect(new Set(late.map(lasts))).toEqual(new Set([13 * HOUR]));
      });
    });

    describe('the opening hours of the whole town', () => {
      let resolved: readonly ResolvedHours[];

      beforeAll(async () => {
        resolved = await hours.resolveHoursOfCity(summary.cityId, twoWeeks);
      });

      const keysWhere = (test: (one: ResolvedHours) => boolean): string[] =>
        resolved
          .filter(test)
          .map((one) => keyOf(one.placeId))
          .sort();

      it('are resolved for every Place, in the order of their identifiers', () => {
        expect(resolved.map((one) => one.placeId)).toEqual(
          town.places.map((place) => idOf(place.key)),
        );
      });

      it('are known where the Place states hours the parser reads, and unknown everywhere else', () => {
        expect(keysWhere((one) => one.confidence === 'known')).toEqual(expected.hours.known);
      });

      it('raise the warning at the Places with unknown hours that are visited inside, and at no other', () => {
        expect(keysWhere((one) => one.warnsOfUnknownHours)).toEqual(
          expected.hours.warnsOfUnknownHours,
        );
      });

      it('bound nothing where neither the Place nor a Territory above it has known hours', () => {
        const known = new Set(expected.hours.known);
        const bound = (key: string): boolean => {
          const parent = expected.parents[key];
          return known.has(key) || (parent !== undefined && bound(parent));
        };

        expect(keysWhere((one) => one.intervals === null)).toEqual(
          town.places
            .map((place) => place.key)
            .filter((key) => !bound(key))
            .sort(),
        );
      });
    });

    describe('a public holiday of the calendar the town follows', () => {
      /** The first holiday of the calendar that falls on a Thursday, a Friday or a Saturday. */
      const holiday = (): HoursHorizon => {
        const day = town.holidayCalendars
          .flatMap((calendar) => calendar.days)
          .find(
            (one) =>
              one.kind === 'holiday' &&
              [4, 5, 6].includes(new Date(`${one.day}T00:00:00Z`).getUTCDay()),
          );
        if (day === undefined) throw new Error('The calendar has no holiday late in a week.');
        return { firstDay: day.day, days: 1 };
      };

      it('closes the market, which says it is off on public holidays', async () => {
        const market = await hoursOf('covered-market', holiday());

        expect(market.confidence).toBe('known');
        expect(market.intervals).toEqual([]);
      });

      it('shortens the day of the museum, which states its own hours for public holidays', async () => {
        const museum = (await hoursOf('history-museum', holiday())).intervals ?? [];

        expect(
          museum.map((interval) => `${clockOf(interval.opensAt)}-${clockOf(interval.closesAt)}`),
        ).toEqual(['10:00-15:00']);
      });
    });
  });
}
