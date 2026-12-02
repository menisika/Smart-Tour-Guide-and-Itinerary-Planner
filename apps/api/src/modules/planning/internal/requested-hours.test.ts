import { describe, expect, it } from 'vitest';

import { horizonOf, requestedHours, startOfDay, weeklyShiftSeconds } from './requested-hours.ts';

const DAY = 86_400;
const WEEK = 7 * DAY;
const at = (iso: string): number => Date.parse(iso) / 1000;

describe('the instant a day begins in the time zone of a city', () => {
  it('is midnight by the clocks of the zone, whatever the zone of the process', () => {
    expect(startOfDay('2030-01-07', 'UTC')).toBe(at('2030-01-07T00:00:00Z'));
    // Zones named by their offset alone: three hours ahead of UTC, five behind.
    expect(startOfDay('2030-01-07', 'Etc/GMT-3')).toBe(at('2030-01-06T21:00:00Z'));
    expect(startOfDay('2030-01-07', 'Etc/GMT+5')).toBe(at('2030-01-07T05:00:00Z'));
  });

  it('follows a zone whose clocks change during the year', () => {
    // `CET` moves its clocks forward on the last Sunday of March.
    expect(startOfDay('2030-03-31', 'CET')).toBe(at('2030-03-30T23:00:00Z'));
    expect(startOfDay('2030-04-01', 'CET')).toBe(at('2030-03-31T22:00:00Z'));
  });

  it('refuses what is no day of the calendar', () => {
    expect(() => startOfDay('soon', 'UTC')).toThrow(RangeError);
  });
});

describe('the horizon of a version', () => {
  it('runs from the start of its first day to the end of its last, by the calendar', () => {
    expect(
      horizonOf({ horizon: { firstDay: '2030-01-07', days: 14 }, timeZone: 'Etc/GMT-3' }),
    ).toEqual({ startAt: at('2030-01-06T21:00:00Z'), endAt: at('2030-01-20T21:00:00Z') });
    // Fourteen days of the calendar, one of them an hour short.
    expect(horizonOf({ horizon: { firstDay: '2030-03-25', days: 14 }, timeZone: 'CET' })).toEqual({
      startAt: at('2030-03-24T23:00:00Z'),
      endAt: at('2030-04-07T22:00:00Z'),
    });
  });
});

describe('the weekly pattern beyond the horizon (ADR-0029, point 6)', () => {
  const horizon = { startAt: 100 * DAY, endAt: 114 * DAY };
  const window = (startAt: number, hours = 3) => ({ startAt, endAt: startAt + hours * 3600 });

  it('moves nothing for an Outing inside the horizon', () => {
    expect(weeklyShiftSeconds(horizon, window(100 * DAY))).toBe(0);
    expect(weeklyShiftSeconds(horizon, window(114 * DAY - 3 * 3600))).toBe(0);
  });

  it('moves the intervals forward by the fewest whole weeks that bring the Outing in', () => {
    // It ends a second after the horizon: the week before is read.
    expect(weeklyShiftSeconds(horizon, window(114 * DAY - 3 * 3600 + 1))).toBe(WEEK);
    expect(weeklyShiftSeconds(horizon, window(120 * DAY))).toBe(WEEK);
    expect(weeklyShiftSeconds(horizon, window(121 * DAY))).toBe(2 * WEEK);
    expect(weeklyShiftSeconds(horizon, window(114 * DAY + 52 * WEEK))).toBe(53 * WEEK);
  });

  it('moves them back for an Outing before the horizon', () => {
    expect(weeklyShiftSeconds(horizon, window(100 * DAY - 1))).toBe(-WEEK);
    expect(weeklyShiftSeconds(horizon, window(92 * DAY))).toBe(-2 * WEEK);
  });

  it('reads the same hours of the same day of the week', () => {
    const shift = weeklyShiftSeconds(horizon, window(130 * DAY + 10 * 3600));
    const tuesdays = {
      intervals: [{ opensAt: 109 * DAY + 9 * 3600, closesAt: 109 * DAY + 17 * 3600 }],
    };

    expect(requestedHours(tuesdays, shift)).toEqual({
      confidence: 'known',
      intervals: [{ opensAt: 130 * DAY + 9 * 3600, closesAt: 130 * DAY + 17 * 3600 }],
    });
  });
});

describe('the hours of a Place as a problem states them', () => {
  const intervals = [
    { opensAt: 1000, closesAt: 2000 },
    { opensAt: 5000, closesAt: 9000 },
  ];

  it('are unknown where the version knows no interval', () => {
    expect(requestedHours({ intervals: null }, 0)).toEqual({ confidence: 'unknown' });
    expect(requestedHours({ intervals: null }, WEEK)).toEqual({ confidence: 'unknown' });
  });

  it('are every interval of the version, so that "start later" can be found among them', () => {
    expect(requestedHours({ intervals }, 0)).toEqual({ confidence: 'known', intervals });
  });

  it('are known and empty for a Place closed all the while', () => {
    expect(requestedHours({ intervals: [] }, 0)).toEqual({ confidence: 'known', intervals: [] });
  });

  it('never state an instant before the epoch when moved back', () => {
    expect(requestedHours({ intervals }, -3000)).toEqual({
      confidence: 'known',
      intervals: [{ opensAt: 2000, closesAt: 6000 }],
    });
    expect(requestedHours({ intervals }, -1500)).toEqual({
      confidence: 'known',
      intervals: [
        { opensAt: 0, closesAt: 500 },
        { opensAt: 3500, closesAt: 7500 },
      ],
    });
  });
});
