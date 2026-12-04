/**
 * How much the planner plans for one answer, counted in plans of an option:
 * the work of an answer is bounded by count (ADR-0006, point 2), whatever
 * number a problem carries.
 */
import { FIRST_OPTIONS, type PlanningProblem } from '@promenade/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { planOption } from './option.ts';
import { planFirstOptions, planRoute } from './plan-route.ts';
import { FIRST_CONFIG_ID, placeOf, problemOf, withConfig } from './testing/problems.ts';

vi.mock('./option.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./option.ts')>();
  return { ...original, planOption: vi.fn(original.planOption) };
});

const planned = vi.mocked(planOption);
const limit = currentPlannerConfig.options.limit;

/** Sixty Places of ten kinds, a minute apart: more options than the limit lets be asked for. */
const problem = problemOf(
  Array.from({ length: 60 }, (_, index) =>
    placeOf(`place-${String(index).padStart(2, '0')}`, { kind: `kind-${index % 10}` }),
  ),
  { timeBudgetSeconds: 3600, bufferSeconds: 360 },
);
const asking = (optionNumber: number): PlanningProblem => ({ ...problem, optionNumber });

/** The numbers of the options that were planned, in the order they were. */
const numbers = () => planned.mock.calls.map(([, , , optionNumber]) => optionNumber);

describe('the work of one answer', () => {
  beforeEach(() => {
    planned.mockClear();
  });

  it('is one plan for the first option', () => {
    expect(planRoute(asking(0)).outcome).toBe('route');
    expect(numbers()).toEqual([0]);
  });

  it('is one plan for each option up to the one asked for, in the order of their numbers', () => {
    expect(planRoute(asking(4)).outcome).toBe('route');
    expect(numbers()).toEqual([0, 1, 2, 3, 4]);
  });

  it('is one plan for each of the options a request is first answered with, and not one for each number below each', () => {
    const answer = planFirstOptions(asking(9));

    expect(answer.outcome === 'options' && answer.routes).toHaveLength(FIRST_OPTIONS);
    expect(numbers()).toEqual([0, 1, 2]);
  });

  it('reaches the last number the configuration allows', () => {
    expect(planRoute(asking(limit - 1)).outcome).toBe('route');
    expect(numbers()).toHaveLength(limit);
  });

  it('is the first option alone for a number beyond the limit, however far beyond', () => {
    for (const optionNumber of [limit, limit + 1, Number.MAX_SAFE_INTEGER]) {
      planned.mockClear();

      expect(planRoute(asking(optionNumber))).toEqual({ outcome: 'no-further-option' });
      expect(numbers()).toEqual([0]);
    }
  });

  it('ends at the first number that has no Route', () => {
    // The first version, whose first option takes both Places: the second
    // would leave one to the next option.
    const small = withConfig(
      problemOf([placeOf('place-a'), placeOf('place-b')], { optionNumber: 7 }),
      FIRST_CONFIG_ID,
    );

    expect(planRoute(small)).toEqual({ outcome: 'no-further-option' });
    expect(numbers()).toEqual([0, 1]);
  });

  it('plans no option where the request has no Route: the first plan, and the probes of what to relax', () => {
    const stuck = problemOf([placeOf('place-a')], { timeBudgetSeconds: 300, optionNumber: 5 });

    expect(planRoute(stuck).outcome).toBe('infeasible');
    expect(numbers().every((optionNumber) => optionNumber === 0)).toBe(true);
    expect(planned.mock.calls.slice(1).every(([, , , , , effort]) => effort === 'probe')).toBe(
      true,
    );
  });
});
