import type { PlanningProblem } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { runExcess } from './monotony.ts';
import { seededGenerator } from './random.ts';
import { requestHash } from './request-hash.ts';
import { finishAtOf, type Ground, NONE } from './schedule.ts';
import { isBetter, type RouteCounts, searchRoute, type SearchRules } from './search.ts';
import { groundFor, stopIds } from './testing/grounds.ts';
import {
  largeProblem,
  memberOf,
  numbersFrom,
  placeOf,
  problemOf,
  START_AT,
  townProblem,
} from './testing/problems.ts';

const config = currentPlannerConfig;
const rules: SearchRules = {
  ...config.search,
  runLength: config.monotony.runLength,
  monotonyPenalty: config.monotony.penalty,
  mustBreak: false,
  firstStopMinWalkSeconds: config.stops.firstStopMinWalkSeconds,
  maxFreePlaces: Number.MAX_SAFE_INTEGER,
};
const penalty = rules.monotonyPenalty;

/**
 * True when the first Place of the order is one the rules keep from opening a
 * Route, counted here from the ground alone.
 */
function opensAtTheDoor(ground: Ground, order: readonly number[]): boolean {
  const first = order
    .flatMap((stopIndex) => ground.stops[stopIndex] ?? [])
    .find((stop) => !stop.isBreak);
  return (
    first !== undefined &&
    !first.pinned &&
    rules.firstStopMinWalkSeconds > 0 &&
    first.walkFromStart !== NONE &&
    first.walkFromStart <= rules.firstStopMinWalkSeconds
  );
}

/** What an order is compared by, counted here from the ground alone. */
function countsOf(ground: Ground, order: readonly number[]): RouteCounts {
  const stops = order.flatMap((stopIndex) => ground.stops[stopIndex] ?? []);
  return {
    excess: runExcess(ground, order, rules.runLength),
    worth: stops.reduce((sum, stop) => sum + stop.worth, 0),
    places: stops.filter((stop) => !stop.isBreak).length,
    finishAt: finishAtOf(ground, order),
  };
}

function search(problem: PlanningProblem, overrides: Partial<SearchRules> = {}) {
  const ground = groundFor(problem);
  const outcome = searchRoute(
    ground,
    { ...rules, mustBreak: problem.break.required, ...overrides },
    seededGenerator(requestHash(problem), problem.optionNumber),
  );
  return { ground, outcome };
}

describe('the order of Routes, where monotony has no price (planner-1)', () => {
  const route: RouteCounts = { excess: 1, worth: 500, places: 4, finishAt: 9000 };

  it('puts less monotony before everything else', () => {
    const varied = { excess: 0, worth: 1, places: 1, finishAt: 99_999 };

    expect(isBetter(varied, route)).toBe(true);
    expect(isBetter(route, varied)).toBe(false);
  });

  it('then puts a Route with a Place before the walk alone, even a Place the Party dislikes', () => {
    const disliked = { excess: 0, worth: -900, places: 1, finishAt: 9000 };
    const walk = { excess: 0, worth: 0, places: 0, finishAt: 600 };

    expect(isBetter(disliked, walk)).toBe(true);
    expect(isBetter(walk, disliked)).toBe(false);
  });

  it('then the greater worth, then more Places, then the earlier finish', () => {
    expect(isBetter({ ...route, worth: 501, places: 1, finishAt: 99_999 }, route)).toBe(true);
    expect(isBetter({ ...route, worth: 499, places: 9, finishAt: 1 }, route)).toBe(false);
    expect(isBetter({ ...route, places: 5, finishAt: 99_999 }, route)).toBe(true);
    expect(isBetter({ ...route, places: 3, finishAt: 1 }, route)).toBe(false);
    expect(isBetter({ ...route, finishAt: 8999 }, route)).toBe(true);
    expect(isBetter({ ...route, finishAt: 9001 }, route)).toBe(false);
  });

  it('calls neither of two equal Routes the better one', () => {
    expect(isBetter(route, { ...route })).toBe(false);
  });
});

