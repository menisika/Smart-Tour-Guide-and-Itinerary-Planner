import { describe, expect, it } from 'vitest';

import type {
  AccessLevel,
  HolidayCalendarDay,
  ResolvedHours,
  ResolvedInterval,
} from '../../places.api.ts';
import { InvalidHorizonError, placeResolver, type PlaceToResolve } from './place-hours.ts';
import { inProcessZone, processZones } from './testing/process-zone.ts';

/** An instant, written in UTC as `YYYY-MM-DD hh:mm`. */
function instant(written: string): number {
  return Date.parse(`${written.replace(' ', 'T')}:00Z`) / 1000;
}

function interval(opens: string, closes: string): ResolvedInterval {
  return { opensAt: instant(opens), closesAt: instant(closes) };
}

function level(placeId: string, openingHours: string | null, known = true): AccessLevel {
  return {
    placeId,
    rules: {
      openingHours,
      hoursConfidence: known && openingHours !== null ? 'known' : 'unknown',
      price: null,
      ticketRequired: null,
    },
  };
}

function place(
  placeId: string,
  levels: readonly AccessLevel[],
  experience: PlaceToResolve['experience'] = 'inside',
): PlaceToResolve {
  return { placeId, experience, levels };
}

/** Three hours ahead of UTC, all year. */
const city = { timeZone: 'Etc/GMT-3', calendarDays: [] as readonly HolidayCalendarDay[] };
/** Two weeks from a Monday. */
const fortnight = { firstDay: '2027-03-01', days: 14 };

/** The day of the week on the city's wall clock, `1` for Monday, when it is three hours ahead of UTC. */
function weekdayInCity(at: number): number {
  return new Date((at + 3 * 3600) * 1000).getUTCDay();
}

