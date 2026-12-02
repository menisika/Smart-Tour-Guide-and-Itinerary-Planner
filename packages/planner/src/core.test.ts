import type { PlanningProblem } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { coreOrder } from './core.ts';
import { finishAtOf, type Ground } from './schedule.ts';
import { groundFor, stopIds } from './testing/grounds.ts';
import { breakOf, placeOf, problemOf, START_AT } from './testing/problems.ts';

const STEPS = currentPlannerConfig.search.coreSteps;
const NEVER = Number.MAX_SAFE_INTEGER;
const HOUR = 3600;

const known = (opensAt: number, closesAt: number) =>
  ({ confidence: 'known', intervals: [{ opensAt, closesAt }] }) as const;

/** The pinned Places and the Break options of a ground, as the search is given them. */
function coreOf(ground: Ground) {
  const pins: number[] = [];
  const options: number[] = [];
  ground.stops.forEach((stop, stopIndex) => {
    if (stop.pinned) pins.push(stopIndex);
    if (stop.isBreak) options.push(stopIndex);
  });
  return { pins, options };
}

function search(problem: PlanningProblem, withBreak = false, deadline?: number, steps = STEPS) {
  const ground = groundFor(problem);
  const { pins, options } = coreOf(ground);
  const core = coreOrder(ground, pins, options, withBreak, steps, deadline);
  const ids = stopIds(ground);

  return {
    ground,
    core,
    order: core === null ? null : core.order.map((stopIndex) => ids[stopIndex]),
  };
}

/** Four pinned Places along a line, a minute between neighbours; the start at one end, the finish at the other. */
function line(overrides: Partial<PlanningProblem> = {}): PlanningProblem {
  // start, finish, then the Places as they are listed: 3, 1, 4, 2 along the line.
  const at = [0, 5, 3, 1, 4, 2];
  const places = ['pin-3', 'pin-1', 'pin-4', 'pin-2'];

  return problemOf(
    places.map((placeId) => placeOf(placeId)),
    {
      pinnedPlaceIds: places,
      timeBudgetSeconds: 2 * HOUR,
      bufferSeconds: 0,
      travel: {
        avoidsStairs: false,
        seconds: at.map((from) => at.map((to) => Math.abs(from - to) * 60)),
      },
      ...overrides,
    },
  );
}