describe('the order of Routes, where monotony has a price (ADR-0006, point 3)', () => {
  const price = 100;
  const route: RouteCounts = { excess: 1, worth: 500, places: 4, finishAt: 9000 };

  it('puts a Route with a Place before the walk alone, even a Place the Party dislikes', () => {
    const disliked = { excess: 0, worth: -900, places: 1, finishAt: 9000 };
    const walk = { excess: 0, worth: 0, places: 0, finishAt: 600 };

    expect(isBetter(disliked, walk, price)).toBe(true);
    expect(isBetter(walk, disliked, price)).toBe(false);
  });

  it('then weighs monotony against worth: more of the same costs the price, and a Place worth more still wins', () => {
    // 500 less one price is 400.
    expect(isBetter({ ...route, excess: 0, worth: 401 }, route, price)).toBe(true);
    expect(isBetter({ ...route, excess: 0, worth: 399 }, route, price)).toBe(false);
    expect(isBetter({ ...route, excess: 3, worth: 701 }, route, price)).toBe(true);
    expect(isBetter({ ...route, excess: 3, worth: 699 }, route, price)).toBe(false);
  });

  it('then less monotony, then more Places, then the earlier finish', () => {
    expect(isBetter({ ...route, excess: 0, worth: 400, places: 1 }, route, price)).toBe(true);
    expect(isBetter({ ...route, places: 5, finishAt: 99_999 }, route, price)).toBe(true);
    expect(isBetter({ ...route, places: 3, finishAt: 1 }, route, price)).toBe(false);
    expect(isBetter({ ...route, finishAt: 8999 }, route, price)).toBe(true);
    expect(isBetter(route, { ...route }, price)).toBe(false);
  });
});

/**
 * A problem small enough to try every order: five to seven Places of three
 * kinds on a few streets, some with hours, a member who likes the one theme —
 * or, once in four, dislikes it — and time for some of the Places only.
 */
function smallProblem(seed: number): PlanningProblem {
  const next = numbersFrom(seed);
  const count = 5 + next(3);
  const nodes = Array.from({ length: count + 2 }, () => ({ x: next(8), y: next(8) }));
  const hour = 3600;

  return problemOf(
    Array.from({ length: count }, (_, index) => {
      const opensAt = START_AT + next(hour);
      return placeOf(`place-${index}`, {
        kind: `kind-${next(3)}`,
        visitSeconds: 300 + next(1200),
        themeScores: [{ themeId: 'theme-a', value: next(1001) }],
        hours:
          next(3) === 0
            ? { confidence: 'known', intervals: [{ opensAt, closesAt: opensAt + hour }] }
            : { confidence: 'unknown' },
      });
    }),
    {
      party: {
        members: [
          memberOf({ themeWeights: [{ themeId: 'theme-a', value: next(4) === 0 ? -1000 : 1000 }] }),
        ],
      },
      timeBudgetSeconds: hour + next(hour),
      bufferSeconds: next(600),
      travel: {
        avoidsStairs: false,
        seconds: nodes.map((from, fromIndex) =>
          nodes.map((to, toIndex) =>
            fromIndex === toIndex ? 0 : (Math.abs(from.x - to.x) + Math.abs(from.y - to.y)) * 60,
          ),
        ),
      },
    },
  );
}

/** The best of all orders of all the stops of the ground, found by trying each. */
function bestOfAllOrders(ground: Ground): RouteCounts {
  let best = countsOf(ground, []);
  const order: number[] = [];
  const used = ground.stops.map(() => false);

  const extend = (): void => {
    for (let stopIndex = 0; stopIndex < ground.stops.length; stopIndex += 1) {
      if (used[stopIndex] === true) continue;
      order.push(stopIndex);
      used[stopIndex] = true;
      // An order that is no Route has no Route among its continuations
      // either: every stop only adds time, on these streets. One that opens
      // at the door has none at all.
      if (finishAtOf(ground, order) !== NONE && !opensAtTheDoor(ground, order)) {
        const counts = countsOf(ground, order);
        if (isBetter(counts, best, penalty)) best = counts;
        extend();
      }
      used[stopIndex] = false;
      order.pop();
    }
  };
  extend();
  return best;
}

