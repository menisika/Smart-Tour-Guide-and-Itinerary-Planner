import type { PlanningProblem } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { describe, expect, it } from 'vitest';

import {
  describeDifference,
  orderDifference,
  reordered,
  REPETITIONS,
  repetitionDifference,
  reproducibilityCases,
  unsteadyPlanners,
} from './reproducibility.ts';

/**
 * The second gate of ADR-0027 (`NFR-2`, `RTE-8`, `NFR-38`): the real planner
 * answers the same request with the same bytes, ten times over and however
 * the candidates are listed. `pnpm test` runs it on every change.
 */
const cases = reproducibilityCases();
const RUN_TIMEOUT = 300_000;

describe('the reproducibility suite, on the planner', () => {
  it(
    'gets the same bytes for every option of every request, ten times over',
    () => {
      const difference = repetitionDifference(planRoute, cases);

      expect(REPETITIONS).toBe(10);
      expect(difference, describeDifference(difference)).toBeNull();
    },
    RUN_TIMEOUT,
  );

  it(
    'gets the same bytes however the candidates are listed',
    () => {
      const difference = orderDifference(planRoute, cases);

      expect(difference, describeDifference(difference)).toBeNull();
    },
    RUN_TIMEOUT,
  );

  it('repeats requests that are planned, not only ones where nothing fits', () => {
    const planned = cases.filter(
      ({ problem }) => planRoute({ ...problem, optionNumber: 0 }).outcome === 'route',
    );

    expect(cases.length).toBeGreaterThanOrEqual(50);
    expect(planned.length * 3).toBeGreaterThan(cases.length);
  });
});

describe('the reproducibility suite, on planners whose answers change', () => {
  /** A part of the set is enough to tell, and a planner of this kind is found in its second round. */
  const some = cases.slice(0, 30);
  // A planner of this kind keeps something between calls: each test takes fresh ones.
  const names = unsteadyPlanners(planRoute).map((unsteady) => unsteady.name);

  it.each(names)(
    'notices a planner that %s',
    (name) => {
      const unsteady = unsteadyPlanners(planRoute).find((planner) => planner.name === name);
      if (unsteady === undefined) throw new Error(`No planner "${name}".`);

      const difference =
        unsteady.caughtBy === 'repetition'
          ? repetitionDifference(unsteady.plan, some)
          : orderDifference(unsteady.plan, some);

      expect(difference).not.toBeNull();
    },
    RUN_TIMEOUT,
  );

  it('needs the other orders for a planner that repeats itself and still reads the list', () => {
    const unsteady = unsteadyPlanners(planRoute).find((planner) => planner.caughtBy === 'order');
    if (unsteady === undefined) throw new Error('No planner that depends on the order.');

    expect(repetitionDifference(unsteady.plan, some.slice(0, 10))).toBeNull();
  });

  it('prints both answers and the problem when it fails', () => {
    const [changes] = unsteadyPlanners(planRoute);
    if (changes === undefined) throw new Error('No planner that changes.');

    const printed = describeDifference(repetitionDifference(changes.plan, some));

    expect(printed).toMatch(
      /^Option \d of a problem of the scenario "[a-z-]+" was answered in two ways\./,
    );
    expect(printed).toMatch(/repetition \d+ of 10: {2}/);
    expect(printed).toContain('const problem: PlanningProblem = {');
  });
});

describe('the same problem with its candidates in another order', () => {
  const [first] = cases.filter(({ problem }) => problem.candidates.length >= 4);
  if (first === undefined) throw new Error('No problem with four candidates.');
  const { problem } = first;
  const order = problem.candidates.map((_, index) => problem.candidates.length - 1 - index);
  const moved: PlanningProblem = reordered(problem, order);

  it('holds the same candidates', () => {
    expect(moved.candidates).toEqual([...problem.candidates].reverse());
  });

  it('keeps the time between every two of them, and from the start and to the finish', () => {
    const count = problem.candidates.length;

    for (let from = 0; from < count; from += 1) {
      const movedFrom = count - 1 - from;
      expect(moved.travel.seconds[0]?.[movedFrom + 2]).toBe(problem.travel.seconds[0]?.[from + 2]);
      expect(moved.travel.seconds[movedFrom + 2]?.[1]).toBe(problem.travel.seconds[from + 2]?.[1]);

      for (let to = 0; to < count; to += 1) {
        expect(moved.travel.seconds[movedFrom + 2]?.[count - 1 - to + 2]).toBe(
          problem.travel.seconds[from + 2]?.[to + 2],
        );
      }
    }
    expect(moved.travel.seconds[0]?.[1]).toBe(problem.travel.seconds[0]?.[1]);
  });
});
