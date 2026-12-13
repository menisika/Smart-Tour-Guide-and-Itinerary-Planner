import { describe, expect, it } from 'vitest';

import { cityClock } from './city-clock.ts';
import { inProcessZone, processZones } from './testing/process-zone.ts';

/** A reading of a wall clock, `YYYY-MM-DD hh:mm:ss`, as the seconds this module counts it in. */
function wall(reading: string): number {
  return Date.parse(`${reading.replace(' ', 'T')}Z`) / 1000;
}

/** An instant, written in UTC. */
const instant = wall;

describe('the wall clock of a city', () => {
  it('is a fixed number of hours from UTC in a zone that never changes its clock', () => {
    const clock = cityClock('Etc/GMT-3', wall('2027-03-01 00:00:00'), wall('2027-03-15 00:00:00'));

    expect(clock.instantOf(wall('2027-03-01 00:00:00'))).toBe(instant('2027-02-28 21:00:00'));
    expect(clock.instantOf(wall('2027-03-14 23:59:59'))).toBe(instant('2027-03-14 20:59:59'));
  });

  describe('in a zone that sets its clock forward', () => {
    // The zone named `EET` jumps from 03:00 to 04:00 on 28 March 2027, at 01:00 UTC.
    const clock = cityClock('EET', wall('2027-03-22 00:00:00'), wall('2027-04-05 00:00:00'));

    it('counts the hours on both sides of the change', () => {
      expect(clock.instantOf(wall('2027-03-27 12:00:00'))).toBe(instant('2027-03-27 10:00:00'));
      expect(clock.instantOf(wall('2027-03-28 02:59:59'))).toBe(instant('2027-03-28 00:59:59'));
      expect(clock.instantOf(wall('2027-03-28 04:00:00'))).toBe(instant('2027-03-28 01:00:00'));
      expect(clock.instantOf(wall('2027-03-28 12:00:00'))).toBe(instant('2027-03-28 09:00:00'));
    });

    it('takes a time the clock never shows as the instant of the change', () => {
      expect(clock.instantOf(wall('2027-03-28 03:00:00'))).toBe(instant('2027-03-28 01:00:00'));
      expect(clock.instantOf(wall('2027-03-28 03:30:00'))).toBe(instant('2027-03-28 01:00:00'));
      expect(clock.instantOf(wall('2027-03-28 03:59:59'))).toBe(instant('2027-03-28 01:00:00'));
    });
  });

  describe('in a zone that sets its clock back', () => {
    // The same zone goes from 04:00 back to 03:00 on 31 October 2027, at 01:00 UTC.
    const clock = cityClock('EET', wall('2027-10-25 00:00:00'), wall('2027-11-08 00:00:00'));

    it('takes a time the clock shows twice as its first showing', () => {
      expect(clock.instantOf(wall('2027-10-31 02:59:59'))).toBe(instant('2027-10-30 23:59:59'));
      expect(clock.instantOf(wall('2027-10-31 03:00:00'))).toBe(instant('2027-10-31 00:00:00'));
      expect(clock.instantOf(wall('2027-10-31 03:59:59'))).toBe(instant('2027-10-31 00:59:59'));
    });

    it('counts the hours after the change from the new clock', () => {
      expect(clock.instantOf(wall('2027-10-31 04:00:00'))).toBe(instant('2027-10-31 02:00:00'));
      expect(clock.instantOf(wall('2027-11-01 00:00:00'))).toBe(instant('2027-10-31 22:00:00'));
    });
  });

  // Some 37 000 wall times through three zones: CPU time that grows with the
  // load — 0.4 s on a quiet machine, 1.7 s at a load average of 33 to 44 on
  // 14 cores (13 December 2026), past the default five seconds on a busier
  // one. The budget is about nine times the slowest measured run.
  it('never gives a later wall time an earlier instant', () => {
    const first = wall('2027-03-01 00:00:00');
    const last = wall('2027-11-15 00:00:00');

    for (const zone of ['EET', 'PST8PDT', 'Etc/GMT+5']) {
      const clock = cityClock(zone, first, last);
      let previous = Number.NEGATIVE_INFINITY;

      for (let at = first; at <= last; at += 1800) {
        const reached = clock.instantOf(at);
        expect(reached).toBeGreaterThanOrEqual(previous);
        previous = reached;
      }
    }
  }, 15_000);

  it('is the same clock whatever the zone of the process', () => {
    const first = wall('2027-03-08 00:00:00');
    const last = wall('2027-04-05 00:00:00');
    const readings: number[] = [];
    for (let at = first; at <= last; at += 900) readings.push(at);

    const answers = processZones.map((zone) =>
      inProcessZone(zone, () => {
        const clock = cityClock('EET', first, last);
        return readings.map((at) => clock.instantOf(at));
      }),
    );

    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]?.[0]).toBe(instant('2027-03-07 22:00:00'));
    expect(answers[0]?.at(-1)).toBe(instant('2027-04-04 21:00:00'));
  });

  it('refuses a zone the runtime does not know', () => {
    expect(() => cityClock('Nowhere/Never', 0, SECONDS)).toThrow(RangeError);
  });
});

const SECONDS = 86_400;
