import type { CityVersionManifest, CityVersionPlace } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { cityClock } from '../hours/city-clock.ts';
import { dayNumberOf, SECONDS_PER_DAY } from '../hours/civil-day.ts';
import { differencesForThePlanner } from './planner-reads.ts';

/**
 * The rule that says whether a refresh publishes (S1.3-07; ADR-0029,
 * points 2, 6, 7): a day of the new horizon is compared with what the version
 * in force answers for it — inside its horizon its intervals, beyond it its
 * weekly pattern. A zone whose name is no place: the town is data.
 */
const ZONE = 'CET';

/** Open from ten to eight by the wall clock of the zone, every day of the stretch but those skipped. */
function opening(firstDay: string, days: number, skipped: readonly string[] = []) {
  const first = dayNumberOf(firstDay) ?? 0;
  const clock = cityClock(ZONE, first * SECONDS_PER_DAY, (first + days) * SECONDS_PER_DAY);
  const intervals = [];
  for (let day = first; day < first + days; day += 1) {
    if (skipped.includes(new Date(day * SECONDS_PER_DAY * 1000).toISOString().slice(0, 10))) {
      continue;
    }
    intervals.push({
      opensAt: clock.instantOf(day * SECONDS_PER_DAY + 10 * 3600),
      closesAt: clock.instantOf(day * SECONDS_PER_DAY + 20 * 3600),
    });
  }
  return intervals;
}

function inForce(firstDay: string, places: readonly CityVersionPlace[]) {
  return {
    manifest: { timeZone: ZONE, horizon: { firstDay, days: 14 } } as CityVersionManifest,
    places,
  };
}

function place(
  placeId: string,
  intervals: CityVersionPlace['intervals'],
  status: CityVersionPlace['status'] = 'open',
): CityVersionPlace {
  return {
    placeId,
    kindId: 'sight',
    categoryId: null,
    role: 'stop',
    excludedByDefault: false,
    experience: 'inside',
    status,
    visitSeconds: 1800,
    manual: false,
    location: { latitude: 1.005, longitude: 2.005 },
    names: [{ locale: 'en', name: `Place ${placeId}`, origin: 'source' }],
    // Its own hours unknown: what bounds a visit is a Territory's, known or not.
    hoursConfidence: 'unknown',
    intervals,
    flags: {
      alcohol: false,
      inside: true,
      stairs: false,
      paidEntry: false,
      religious: false,
      cemeteryOrMemorial: false,
    },
    themeScores: [],
    popularity: 0,
    unknownPopularity: true,
    breakOnly: false,
    lastCheckedOn: null,
  };
}

describe('what differs for the planner between the version in force and the Places of now', () => {
  it('nothing, when only the horizon moved — by a day, or wholly beyond the old one', () => {
    const old = inForce('2031-01-06', [place('1', opening('2031-01-06', 14)), place('2', null)]);

    for (const firstDay of ['2031-01-07', '2031-01-20', '2031-02-10']) {
      expect(
        differencesForThePlanner(old, {
          horizon: { firstDay, days: 14 },
          places: [place('1', opening(firstDay, 14)), place('2', null)],
        }),
      ).toEqual([]);
    }
  });

  it('a public holiday that enters the horizon, where the weekly pattern says open', () => {
    const old = inForce('2031-04-07', [place('1', opening('2031-04-07', 14))]);

    expect(
      differencesForThePlanner(old, {
        horizon: { firstDay: '2031-04-08', days: 14 },
        places: [place('1', opening('2031-04-08', 14, ['2031-04-21']))],
      }),
    ).toEqual(['Place 1 keeps other hours on 2031-04-21']);
  });

  it('a change of the clocks the pattern of whole weeks does not follow', () => {
    // The clocks of the zone go forward on the last Sunday of March.
    const old = inForce('2031-03-10', [place('1', opening('2031-03-10', 14))]);

    expect(
      differencesForThePlanner(old, {
        horizon: { firstDay: '2031-03-24', days: 14 },
        places: [place('1', opening('2031-03-24', 14))],
      }),
    ).toEqual(['Place 1 keeps other hours on 2031-03-30']);
  });

  it('a status, a Place gone and a Place come', () => {
    const old = inForce('2031-01-06', [place('1', null), place('2', null)]);

    expect(
      differencesForThePlanner(old, {
        horizon: { firstDay: '2031-01-07', days: 14 },
        places: [place('1', null, 'temporarily-closed'), place('3', null)],
      }),
    ).toEqual([
      'Place 2 is no longer in the version',
      'Place 3 enters the version',
      'Place 1 changed',
    ]);
  });

  it('hours that became unknown, or known', () => {
    const old = inForce('2031-01-06', [place('1', opening('2031-01-06', 14)), place('2', null)]);

    expect(
      differencesForThePlanner(old, {
        horizon: { firstDay: '2031-01-07', days: 14 },
        places: [place('1', null), place('2', opening('2031-01-07', 14))],
      }),
    ).toEqual([
      'Place 1 keeps other hours on 2031-01-07',
      'Place 2 keeps other hours on 2031-01-07',
    ]);
  });
});