describe('the iterated local search', () => {
  it('finds the best Route there is, on problems small enough to try every order', () => {
    const SEEDS = 200;
    let found = 0;
    let worth = 0;
    let bestWorth = 0;

    for (let seed = 0; seed < SEEDS; seed += 1) {
      const { ground, outcome } = search(smallProblem(seed));
      const best = bestOfAllOrders(ground);
      if (!outcome.found) throw new Error(`No Route for the small problem ${seed}.`);
      const counts = countsOf(ground, outcome.order);

      // Never better than the best: the search and this suite count alike.
      expect(counts.finishAt).not.toBe(NONE);
      expect(opensAtTheDoor(ground, outcome.order)).toBe(false);
      expect(isBetter(counts, best, penalty)).toBe(false);
      if (!isBetter(best, counts, penalty)) found += 1;
      worth += counts.worth;
      bestWorth += best.worth;
    }

    // A heuristic owes no optimum, so two misses are let through. With the
    // configuration as it stands it finds the best Route of all two hundred.
    expect(found).toBeGreaterThanOrEqual(SEEDS - 2);
    expect(worth * 1000).toBeGreaterThanOrEqual(bestWorth * 999);
  }, 60_000);

  it('never ends with a worse Route than the one it started from, whatever the budget', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const problem = townProblem(seed);
      const built = search(problem, { iterations: 0 });
      const searched = search(problem);
      expect(searched.outcome.found).toBe(built.outcome.found);
      if (!built.outcome.found || !searched.outcome.found) continue;

      // The Break is moved to the middle after the search, at the cost of
      // the finish alone: the Places are compared.
      const first = countsOf(built.ground, built.outcome.order);
      const last = countsOf(searched.ground, searched.outcome.order);
      expect(isBetter({ ...first, finishAt: 0 }, { ...last, finishAt: 0 }, penalty)).toBe(false);
    }
  }, 60_000);

  it('gains from its iterations on problems of the measured size', () => {
    let first = 0;
    let last = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const problem = largeProblem(seed, 709);
      const built = search(problem, { iterations: 0 });
      const searched = search(problem);
      if (!built.outcome.found || !searched.outcome.found) throw new Error('No Route.');

      first += countsOf(built.ground, built.outcome.order).worth;
      last += countsOf(searched.ground, searched.outcome.order).worth;
    }

    expect(last).toBeGreaterThan(first);
  }, 60_000);

  it('stops on its budget of iterations and gives the same Route for the same seed', () => {
    const problem = largeProblem(7, 300);
    const once = search(problem, { iterations: 25 });
    const again = search(problem, { iterations: 25 });

    expect(again.outcome).toEqual(once.outcome);
  });

  it('gives a Route for every option number, from another seed each', () => {
    const problem = largeProblem(8, 300);
    const orders = [0, 1, 2, 3, 4, 5].map((optionNumber) => {
      const { ground, outcome } = search({ ...problem, optionNumber });
      if (!outcome.found) throw new Error('No Route.');
      expect(finishAtOf(ground, outcome.order)).not.toBe(NONE);
      return outcome.order.join(' ');
    });

    // The options of a request are the work of the next step; here the
    // option number only has to reach the search.
    expect(new Set(orders).size).toBeGreaterThan(1);
  }, 60_000);

  it('bounds the moves of one improvement: with a single move it still builds a Route', () => {
    const problem = largeProblem(9, 100);
    const { ground, outcome } = search(problem, { maxMoves: 1, iterations: 3 });
    if (!outcome.found) throw new Error('No Route.');

    expect(finishAtOf(ground, outcome.order)).not.toBe(NONE);
    // The three pinned Places, and what a move at a time could add.
    expect(outcome.order.length).toBeLessThanOrEqual(3 + 1 + 3 * 2);
    for (const pinned of problem.pinnedPlaceIds) {
      expect(outcome.order.map((stopIndex) => stopIds(ground)[stopIndex])).toContain(pinned);
    }
  });
});
