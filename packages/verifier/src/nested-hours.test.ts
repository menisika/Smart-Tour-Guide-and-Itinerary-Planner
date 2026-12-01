/**
 * The nested-hours example of the specification (§3.2, and the acceptance of
 * §4.3): a garden open every day from 10:00 to 20:00 holds a greenhouse that
 * is closed on Mondays. On a Monday the greenhouse cannot be a stop; on
 * another day a stop there must fall inside both sets of hours.
 *
 * The verifier knows nothing of nesting: the hours of a nested Place reach it
 * already intersected with those of every Territory above (ADR-0029, points 2
 * and 3). This file does that intersection by hand, as the build of city data
 * does, and proves that the verifier keeps a Route to the result.
 */
import type { Hours, OpeningInterval, PlanningProblem } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { LEG, place, problemOf, routeThrough, VISIT, violation } from './testing/fixtures.ts';
import { verifyRoute } from './verify-route.ts';

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Day 0 of the Unix epoch was a Thursday, so a week starts on its day 4. */
const MONDAY = (4 + 7 * 2900) * DAY;
const TUESDAY = MONDAY + DAY;

/** One interval on each listed day of the week (0 is Monday), for two weeks. */
function weekly(days: readonly number[], fromHour: number, toHour: number): OpeningInterval[] {
  return [0, 1].flatMap((week) =>
    days.map((day) => {
      const midnight = MONDAY + (7 * week + day) * DAY;
      return { opensAt: midnight + fromHour * HOUR, closesAt: midnight + toHour * HOUR };
    }),
  );
}

/** The instants at which both lists are open. */
function intersect(
  outer: readonly OpeningInterval[],
  inner: readonly OpeningInterval[],
): OpeningInterval[] {
  return outer.flatMap((a) =>
    inner.flatMap((b) => {
      const opensAt = Math.max(a.opensAt, b.opensAt);
      const closesAt = Math.min(a.closesAt, b.closesAt);
      return opensAt < closesAt ? [{ opensAt, closesAt }] : [];
    }),
  );
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const gardenHours = weekly(EVERY_DAY, 10, 20);
/** By its own rule the greenhouse opens before the garden does. */
const greenhouseOwnHours = weekly([1, 2, 3, 4, 5, 6], 9, 19);

const known = (intervals: OpeningInterval[]): Hours => ({ confidence: 'known', intervals });

/** A problem with the garden and its greenhouse, whose Party leaves at `startAt`. */
function gardenAt(startAt: number): PlanningProblem {
  return problemOf(
    [
      place('garden', { hours: known(gardenHours) }),
      place('greenhouse', {
        experience: 'inside',
        hours: known(intersect(gardenHours, greenhouseOwnHours)),
      }),
    ],
    { startAt, timeBudgetSeconds: 4 * HOUR },
  );
}

/** The Route that leaves so as to enter the greenhouse at `visitStartAt`. */
function greenhouseStopAt(visitStartAt: number) {
  const startAt = visitStartAt - LEG;
  return {
    problem: gardenAt(startAt),
    route: routeThrough([{ placeId: 'greenhouse' }], { startAt }),
  };
}

const refused = (seconds: number | null) => [
  violation('outside-opening-hours', { stopIndex: 0, candidateId: 'greenhouse', seconds }),
];

describe('a greenhouse inside a garden, closed on Mondays', () => {
  it('is refused as a Monday stop, while the garden around it is accepted', () => {
    const noon = MONDAY + 12 * HOUR;
    const { problem, route } = greenhouseStopAt(noon);

    // The nearest opening is Tuesday at 10:00, twenty-two hours later.
    expect(verifyRoute(problem, route)).toEqual(refused(22 * HOUR));
    expect(
      verifyRoute(problem, routeThrough([{ placeId: 'garden' }], { startAt: noon - LEG })),
    ).toEqual([]);
  });

  it('is accepted on a Tuesday inside both sets of hours', () => {
    const { problem, route } = greenhouseStopAt(TUESDAY + 12 * HOUR);

    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('is accepted on a Tuesday after the garden, on one Route', () => {
    const startAt = TUESDAY + 12 * HOUR;

    expect(
      verifyRoute(
        gardenAt(startAt),
        routeThrough([{ placeId: 'garden' }, { placeId: 'greenhouse' }], { startAt }),
      ),
    ).toEqual([]);
  });

  it('is refused on a Tuesday while it is open by its own hours and the garden is not', () => {
    // 09:30 to 09:40: the greenhouse alone would be open from 09:00.
    const { problem, route } = greenhouseStopAt(TUESDAY + 9 * HOUR + 1800);

    expect(verifyRoute(problem, route)).toEqual(refused(1800));
  });

  it('is refused on a Tuesday while the garden is open and it has closed', () => {
    // 19:00 to 19:10: the garden stays open until 20:00.
    const { problem, route } = greenhouseStopAt(TUESDAY + 19 * HOUR);

    expect(verifyRoute(problem, route)).toEqual(refused(VISIT));
    expect(
      verifyRoute(
        problem,
        routeThrough([{ placeId: 'garden' }], { startAt: TUESDAY + 19 * HOUR - LEG }),
      ),
    ).toEqual([]);
  });

  it('is accepted for the last ten minutes of its Tuesday and refused a second later', () => {
    const lastEntry = TUESDAY + 19 * HOUR - VISIT;

    const onTime = greenhouseStopAt(lastEntry);
    expect(verifyRoute(onTime.problem, onTime.route)).toEqual([]);

    const late = greenhouseStopAt(lastEntry + 1);
    expect(verifyRoute(late.problem, late.route)).toEqual(refused(1));
  });
});
