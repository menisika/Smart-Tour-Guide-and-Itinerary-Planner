import { describe, expect, it } from 'vitest';

import { samplePlanningProblems } from './testing/index.ts';
import { flattenTravelTimes, NO_TRAVEL_TIME, unflattenTravelTimes } from './travel-transfer.ts';

describe('the travel times of a problem as one block (S1.1-12)', () => {
  it('give back the same times and the same "no path" for every generated problem', () => {
    for (const problem of samplePlanningProblems(1212, 30)) {
      const flat = flattenTravelTimes(problem.travel.seconds);

      expect(flat.size).toBe(problem.travel.seconds.length);
      expect(unflattenTravelTimes(flat)).toEqual(problem.travel.seconds);
    }
  });

  it('hold the time from one node to another at its row and column, and "no path" apart from zero', () => {
    const flat = flattenTravelTimes([
      [0, 60, null],
      [70, 0, 5],
      [null, 0, 0],
    ]);

    expect([...flat.seconds]).toEqual([0, 60, NO_TRAVEL_TIME, 70, 0, 5, NO_TRAVEL_TIME, 0, 0]);
  });

  it.each([
    [
      'a negative time',
      [
        [0, -1],
        [1, 0],
      ],
    ],
    [
      'a time that is not whole',
      [
        [0, 1.5],
        [1, 0],
      ],
    ],
    [
      'a time beyond 32 bits',
      [
        [0, 2 ** 31],
        [1, 0],
      ],
    ],
    ['a row of another length', [[0, 1], [1]]],
  ])('refuse %s', (_name, seconds) => {
    expect(() => flattenTravelTimes(seconds)).toThrow(RangeError);
  });

  it('refuse a block that is no square of its size', () => {
    expect(() => unflattenTravelTimes({ size: 3, seconds: new Int32Array(8) })).toThrow(RangeError);
  });
});