describe('the exact search over the mandatory core (ADR-0006, point 6)', () => {
  it('finds the order of the pinned Places that reaches the finish first', () => {
    const { ground, core, order } = search(line());

    expect(order).toEqual(['pin-1', 'pin-2', 'pin-3', 'pin-4']);
    // Five minutes of walking and four visits of ten.
    expect(core?.finishAt).toBe(START_AT + 5 * 60 + 4 * 600);
    expect(core?.finishAt).toBe(finishAtOf(ground, core?.order ?? []));
  });

  it('beats every other order, tried one by one', () => {
    const { ground, core } = search(line());
    const { pins } = coreOf(ground);
    const orders = (rest: readonly number[]): number[][] =>
      rest.length === 0
        ? [[]]
        : rest.flatMap((first) =>
            orders(rest.filter((other) => other !== first)).map((tail) => [first, ...tail]),
          );
    const finishes = orders(pins).map((order) => finishAtOf(ground, order));

    expect(finishes).toHaveLength(24);
    expect(core?.finishAt).toBe(Math.min(...finishes));
  });

  it('is the walk from the start to the finish where nothing has to be on the Route', () => {
    const { core } = search(problemOf([placeOf('place-1')]));

    expect(core).toEqual({ order: [], finishAt: START_AT + 60 });
  });

  it('finds no order where the time does not hold them all, and says the least time when the deadline never comes', () => {
    const short = line({ timeBudgetSeconds: 2640 });

    expect(search(short).core).toBeNull();
    expect(search(short, false, NEVER).core?.finishAt).toBe(START_AT + 2700);
    expect(search(line({ timeBudgetSeconds: 2700 })).core?.finishAt).toBe(START_AT + 2700);
  });

  it('waits for a Place to open, and takes another order where that is sooner', () => {
    const candidates = [
      placeOf('pin-early'),
      // Open for one visit, half an hour after the start.
      placeOf('pin-late', { hours: known(START_AT + 1800, START_AT + 2400) }),
    ];
    const problem = problemOf(candidates, {
      pinnedPlaceIds: ['pin-early', 'pin-late'],
      timeBudgetSeconds: HOUR,
      bufferSeconds: 0,
    });
    const { core, order } = search(problem);

    expect(order).toEqual(['pin-early', 'pin-late']);
    expect(core?.finishAt).toBe(START_AT + 2400 + 60);
  });

  it('finds no order where a pinned Place is never open for the length of a visit, whatever the deadline', () => {
    const problem = problemOf(
      [placeOf('pin-1', { hours: known(START_AT - 2 * HOUR, START_AT - HOUR) })],
      { pinnedPlaceIds: ['pin-1'] },
    );

    expect(search(problem).core).toBeNull();
    expect(search(problem, false, NEVER).core).toBeNull();
  });

  it('seats one Break option among the pinned Places when a Break is due: the one that costs least', () => {
    const candidates = [placeOf('pin-1'), breakOf('break-far'), breakOf('break-near')];
    // start, finish, pin, far, near: the far option is ten minutes from everything.
    const seconds = [0, 1, 2, 3, 4].map((from) =>
      [0, 1, 2, 3, 4].map((to) => (from === to ? 0 : from === 3 || to === 3 ? 600 : 60)),
    );
    const problem = problemOf(candidates, {
      pinnedPlaceIds: ['pin-1'],
      break: { required: true },
      travel: { avoidsStairs: false, seconds },
    });
    const withBreak = search(problem, true);

    expect(withBreak.order).toHaveLength(2);
    expect(withBreak.order).toContain('break-near');
    expect(withBreak.core?.finishAt).toBe(START_AT + 3 * 60 + 2 * 600);
    // Not asked for, no option is seated.
    expect(search(problem, false).order).toEqual(['pin-1']);
  });

  it('finds no order where a Break is due and no option is open', () => {
    const problem = problemOf(
      [
        placeOf('pin-1'),
        breakOf('break-1', { hours: known(START_AT - 2 * HOUR, START_AT - HOUR) }),
      ],
      { pinnedPlaceIds: ['pin-1'], break: { required: true } },
    );
    // The preselection has left the closed option out already.
    const ground = groundFor(problem);

    expect(coreOf(ground).options).toEqual([]);
    expect(coreOrder(ground, coreOf(ground).pins, [], true, STEPS)).toBeNull();
    expect(coreOrder(ground, coreOf(ground).pins, [], false, STEPS)?.order).toHaveLength(1);
  });

  it('is cut off after the configured number of steps and answers from what it has seen', () => {
    // The same line with the Places named from its far end, so that the first
    // order tried — by identifier — walks it backwards.
    const at = [0, 5, 4, 3, 2, 1];
    const places = ['pin-1', 'pin-2', 'pin-3', 'pin-4'];
    const problem = problemOf(
      places.map((placeId) => placeOf(placeId)),
      {
        pinnedPlaceIds: places,
        timeBudgetSeconds: 2 * HOUR,
        bufferSeconds: 0,
        travel: {
          avoidsStairs: false,
          seconds: at.map((from) => at.map((to) => Math.abs(from - to) * 60)),
        },
      },
    );

    expect(search(problem, false, undefined, 1).core).toBeNull();
    // Five steps reach the end of the first order tried and no other.
    const first = search(problem, false, undefined, 5);
    expect(first.order).toEqual(places);
    expect(first.core?.finishAt).toBe(START_AT + 11 * 60 + 4 * 600);
    const whole = search(problem);
    expect(whole.order).toEqual([...places].reverse());
    expect(whole.core?.finishAt).toBe(START_AT + 5 * 60 + 4 * 600);
  });

  it('refuses a stop the ground does not have', () => {
    const ground = groundFor(line());

    expect(() => coreOrder(ground, [99], [], false, STEPS)).toThrow(RangeError);
  });
});
