import { describe, expect, it } from 'vitest';

import {
  daysBetween,
  instantOf,
  roundUpTo,
  sameTimeAfterDays,
  SECONDS_PER_DAY,
  SECONDS_PER_HOUR,
  wallClockAt,
  type WallClock,
} from './city-clock';
import { sequence } from './testing/generated';

/**
 * Time zones as data: fixed offsets, and one zone whose clock is set forward
 * and back — named as the time zone database names zones that are not a city.
 */
const EAST_THREE = 'Etc/GMT-3';
const WEST_FIVE = 'Etc/GMT+5';
const WITH_SUMMER_TIME = 'CET';

/** 2 December 2026, 12:00 in Greenwich. */
const NOON = Date.UTC(2026, 11, 2, 12, 0) / 1000;

describe('the clock of a city (ADR-0029, point 5)', () => {
  it('shows an instant by the time zone of the city, not of the device', () => {
    expect(wallClockAt(NOON, 'UTC')).toEqual({
      year: 2026,
      month: 12,
      day: 2,
      hour: 12,
      minute: 0,
    });
    expect(wallClockAt(NOON, EAST_THREE)).toMatchObject({ day: 2, hour: 15, minute: 0 });
    expect(wallClockAt(NOON, WEST_FIVE)).toMatchObject({ day: 2, hour: 7, minute: 0 });
    // Late in the evening the city is already in the next day.
    expect(wallClockAt(NOON + 10 * SECONDS_PER_HOUR, EAST_THREE)).toMatchObject({
      month: 12,
      day: 3,
      hour: 1,
    });
  });

  it('reads a time entered by the clock of the city as an instant in whole seconds', () => {
    const entered: WallClock = { year: 2026, month: 12, day: 2, hour: 15, minute: 0 };

    expect(instantOf(entered, EAST_THREE)).toBe(NOON);
    expect(instantOf(entered, 'UTC')).toBe(NOON + 3 * SECONDS_PER_HOUR);
    expect(Number.isInteger(instantOf(entered, WEST_FIVE))).toBe(true);
  });

  it('gives back the instant it showed, whatever the instant and the zone', () => {
    const next = sequence(20261202);
    for (const timeZone of ['UTC', EAST_THREE, WEST_FIVE, WITH_SUMMER_TIME]) {
      for (let index = 0; index < 2_000; index += 1) {
        // Whole minutes between 2020 and 2035.
        const instant = (26_300_000 + Math.floor(next() * 7_900_000)) * 60;
        const shown = wallClockAt(instant, timeZone);
        const read = instantOf(shown, timeZone);

        // An hour the clock shows twice is read as the first of the two.
        expect(wallClockAt(read, timeZone), `${instant} in ${timeZone}`).toEqual(shown);
        expect(
          read === instant || read === instant - SECONDS_PER_HOUR,
          `${instant} in ${timeZone}`,
        ).toBe(true);
      }
    }
  });

  it('reads an hour the clock skips as that long after it was set forward', () => {
    // In this zone the clock goes from 02:00 to 03:00 on the last Sunday of March.
    const skipped: WallClock = { year: 2026, month: 3, day: 29, hour: 2, minute: 30 };

    expect(wallClockAt(instantOf(skipped, WITH_SUMMER_TIME), WITH_SUMMER_TIME)).toMatchObject({
      day: 29,
      hour: 3,
      minute: 30,
    });
  });

  it('moves a start by days keeping the time of day, across a change of the clock too', () => {
    const start = instantOf({ year: 2026, month: 12, day: 31, hour: 18, minute: 45 }, EAST_THREE);

    expect(wallClockAt(sameTimeAfterDays(start, EAST_THREE, 1), EAST_THREE)).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      hour: 18,
      minute: 45,
    });
    expect(sameTimeAfterDays(start, EAST_THREE, -1)).toBe(start - SECONDS_PER_DAY);

    // The day the clock is set forward has 23 hours: the same time of day is 23 hours on.
    const before = instantOf(
      { year: 2026, month: 3, day: 28, hour: 10, minute: 0 },
      WITH_SUMMER_TIME,
    );
    expect(sameTimeAfterDays(before, WITH_SUMMER_TIME, 1) - before).toBe(23 * SECONDS_PER_HOUR);
  });

  it('rounds a start up to the next quarter of an hour', () => {
    expect(roundUpTo(NOON + 1, 900)).toBe(NOON + 900);
    expect(roundUpTo(NOON, 900)).toBe(NOON);
  });

  it('counts the days between two instants by the calendar of the city, whatever their hours', () => {
    // 15:00 in the city, and 01:00 of the next day there.
    expect(daysBetween(NOON, NOON + 10 * SECONDS_PER_HOUR, EAST_THREE)).toBe(1);
    // In Greenwich both are still the 2nd.
    expect(daysBetween(NOON, NOON + 10 * SECONDS_PER_HOUR, 'UTC')).toBe(0);
    expect(daysBetween(NOON, NOON + 3 * SECONDS_PER_DAY, WEST_FIVE)).toBe(3);
    expect(daysBetween(NOON, NOON - SECONDS_PER_DAY, WEST_FIVE)).toBe(-1);
  });
});
