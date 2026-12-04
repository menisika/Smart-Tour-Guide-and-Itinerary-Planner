import { planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  earliestVisitStart,
  finishAtOf,
  type GroundStop,
  latestVisitStart,
  NONE,
  timetableOf,
} from './schedule.ts';
import { groundFor, orderOf, stopIds } from './testing/grounds.ts';
import {
  breakOf,
  memberOf,
  placeOf,
  problemOf,
  START_AT,
  withCurrentConfig,
} from './testing/problems.ts';

const HOUR = 3600;

/** Three Places and a Break option, a minute apart, in an hour less five minutes of buffer. */
function street(overrides: Parameters<typeof problemOf>[1] = {}) {
  return problemOf(
    [placeOf('place-a'), placeOf('place-b'), placeOf('place-c'), breakOf('break-1')],
    { timeBudgetSeconds: HOUR, bufferSeconds: 300, ...overrides },
  );
}

const known = (opensAt: number, closesAt: number) =>
  ({ confidence: 'known', intervals: [{ opensAt, closesAt }] }) as const;

describe('the ground of a problem', () => {
  it('lists the preselected Places in their rank, then the Break options', () => {
    const ground = groundFor(
      problemOf(
        [
          breakOf('break-1'),
          placeOf('place-low', { themeScores: [{ themeId: 'theme-a', value: 100 }] }),
          placeOf('place-high', { themeScores: [{ themeId: 'theme-a', value: 900 }] }),
        ],
        { party: { members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })] } },
      ),
    );

    expect(stopIds(ground)).toEqual(['place-high', 'place-low', 'break-1']);
    expect(ground.placeCount).toBe(2);
    // A visit of the reference length: a quarter for the Place by itself, and the score.
    expect(ground.stops.map((stop) => stop.worth)).toEqual([1_150_000, 350_000, 0]);
    expect(ground.stops.map((stop) => stop.isBreak)).toEqual([false, false, true]);
    // A minute from the start, every one of them, as the matrix says.
    expect(ground.stops.map((stop) => stop.walkFromStart)).toEqual([60, 60, 60]);
  });

  it('stretches the legs and the visits of Places by the pace of the slowest member, not a Break', () => {
    const ground = groundFor(
      street({
        party: {
          members: [
            memberOf({ memberId: 'member-1', pacePercent: 80 }),
            memberOf({ memberId: 'member-2', pacePercent: 125 }),
          ],
        },
      }),
    );
    const timetable = timetableOf(ground, orderOf(ground, ['place-a', 'break-1']));

    expect(timetable?.stops.map((stop) => stop.travelSeconds)).toEqual([75, 75]);
    expect(timetable?.stops.map((stop) => stop.departAt - stop.visitStartAt)).toEqual([750, 600]);
    expect(timetable?.lastLegSeconds).toBe(75);
  });

  it('gives a run kind to every kind but the ones the request asks for, and none to a Break', () => {
    const ground = groundFor(
      problemOf(
        [
          placeOf('place-a', { kind: 'kind-a' }),
          placeOf('place-b', { kind: 'kind-b' }),
          placeOf('place-c', { kind: 'kind-a' }),
          placeOf('place-d', { kind: 'kind-asked' }),
          breakOf('break-1'),
        ],
        { requestedKindIds: ['kind-asked'] },
      ),
    );
    const [a, b, c, d, pause] = ground.stops.map((stop) => stop.runKind);

    expect(a).toBe(c);
    expect(a).not.toBe(b);
    expect(a).not.toBe(NONE);
    expect(b).not.toBe(NONE);
    expect(d).toBe(NONE);
    expect(pause).toBe(NONE);
  });

  it('states a missing path as none, never as a time', () => {
    const problem = street();
    const seconds = problem.travel.seconds.map((row, from) =>
      row.map((time, to) => (from === 2 && to === 3 ? null : time)),
    );
    const ground = groundFor({ ...problem, travel: { ...problem.travel, seconds } });

    expect(timetableOf(ground, orderOf(ground, ['place-a', 'place-b']))).toBeNull();
    expect(timetableOf(ground, orderOf(ground, ['place-b', 'place-a']))).not.toBeNull();
  });
});