describe('the hours of a Place over a horizon', () => {
  describe('a greenhouse inside a garden', () => {
    // Specification §3.2: the garden is open 10:00-20:00; the greenhouse in it
    // has hours of its own and is closed on Mondays.
    const garden = level('garden', 'Mo-Su 10:00-20:00');
    const greenhouse = level('greenhouse', 'Tu-Su 09:00-18:00,19:00-21:00; Mo off');
    const resolve = placeResolver(city, fortnight);

    const ofTheGarden = resolve(place('garden', [garden]));
    const ofTheGreenhouse = resolve(place('greenhouse', [greenhouse, garden]));

    it('has no interval on a Monday', () => {
      const intervals = ofTheGreenhouse.intervals ?? [];

      expect(intervals).toHaveLength(24);
      for (const one of intervals) {
        expect(weekdayInCity(one.opensAt)).not.toBe(1);
        expect(weekdayInCity(one.closesAt - 1)).not.toBe(1);
      }
      // The garden itself is open on both Mondays.
      expect(
        (ofTheGarden.intervals ?? []).filter((one) => weekdayInCity(one.opensAt) === 1),
      ).toHaveLength(2);
    });

    it('has every other interval inside one of the garden', () => {
      const ofGarden = ofTheGarden.intervals ?? [];

      expect(ofGarden).toHaveLength(14);
      for (const one of ofTheGreenhouse.intervals ?? []) {
        expect(
          ofGarden.some((outer) => outer.opensAt <= one.opensAt && one.closesAt <= outer.closesAt),
        ).toBe(true);
      }
    });

    it('is open only while both are: from the garden opening to the garden closing', () => {
      expect(ofTheGreenhouse.confidence).toBe('known');
      expect(ofTheGreenhouse.intervals?.slice(0, 3)).toEqual([
        // Tuesday 2 March on the city's clock, three hours ahead of UTC.
        interval('2027-03-02 07:00', '2027-03-02 15:00'),
        interval('2027-03-02 16:00', '2027-03-02 17:00'),
        interval('2027-03-03 07:00', '2027-03-03 15:00'),
      ]);
    });
  });

  describe('the tree above a Place', () => {
    const resolve = placeResolver(city, { firstDay: '2027-03-01', days: 2 });
    const park = level('park', 'Mo-Su 08:00-22:00');
    const quarter = level('quarter', 'Mo-Su 06:00-20:00');

    it('binds at every level: three levels are open only while all three are', () => {
      const pavilion = level('pavilion', 'Mo-Su 07:00-23:00');

      expect(resolve(place('pavilion', [pavilion, park, quarter])).intervals).toEqual([
        interval('2027-03-01 05:00', '2027-03-01 17:00'),
        interval('2027-03-02 05:00', '2027-03-02 17:00'),
      ]);
    });

    it('binds a Place with unknown hours by what is known above it', () => {
      const resolved = resolve(place('statue', [level('statue', null), park]));

      expect(resolved.confidence).toBe('unknown');
      expect(resolved.intervals).toEqual([
        interval('2027-03-01 05:00', '2027-03-01 19:00'),
        interval('2027-03-02 05:00', '2027-03-02 19:00'),
      ]);
    });

    it('does not bind through a level whose hours are unknown, or that states no rules', () => {
      const pavilion = level('pavilion', 'Mo-Su 07:00-23:00');
      const resolved = resolve(
        place('pavilion', [
          pavilion,
          level('lawn', null),
          { placeId: 'grove', rules: null },
          quarter,
        ]),
      );

      expect(resolved.confidence).toBe('known');
      expect(resolved.intervals).toEqual([
        interval('2027-03-01 04:00', '2027-03-01 17:00'),
        interval('2027-03-02 04:00', '2027-03-02 17:00'),
      ]);
    });

    it('can leave a Place never open, which is known and is not "unknown"', () => {
      const night = level('night-garden', 'Mo-Su 23:00-24:00');

      expect(resolve(place('night-garden', [night, park]))).toEqual({
        placeId: 'night-garden',
        confidence: 'known',
        intervals: [],
        warnsOfUnknownHours: false,
      });
    });
  });

  describe('unknown hours', () => {
    const resolve = placeResolver(city, fortnight);

    it('stay unknown when no level has known hours: nothing bounds a visit', () => {
      expect(resolve(place('statue', [level('statue', null)], 'outside'))).toEqual({
        placeId: 'statue',
        confidence: 'unknown',
        intervals: null,
        warnsOfUnknownHours: false,
      });
      expect(resolve(place('lost', [])).intervals).toBeNull();
    });

    it.each([
      'open when the keeper is in',
      'Mo-Fr 09:00-18:00; SH off',
      'sunrise-sunset',
      'Mo-Fr 10:00, 12:00',
    ])('are what hours the parser cannot read become, never a guess: "%s"', (written) => {
      const resolved = resolve(place('museum', [level('museum', written)]));

      expect(resolved.confidence).toBe('unknown');
      expect(resolved.intervals).toBeNull();
    });

    it('are what hours with nothing but "by appointment" are: the Place is not closed for good', () => {
      const resolved = resolve(place('archive', [level('archive', '"by appointment"')]));

      expect(resolved).toEqual({
        placeId: 'archive',
        confidence: 'unknown',
        intervals: null,
        warnsOfUnknownHours: true,
      });
    });

    it('are what written hours stay while the base does not vouch for them', () => {
      const resolved = resolve(place('museum', [level('museum', 'Mo-Su 10:00-18:00', false)]));

      expect(resolved.confidence).toBe('unknown');
      expect(resolved.intervals).toBeNull();
    });

    it('raise the warning only at a Place that is visited inside', () => {
      const unknown = [level('somewhere', null)];
      const known = [level('somewhere', 'Mo-Su 10:00-18:00')];

      expect(resolve(place('somewhere', unknown, 'inside')).warnsOfUnknownHours).toBe(true);
      expect(resolve(place('somewhere', unknown, 'outside')).warnsOfUnknownHours).toBe(false);
      expect(resolve(place('somewhere', known, 'inside')).warnsOfUnknownHours).toBe(false);
      expect(resolve(place('somewhere', known, 'outside')).warnsOfUnknownHours).toBe(false);
    });

    it('raise it inside a Territory with known hours too: the Place itself states none', () => {
      const resolved = resolve(
        place('pavilion', [level('pavilion', null), level('park', 'Mo-Su 08:00-22:00')], 'inside'),
      );

      expect(resolved.warnsOfUnknownHours).toBe(true);
      expect(resolved.intervals).toHaveLength(14);
    });

    it('are all a Place outside every city has: no zone and no calendar read its hours', () => {
      const nowhere = placeResolver(null, fortnight);

      expect(nowhere(place('hut', [level('hut', 'Mo-Su 10:00-18:00')]))).toEqual({
        placeId: 'hut',
        confidence: 'unknown',
        intervals: null,
        warnsOfUnknownHours: true,
      });
    });
  });

  describe('the calendar of the city', () => {
    const calendarDays: HolidayCalendarDay[] = [
      { day: '2027-03-04', kind: 'holiday' },
      { day: '2027-03-06', kind: 'working-day' },
    ];
    const office = [level('office', 'Mo-Fr 09:00-18:00; Sa,Su,PH off')];

    it('closes a Place on a holiday of the city and opens it on a moved working day', () => {
      const resolved = placeResolver(
        { ...city, calendarDays },
        { firstDay: '2027-03-03', days: 5 },
      )(place('office', office));

      expect(resolved.intervals).toEqual([
        interval('2027-03-03 06:00', '2027-03-03 15:00'),
        // Thursday 4 March is a holiday.
        interval('2027-03-05 06:00', '2027-03-05 15:00'),
        // Saturday 6 March is worked.
        interval('2027-03-06 06:00', '2027-03-06 15:00'),
      ]);
    });

    it('is the city’s own: another city keeps the same rule on its ordinary week', () => {
      const resolved = placeResolver(city, { firstDay: '2027-03-03', days: 5 })(
        place('office', office),
      );

      expect(resolved.intervals).toEqual([
        interval('2027-03-03 06:00', '2027-03-03 15:00'),
        interval('2027-03-04 06:00', '2027-03-04 15:00'),
        interval('2027-03-05 06:00', '2027-03-05 15:00'),
      ]);
    });
  });

  describe('the time zone of the city', () => {
    it('decides the instants: the same rule opens at other instants in another zone', () => {
      const places = place('cafe', [level('cafe', 'Mo-Su 10:00-12:00')]);
      const day = { firstDay: '2027-03-01', days: 1 };

      expect(placeResolver({ ...city, timeZone: 'Etc/GMT+5' }, day)(places).intervals).toEqual([
        interval('2027-03-01 15:00', '2027-03-01 17:00'),
      ]);
      expect(placeResolver({ ...city, timeZone: 'Etc/GMT-14' }, day)(places).intervals).toEqual([
        interval('2027-02-28 20:00', '2027-02-28 22:00'),
      ]);
    });

    it('makes a day shorter or longer where the city changes its clock', () => {
      // The zone named `EET` jumps from 03:00 to 04:00 on 28 March 2027.
      const spring = placeResolver(
        { ...city, timeZone: 'EET' },
        { firstDay: '2027-03-27', days: 3 },
      );

      expect(spring(place('kiosk', [level('kiosk', '24/7')])).intervals).toEqual([
        // Three days on the wall, 71 hours of them.
        interval('2027-03-26 22:00', '2027-03-29 21:00'),
      ]);
      expect(spring(place('bar', [level('bar', 'Mo-Su 02:00-05:00')])).intervals).toEqual([
        interval('2027-03-27 00:00', '2027-03-27 03:00'),
        // 03:00-04:00 does not exist that night: two hours are left of the three.
        interval('2027-03-28 00:00', '2027-03-28 02:00'),
        interval('2027-03-28 23:00', '2027-03-29 02:00'),
      ]);
    });
  });

  describe('whatever the zone of the process', () => {
    // A city that changes its clock on 28 March, resolved in processes two of
    // which change theirs on 14 March — both nights lie inside the horizon.
    const dstCity = {
      timeZone: 'EET',
      calendarDays: [
        { day: '2027-03-14', kind: 'holiday' },
        { day: '2027-03-20', kind: 'working-day' },
      ] as HolidayCalendarDay[],
    };
    const horizon = { firstDay: '2027-03-08', days: 28 };
    const park = level('park', 'Mo-Su 00:00-03:30,06:00-24:00');
    const places = [
      place('bar', [level('bar', 'Mo-Su 18:00-02:30; PH 20:00-03:15'), park]),
      place('office', [level('office', 'Mo-Fr 09:00-18:00; Sa,Su,PH off')]),
      place('kiosk', [level('kiosk', '24/7'), park]),
      place('bakery', [level('bakery', 'Mo-Su 02:30-05:00,12:00-14:00')]),
      place('statue', [level('statue', null), park], 'outside'),
    ];
    const resolveAll = (): ResolvedHours[] => places.map(placeResolver(dstCity, horizon));

    it('gives identical intervals', () => {
      const answers = processZones.map((zone) => inProcessZone(zone, resolveAll));

      expect(processZones.length).toBeGreaterThanOrEqual(2);
      for (const answer of answers) expect(answer).toEqual(answers[0]);
    });

    it.each(processZones)('gives the intervals of the city in a process in $name', (zone) => {
      const [bar, office, kiosk, bakery] = inProcessZone(zone, resolveAll);

      // The night of the process's own change, 14 March, a holiday of the city:
      // the city's clock is two hours ahead of UTC and does not change that night.
      expect(bakery?.intervals?.slice(12, 14)).toEqual([
        interval('2027-03-14 00:30', '2027-03-14 03:00'),
        interval('2027-03-14 10:00', '2027-03-14 12:00'),
      ]);
      expect(bar?.intervals?.slice(6, 9)).toEqual([
        // Saturday's opening stops at midnight: the holiday has hours of its own.
        interval('2027-03-13 16:00', '2027-03-13 22:00'),
        // The holiday: 20:00 to 03:15, inside the park, which closes at 03:30.
        interval('2027-03-14 18:00', '2027-03-15 01:15'),
        interval('2027-03-15 16:00', '2027-03-16 00:30'),
      ]);
      // Worked Saturday 20 March.
      expect(office?.intervals).toContainEqual(interval('2027-03-20 07:00', '2027-03-20 16:00'));
      // The night of the city's change, 28 March: the park is closed 03:30-06:00
      // on the wall, and 03:00-04:00 does not exist.
      expect(kiosk?.intervals?.slice(20, 22)).toEqual([
        interval('2027-03-27 04:00', '2027-03-28 01:00'),
        interval('2027-03-28 03:00', '2027-03-29 00:30'),
      ]);
    });
  });

  describe('the horizon', () => {
    it('may lie anywhere: a request beyond two weeks is resolved on the weekly pattern', () => {
      // 6 January 2031 is a Monday.
      const resolved = placeResolver(city, { firstDay: '2031-01-06', days: 3 })(
        place('museum', [level('museum', 'Tu-Su 10:00-18:00; Mo off')]),
      );

      expect(resolved.intervals).toEqual([
        interval('2031-01-07 07:00', '2031-01-07 15:00'),
        interval('2031-01-08 07:00', '2031-01-08 15:00'),
      ]);
    });

    it('ends its last interval where it ends', () => {
      const resolved = placeResolver(city, { firstDay: '2027-03-01', days: 1 })(
        place('bar', [level('bar', 'Mo-Su 20:00-02:00')]),
      );

      expect(resolved.intervals).toEqual([
        interval('2027-02-28 21:00', '2027-02-28 23:00'),
        interval('2027-03-01 17:00', '2027-03-01 21:00'),
      ]);
    });

    it.each([
      { firstDay: '2027-02-30', days: 14 },
      { firstDay: '1 March 2027', days: 14 },
      { firstDay: '2027-03-01', days: 0 },
      { firstDay: '2027-03-01', days: 1.5 },
      { firstDay: '2027-03-01', days: 367 },
    ])('is refused when it is from $firstDay for $days days', (horizon) => {
      expect(() => placeResolver(city, horizon)).toThrow(InvalidHorizonError);
    });
  });
});
