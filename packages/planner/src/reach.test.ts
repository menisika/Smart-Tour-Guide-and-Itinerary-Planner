import type { PlanningCandidate, PlanningProblem } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { fitRule } from './reach.ts';
import { breakOf, memberOf, placeOf, problemOf, START_AT } from './testing/problems.ts';

const everyStop = () => true;

/** Whether the first candidate fits, in a problem with an hour and no buffer. */
function fitOfFirst(
  candidates: readonly PlanningCandidate[],
  seconds: (number | null)[][],
  overrides: Partial<Omit<PlanningProblem, 'candidates' | 'travel'>> = {},
) {
  const problem = problemOf(candidates, {
    timeBudgetSeconds: 3600,
    bufferSeconds: 0,
    ...overrides,
    travel: { avoidsStairs: false, seconds },
  });
  return fitRule(problem, everyStop)(0);
}

describe('whether a candidate can be on any Route of the problem', () => {
  // start, finish, the Place
  const near = [
    [0, 600, 900],
    [600, 0, 900],
    [900, 900, 0],
  ];

  it('fits when the walk there, the visit and the walk to the finish take the budget exactly', () => {
    expect(fitOfFirst([placeOf('place-1', { visitSeconds: 1800 })], near)).toBeNull();
  });

  it('does not fit when they take a second more', () => {
    expect(fitOfFirst([placeOf('place-1', { visitSeconds: 1801 })], near)).toBe('over-budget');
  });

  it('keeps the buffer free', () => {
    const place = placeOf('place-1', { visitSeconds: 1800 });

    expect(fitOfFirst([place], near, { bufferSeconds: 1 })).toBe('over-budget');
    expect(fitOfFirst([place], near, { timeBudgetSeconds: 3601, bufferSeconds: 1 })).toBeNull();
  });

  it('walks and visits at the pace of the Party, rounding up', () => {
    const place = placeOf('place-1', { visitSeconds: 1000 });
    const slow = { members: [memberOf({ pacePercent: 125 })] };

    // 1125 + 1250 + 1125 seconds at the slower pace.
    expect(fitOfFirst([place], near, { party: slow, timeBudgetSeconds: 3500 })).toBeNull();
    expect(fitOfFirst([place], near, { party: slow, timeBudgetSeconds: 3499 })).toBe('over-budget');
  });

  it('does not stretch a Break with the pace', () => {
    const option = breakOf('break-1', { visitSeconds: 1000 });
    const slow = { members: [memberOf({ pacePercent: 125 })] };

    expect(fitOfFirst([option], near, { party: slow, timeBudgetSeconds: 3250 })).toBeNull();
    expect(fitOfFirst([option], near, { party: slow, timeBudgetSeconds: 3249 })).toBe(
      'over-budget',
    );
  });

  it('has no path when nothing leads there, or nothing leads on to the finish', () => {
    const place = placeOf('place-1');

    expect(
      fitOfFirst(
        [place],
        [
          [0, 600, null],
          [600, 0, 900],
          [900, 900, 0],
        ],
      ),
    ).toBe('no-path');
    expect(
      fitOfFirst(
        [place],
        [
          [0, 600, 900],
          [600, 0, 900],
          [900, null, 0],
        ],
      ),
    ).toBe('no-path');
  });

  describe('when the matrix leaves out the pair of the start and the Place', () => {
    // start, finish, the far Place, the Place between
    const sparse = [
      [0, 600, null, 300],
      [600, 0, 300, 300],
      [null, 300, 0, 300],
      [300, 300, 300, 0],
    ];
    const far = placeOf('place-far', { visitSeconds: 600 });
    const between = placeOf('place-between', { visitSeconds: 600 });

    it('reaches the Place through another stop, whose visit takes its time', () => {
      // 300 to the stop between, 600 there, 300 on, 600 at the Place, 300 to the finish.
      expect(fitOfFirst([far, between], sparse, { timeBudgetSeconds: 2100 })).toBeNull();
      expect(fitOfFirst([far, between], sparse, { timeBudgetSeconds: 2099 })).toBe('over-budget');
    });

    it('does not pass through a candidate that cannot be a stop', () => {
      const problem = problemOf([far, between], {
        travel: { avoidsStairs: false, seconds: sparse },
      });

      expect(fitRule(problem, (candidateIndex) => candidateIndex === 0)(0)).toBe('no-path');
    });
  });

  describe('with known opening hours', () => {
    const arrival = START_AT + 900;
    const fitWithHours = (intervals: { opensAt: number; closesAt: number }[]) =>
      fitOfFirst(
        [placeOf('place-1', { visitSeconds: 600, hours: { confidence: 'known', intervals } })],
        near,
      );

    it('fits when the visit lies inside one interval', () => {
      expect(fitWithHours([{ opensAt: arrival, closesAt: arrival + 600 }])).toBeNull();
    });

    it('is closed when no interval holds the whole visit', () => {
      expect(fitWithHours([])).toBe('closed');
      expect(fitWithHours([{ opensAt: arrival, closesAt: arrival + 599 }])).toBe('closed');
      expect(
        fitWithHours([
          { opensAt: arrival, closesAt: arrival + 300 },
          { opensAt: arrival + 300, closesAt: arrival + 600 },
        ]),
      ).toBe('closed');
    });

    it('is closed when it closed before the Party can be there', () => {
      expect(fitWithHours([{ opensAt: START_AT - 7200, closesAt: arrival + 599 }])).toBe('closed');
    });

    it('waits for the opening as long as the finish is still reached in time', () => {
      // The visit can end no later than 900 seconds before the hour is over.
      const lastStart = START_AT + 3600 - 900 - 600;

      expect(fitWithHours([{ opensAt: lastStart, closesAt: lastStart + 7200 }])).toBeNull();
      expect(fitWithHours([{ opensAt: lastStart + 1, closesAt: lastStart + 7200 }])).toBe('closed');
    });
  });
});