describe('the schedule of an order', () => {
  it('walks, visits and walks on: every time follows from the one before', () => {
    const ground = groundFor(street());

    expect(timetableOf(ground, orderOf(ground, ['place-b', 'place-a']))).toEqual({
      stops: [
        {
          stopIndex: 1,
          travelSeconds: 60,
          arriveAt: START_AT + 60,
          visitStartAt: START_AT + 60,
          departAt: START_AT + 660,
        },
        {
          stopIndex: 0,
          travelSeconds: 60,
          arriveAt: START_AT + 720,
          visitStartAt: START_AT + 720,
          departAt: START_AT + 1320,
        },
      ],
      lastLegSeconds: 60,
      finishAt: START_AT + 1380,
    });
  });

  it('is the walk from the start to the finish when the order is empty', () => {
    const ground = groundFor(street());

    expect(timetableOf(ground, [])).toEqual({
      stops: [],
      lastLegSeconds: 60,
      finishAt: START_AT + 60,
    });
  });

  it('waits for a Place to open, and the wait moves everything after it', () => {
    const ground = groundFor(
      problemOf(
        [
          placeOf('place-a', { hours: known(START_AT + 900, START_AT + 2 * HOUR) }),
          placeOf('place-b'),
        ],
        { timeBudgetSeconds: HOUR, bufferSeconds: 300 },
      ),
    );
    const timetable = timetableOf(ground, orderOf(ground, ['place-a', 'place-b']));

    expect(timetable?.stops[0]).toMatchObject({
      arriveAt: START_AT + 60,
      visitStartAt: START_AT + 900,
      departAt: START_AT + 1500,
    });
    expect(timetable?.stops[1]?.arriveAt).toBe(START_AT + 1560);
  });

  it('rejects an order with a visit that ends after the Place closes', () => {
    const closingAt = (closesAt: number) =>
      groundFor(
        problemOf([placeOf('place-a', { hours: known(START_AT, closesAt) })], {
          timeBudgetSeconds: HOUR,
          bufferSeconds: 300,
        }),
      );

    // Arrival after a minute, a visit of ten: it ends at 660.
    expect(timetableOf(closingAt(START_AT + 660), [0])).not.toBeNull();
    expect(timetableOf(closingAt(START_AT + 659), [0])).toBeNull();
  });

  it('takes the first interval that holds the whole visit, not the first that is open', () => {
    const ground = groundFor(
      problemOf(
        [
          placeOf('place-a', {
            hours: {
              confidence: 'known',
              intervals: [
                // Listed out of order, and the first one to open is too short.
                { opensAt: START_AT + 1800, closesAt: START_AT + 2 * HOUR },
                { opensAt: START_AT, closesAt: START_AT + 300 },
              ],
            },
          }),
        ],
        { timeBudgetSeconds: HOUR, bufferSeconds: 300 },
      ),
    );

    expect(timetableOf(ground, [0])?.stops[0]?.visitStartAt).toBe(START_AT + 1800);
  });

  it('rejects an order with a Break that is taken outside the hours of its option', () => {
    const ground = groundFor(
      problemOf(
        [placeOf('place-a'), breakOf('break-1', { hours: known(START_AT, START_AT + 700) })],
        { timeBudgetSeconds: HOUR, bufferSeconds: 300 },
      ),
    );

    expect(timetableOf(ground, orderOf(ground, ['break-1', 'place-a']))).not.toBeNull();
    expect(timetableOf(ground, orderOf(ground, ['place-a', 'break-1']))).toBeNull();
  });

  it('ends by the budget less the buffer, to the second', () => {
    // Three Places a minute apart: 4 legs and 3 visits take 2040 seconds.
    const fitting = groundFor(street({ timeBudgetSeconds: 2340, bufferSeconds: 300 }));
    const late = groundFor(street({ timeBudgetSeconds: 2339, bufferSeconds: 300 }));
    const order = orderOf(fitting, ['place-a', 'place-b', 'place-c']);

    expect(timetableOf(fitting, order)?.finishAt).toBe(START_AT + 2040);
    expect(timetableOf(late, order)).toBeNull();
    expect(finishAtOf(late, order)).toBe(NONE);
  });

  it('counts the finish the same way with the table and without it', () => {
    fc.assert(
      fc.property(
        planningProblemArbitrary().map(withCurrentConfig),
        fc.array(fc.nat(), { maxLength: 6 }),
        (problem, picks) => {
          const ground = groundFor(problem);
          fc.pre(ground.stops.length > 0);
          const order = [...new Set(picks.map((pick) => pick % ground.stops.length))];

          expect(finishAtOf(ground, order)).toBe(timetableOf(ground, order)?.finishAt ?? NONE);
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('the moment a visit can start', () => {
  const stops: fc.Arbitrary<GroundStop> = fc
    .record({
      visitSeconds: fc.integer({ min: 0, max: 2000 }),
      alwaysOpen: fc.boolean(),
      intervals: fc.array(
        fc.record({
          opensAt: fc.integer({ min: 0, max: 5000 }),
          length: fc.integer({ min: 1, max: 3000 }),
        }),
        { maxLength: 3 },
      ),
    })
    .map(({ visitSeconds, alwaysOpen, intervals }) => ({
      source: { option: breakOf('break-1'), candidateIndex: 0 },
      isBreak: true,
      pinned: false,
      worth: 0,
      runKind: NONE,
      walkFromStart: NONE,
      visitSeconds,
      alwaysOpen,
      opensAt: alwaysOpen ? [] : intervals.map((interval) => interval.opensAt),
      closesAt: alwaysOpen ? [] : intervals.map((interval) => interval.opensAt + interval.length),
    }));
  const instants = fc.integer({ min: 0, max: 10_000 });

  /** True when a visit that starts at `at` lies inside one interval of the stop. */
  const holds = (stop: GroundStop, at: number): boolean =>
    stop.alwaysOpen ||
    stop.opensAt.some(
      (opensAt, index) => opensAt <= at && at + stop.visitSeconds <= (stop.closesAt[index] ?? 0),
    );

  it('is the earliest one at or after the arrival that holds the whole visit', () => {
    fc.assert(
      fc.property(stops, instants, (stop, arriveAt) => {
        const start = earliestVisitStart(stop, arriveAt);
        const possible = [arriveAt, ...stop.opensAt.filter((opensAt) => opensAt > arriveAt)]
          .filter((at) => holds(stop, at))
          .sort((a, b) => a - b);

        expect(start).toBe(possible[0] ?? NONE);
      }),
      { numRuns: 1000 },
    );
  });

  it('is never earlier for a later arrival', () => {
    fc.assert(
      fc.property(stops, instants, instants, (stop, one, other) => {
        const earlier = earliestVisitStart(stop, Math.min(one, other));
        const later = earliestVisitStart(stop, Math.max(one, other));

        if (later !== NONE) expect(earlier).not.toBe(NONE);
        if (later !== NONE) expect(earlier).toBeLessThanOrEqual(later);
      }),
      { numRuns: 1000 },
    );
  });

  it('has a latest one for a departure: arriving by it is in time, a second later is not', () => {
    fc.assert(
      fc.property(stops, instants, (stop, departBy) => {
        const latest = latestVisitStart(stop, departBy);
        const inTime = (arriveAt: number): boolean => {
          const start = earliestVisitStart(stop, arriveAt);
          return start !== NONE && start + stop.visitSeconds <= departBy;
        };

        if (latest === NONE) {
          expect(inTime(0)).toBe(false);
          return;
        }
        expect(inTime(latest)).toBe(true);
        expect(inTime(latest + 1)).toBe(false);
        if (latest > 0) expect(inTime(latest - 1)).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});
