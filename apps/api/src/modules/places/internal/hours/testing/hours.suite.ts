import type { Boundary, City } from '@promenade/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import type { Database, UnitOfWork } from '../../../../../platform/database/index.ts';
import type {
  HolidayCalendarDay,
  HoursHorizon,
  ResolvedHours,
  ResolvedInterval,
} from '../../../places.api.ts';
import { type NewPlace, PlacesBase } from '../../base/places-base.ts';
import { HoursService, UnknownHolidayCalendarError } from '../hours.service.ts';
import { InvalidHorizonError } from '../place-hours.ts';
import { processZones, whileInProcessZone } from './process-zone.ts';
import { territoriesFromParents } from './territories-double.ts';

/**
 * The calendar of a city and the hours of its Places, against a real Postgres
 * with the migrations applied: `apps/api/integration/` runs this suite on a
 * database of its own (`pnpm test:integration`).
 *
 * The tree of Territories is a double here (`territories-double.ts`): the
 * parents are written by the suite, not computed. Everything is invented and
 * lies at a point of open sea; the zones belong to no city.
 */
export interface HoursContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
}

function rectangle(west: number, south: number, east: number, north: number): Boundary {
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

/** Two cities that differ in nothing but their rows: zone and calendar. */
const cities: readonly City[] = [
  {
    cityId: 'hours-city-east',
    regionId: 'hours-country',
    boundary: rectangle(2.1, 2.1, 2.2, 2.2),
    // Three hours ahead of UTC, all year.
    timeZone: 'Etc/GMT-3',
    holidayCalendarId: 'hours-calendar-east',
    graphMarginMeters: 0,
    languages: ['eo'],
  },
  {
    cityId: 'hours-city-west',
    regionId: 'hours-country',
    boundary: rectangle(2.5, 2.5, 2.6, 2.6),
    // Five hours behind UTC, all year.
    timeZone: 'Etc/GMT+5',
    holidayCalendarId: 'hours-calendar-west',
    graphMarginMeters: 0,
    languages: ['eo'],
  },
];

/** A holiday on a Thursday and a Saturday that is worked. */
const eastDays: readonly HolidayCalendarDay[] = [
  { day: '2027-03-04', kind: 'holiday' },
  { day: '2027-03-06', kind: 'working-day' },
];

/** Two weeks from a Monday. */
const fortnight: HoursHorizon = { firstDay: '2027-03-01', days: 14 };

function inCity(cityId: string, given: Partial<NewPlace>): NewPlace {
  return {
    regionId: 'hours-country',
    cityId,
    kindId: 'sight',
    status: 'open',
    typicalVisitSeconds: 600,
    parentTerritoryId: null,
    manual: false,
    triggerRadiusMeters: null,
    hidden: false,
    themeScores: [],
    location: { latitude: 2.15, longitude: 2.15 },
    boundary: null,
    names: [{ locale: 'eo', name: 'Loko', origin: 'source', local: true }],
    accessRules: null,
    parking: [],
    ...given,
  };
}

function hours(
  openingHours: string | null,
  known = openingHours !== null,
): NewPlace['accessRules'] {
  return {
    openingHours,
    hoursConfidence: known ? 'known' : 'unknown',
    price: null,
    ticketRequired: null,
  };
}

/** An instant, written in UTC as `YYYY-MM-DD hh:mm`. */
function interval(opens: string, closes: string): ResolvedInterval {
  const instant = (written: string) => Date.parse(`${written.replace(' ', 'T')}:00Z`) / 1000;
  return { opensAt: instant(opens), closesAt: instant(closes) };
}

/** The day of the week on a wall clock three hours ahead of UTC; `1` is Monday. */
function weekdayInTheEast(at: number): number {
  return new Date((at + 3 * 3600) * 1000).getUTCDay();
}

export function describeHours(context: () => HoursContext): void {
  describe('the calendar of a city and the hours of its Places', () => {
    let base: PlacesBase;
    let unitOfWork: UnitOfWork;
    let service: HoursService;
    const ids: Record<string, string> = {};

    const idOf = (name: string): string => {
      const id = ids[name];
      if (id === undefined) throw new Error(`The suite created no Place "${name}".`);
      return id;
    };
    const create = async (name: string, place: NewPlace) => {
      ids[name] = (await unitOfWork.run((tx) => base.createPlace(tx, place))).placeId;
    };
    const resolved = async (name: string, horizon = fortnight): Promise<ResolvedHours> => {
      const found = await service.resolveHours(idOf(name), horizon);
      if (found === null) throw new Error(`No hours came back for "${name}".`);
      return found;
    };

    beforeAll(async () => {
      const given = context();
      unitOfWork = given.unitOfWork;
      base = new PlacesBase(given.database);
      service = new HoursService(given.database, territoriesFromParents(base));

      await unitOfWork.run(async (tx) => {
        await base.addRegion(tx, { regionId: 'hours-country', parentRegionId: null });
        for (const city of cities) {
          await base.addHolidayCalendar(tx, city.holidayCalendarId);
          await base.addCity(tx, city);
        }
        await base.addHolidayCalendar(tx, 'hours-calendar-spare');
        await service.putHolidayCalendarDays(tx, 'hours-calendar-east', eastDays);
      });

      const east = 'hours-city-east';
      // Specification §3.2: a garden open 10:00-20:00, and in it a greenhouse
      // with hours of its own that is closed on Mondays.
      await create(
        'garden',
        inCity(east, {
          kindId: 'nature',
          boundary: rectangle(2.13, 2.13, 2.17, 2.17),
          accessRules: hours('Mo-Su 10:00-20:00'),
        }),
      );
      await create(
        'greenhouse',
        inCity(east, {
          kindId: 'venue',
          parentTerritoryId: idOf('garden'),
          accessRules: hours('Tu-Su 09:00-21:00; Mo off'),
        }),
      );
      await create(
        'office',
        inCity(east, { kindId: 'venue', accessRules: hours('Mo-Fr 09:00-18:00; Sa,Su,PH off') }),
      );
      // Seen from outside by its kind, and visited inside by its kind.
      await create('statue', inCity(east, { kindId: 'sight' }));
      await create('cafe', inCity(east, { kindId: 'venue' }));
      // The other way round, because it was said so.
      await create('tower', inCity(east, { kindId: 'sight', experience: 'inside' }));
      await create('stall', inCity(east, { kindId: 'venue', experience: 'outside' }));
      await create(
        'museum',
        inCity(east, { kindId: 'venue', accessRules: hours('open when the keeper is in') }),
      );
      await create(
        'gallery',
        inCity(east, { kindId: 'venue', accessRules: hours('Mo-Su 10:00-18:00', false) }),
      );
      await create(
        'pavilion',
        inCity(east, { kindId: 'venue', parentTerritoryId: idOf('garden') }),
      );
      // Past the tenth identifier: `10` comes after `9`, not after `1`.
      await create('bench', inCity(east, {}));
      await create('fountain', inCity(east, { accessRules: hours('24/7') }));

      await create(
        'office-west',
        inCity('hours-city-west', {
          kindId: 'venue',
          accessRules: hours('Mo-Fr 09:00-18:00; Sa,Su,PH off'),
        }),
      );
      await create(
        'hut',
        inCity(east, { cityId: null, kindId: 'venue', accessRules: hours('Mo-Su 10:00-18:00') }),
      );
    });

    describe('a holiday calendar', () => {
      it('gives its days back in ascending order, as they were written', async () => {
        await unitOfWork.run((tx) =>
          service.putHolidayCalendarDays(tx, 'hours-calendar-spare', [
            { day: '2028-01-01', kind: 'holiday' },
            { day: '2027-12-18', kind: 'working-day' },
            { day: '2027-12-31', kind: 'holiday' },
            { day: '2028-02-29', kind: 'holiday' },
          ]),
        );

        expect(await service.holidayCalendarDays('hours-calendar-spare')).toEqual([
          { day: '2027-12-18', kind: 'working-day' },
          { day: '2027-12-31', kind: 'holiday' },
          { day: '2028-01-01', kind: 'holiday' },
          { day: '2028-02-29', kind: 'holiday' },
        ]);
      });

      it.each(processZones)('reads the same days in a process in $name', async (zone) => {
        expect(
          await whileInProcessZone(zone, () => service.holidayCalendarDays('hours-calendar-east')),
        ).toEqual(eastDays);
      });

      it('is replaced whole, and emptied by no days', async () => {
        const put = (days: readonly HolidayCalendarDay[]) =>
          unitOfWork.run((tx) => service.putHolidayCalendarDays(tx, 'hours-calendar-spare', days));

        await put([{ day: '2029-05-01', kind: 'holiday' }]);
        expect(await service.holidayCalendarDays('hours-calendar-spare')).toEqual([
          { day: '2029-05-01', kind: 'holiday' },
        ]);

        await put([]);
        expect(await service.holidayCalendarDays('hours-calendar-spare')).toEqual([]);
      });

      it('keeps the days of one calendar apart from those of another', async () => {
        expect(await service.holidayCalendarDays('hours-calendar-east')).toEqual(eastDays);
        expect(await service.holidayCalendarDays('hours-calendar-west')).toEqual([]);
        expect(await service.holidayCalendarDays('hours-calendar-unheard-of')).toEqual([]);
      });

      it('cannot be given days when the base does not know it', async () => {
        await expect(
          unitOfWork.run((tx) =>
            service.putHolidayCalendarDays(tx, 'hours-calendar-unheard-of', eastDays),
          ),
        ).rejects.toBeInstanceOf(UnknownHolidayCalendarError);
      });

      it.each([
        ['a day no calendar has', [{ day: '2027-02-30', kind: 'holiday' }]],
        ['a day not written as a date', [{ day: '1 May 2027', kind: 'holiday' }]],
        ['a kind of day it does not know', [{ day: '2027-05-01', kind: 'half-day' }]],
        [
          'a day of two kinds',
          [
            { day: '2027-05-01', kind: 'holiday' },
            { day: '2027-05-01', kind: 'working-day' },
          ],
        ],
      ])('refuses %s, and keeps the days it had', async (_what, days) => {
        await expect(
          unitOfWork.run((tx) =>
            service.putHolidayCalendarDays(
              tx,
              'hours-calendar-east',
              days as readonly HolidayCalendarDay[],
            ),
          ),
        ).rejects.toBeInstanceOf(ZodError);

        expect(await service.holidayCalendarDays('hours-calendar-east')).toEqual(eastDays);
      });

      it('keeps the days it had when the unit of work that replaced them is rolled back', async () => {
        await expect(
          unitOfWork.run(async (tx) => {
            await service.putHolidayCalendarDays(tx, 'hours-calendar-east', []);
            throw new Error('rolled back on purpose');
          }),
        ).rejects.toThrow('rolled back on purpose');

        expect(await service.holidayCalendarDays('hours-calendar-east')).toEqual(eastDays);
      });
    });

    describe('the hours of a city', () => {
      it('come for every Place of the city and no other, in ascending order of identifier', async () => {
        const all = await service.resolveHoursOfCity('hours-city-east', fortnight);
        const expected = Object.entries(ids)
          .filter(([name]) => name !== 'office-west' && name !== 'hut')
          .map(([, id]) => id)
          .sort((a, b) => Number(a) - Number(b));

        expect(all.map((one) => one.placeId)).toEqual(expected);
        expect(expected.length).toBeGreaterThan(10);
      });

      it('are the hours each Place has when asked alone', async () => {
        const all = await service.resolveHoursOfCity('hours-city-east', fortnight);

        expect(all.length).toBeGreaterThan(0);
        for (const one of all) {
          expect(await service.resolveHours(one.placeId, fortnight)).toEqual(one);
        }
      });

      it('are none for a city the base does not hold', async () => {
        expect(await service.resolveHoursOfCity('hours-city-nowhere', fortnight)).toEqual([]);
      });

      it.each(processZones)('are identical in a process in $name', async (zone) => {
        const here = await service.resolveHoursOfCity('hours-city-east', fortnight);
        const there = await whileInProcessZone(zone, () =>
          service.resolveHoursOfCity('hours-city-east', fortnight),
        );

        expect(there).toEqual(here);
      });
    });

    describe('the greenhouse in the garden', () => {
      it('has no interval on a Monday, and every other interval inside one of the garden', async () => {
        const garden = (await resolved('garden')).intervals ?? [];
        const greenhouse = (await resolved('greenhouse')).intervals ?? [];

        expect(garden).toHaveLength(14);
        expect(greenhouse).toHaveLength(12);
        for (const one of greenhouse) {
          expect(weekdayInTheEast(one.opensAt)).not.toBe(1);
          expect(weekdayInTheEast(one.closesAt - 1)).not.toBe(1);
          expect(
            garden.some((outer) => outer.opensAt <= one.opensAt && one.closesAt <= outer.closesAt),
          ).toBe(true);
        }
        // Tuesday 2 March, 10:00-20:00 on the city's clock: the garden opens later and closes earlier.
        expect(greenhouse[0]).toEqual(interval('2027-03-02 07:00', '2027-03-02 17:00'));
      });

      it('binds a Place in it that states no hours, which stay unknown', async () => {
        const pavilion = await resolved('pavilion');

        expect(pavilion.confidence).toBe('unknown');
        expect(pavilion.intervals).toEqual((await resolved('garden')).intervals);
        expect(pavilion.warnsOfUnknownHours).toBe(true);
      });
    });

    describe('the zone and the calendar of the city', () => {
      const week: HoursHorizon = { firstDay: '2027-03-01', days: 7 };

      it('close a Place on a holiday of its city and open it on a moved working day', async () => {
        expect((await resolved('office', week)).intervals).toEqual([
          interval('2027-03-01 06:00', '2027-03-01 15:00'),
          interval('2027-03-02 06:00', '2027-03-02 15:00'),
          interval('2027-03-03 06:00', '2027-03-03 15:00'),
          // Thursday 4 March is a holiday in this city.
          interval('2027-03-05 06:00', '2027-03-05 15:00'),
          // Saturday 6 March is worked in this city.
          interval('2027-03-06 06:00', '2027-03-06 15:00'),
        ]);
      });

      it('give the same rule other instants in a city with another zone and another calendar', async () => {
        expect((await resolved('office-west', week)).intervals).toEqual([
          interval('2027-03-01 14:00', '2027-03-01 23:00'),
          interval('2027-03-02 14:00', '2027-03-02 23:00'),
          interval('2027-03-03 14:00', '2027-03-03 23:00'),
          interval('2027-03-04 14:00', '2027-03-04 23:00'),
          interval('2027-03-05 14:00', '2027-03-05 23:00'),
        ]);
      });

      it('are read inside a unit of work as it has written them', async () => {
        const friday: HoursHorizon = { firstDay: '2027-03-05', days: 1 };

        await expect(
          unitOfWork.run(async (tx) => {
            await service.putHolidayCalendarDays(tx, 'hours-calendar-east', [
              { day: '2027-03-05', kind: 'holiday' },
            ]);
            expect((await resolved('office', friday)).intervals).toEqual([]);
            throw new Error('rolled back on purpose');
          }),
        ).rejects.toThrow('rolled back on purpose');

        expect((await resolved('office', friday)).intervals).toHaveLength(1);
      });
    });

    describe('unknown hours', () => {
      it('raise the warning at a Place visited inside, by its kind or because it was said so', async () => {
        expect((await resolved('cafe')).warnsOfUnknownHours).toBe(true);
        expect((await resolved('tower')).warnsOfUnknownHours).toBe(true);
      });

      it('raise none at a Place seen from outside, by its kind or because it was said so', async () => {
        for (const name of ['statue', 'stall', 'bench']) {
          expect(await resolved(name)).toEqual({
            placeId: idOf(name),
            confidence: 'unknown',
            intervals: null,
            warnsOfUnknownHours: false,
          });
        }
      });

      it('are what hours nobody can read become, and hours the base does not vouch for stay', async () => {
        for (const name of ['museum', 'gallery']) {
          expect(await resolved(name)).toEqual({
            placeId: idOf(name),
            confidence: 'unknown',
            intervals: null,
            warnsOfUnknownHours: true,
          });
        }
      });

      it('are not known hours: a Place that never closes has one interval and no warning', async () => {
        expect(await resolved('fountain')).toEqual({
          placeId: idOf('fountain'),
          confidence: 'known',
          intervals: [interval('2027-02-28 21:00', '2027-03-14 21:00')],
          warnsOfUnknownHours: false,
        });
      });

      it('are all a Place outside every city has', async () => {
        expect(await resolved('hut')).toEqual({
          placeId: idOf('hut'),
          confidence: 'unknown',
          intervals: null,
          warnsOfUnknownHours: true,
        });
      });
    });

    describe('what is asked for', () => {
      it('is no hours at all for a Place the base does not hold', async () => {
        expect(await service.resolveHours('999999999999', fortnight)).toBeNull();
        expect(await service.resolveHours('place-1', fortnight)).toBeNull();
      });

      it('may be any days: beyond two weeks the rule is still read, on its weekly pattern', async () => {
        // 6 January 2031 is a Monday.
        expect(
          (await resolved('greenhouse', { firstDay: '2031-01-06', days: 2 })).intervals,
        ).toEqual([interval('2031-01-07 07:00', '2031-01-07 17:00')]);
      });

      it.each([
        { firstDay: '2027-02-30', days: 14 },
        { firstDay: '2027-03-01', days: 0 },
        { firstDay: '2027-03-01', days: 400 },
      ])('is refused from $firstDay for $days days', async (horizon) => {
        await expect(service.resolveHoursOfCity('hours-city-east', horizon)).rejects.toBeInstanceOf(
          InvalidHorizonError,
        );
        await expect(service.resolveHours(idOf('garden'), horizon)).rejects.toBeInstanceOf(
          InvalidHorizonError,
        );
      });
    });
  });
}
