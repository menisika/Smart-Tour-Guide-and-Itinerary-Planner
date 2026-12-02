import { dealbreakers, routeViolationCodes } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { ACCEPTANCE_CASES, ACCEPTANCE_SEED, runAcceptance } from './acceptance.ts';
import { brokenPlanners, firstCatch } from './broken-planners.ts';
import { sampleCases } from './scenarios.ts';

/**
 * The proof that the acceptance suite can fail, and that the verifier is not
 * blind (ADR-0006, point 9; ADR-0027, point 1; specification §4.5,
 * acceptance): each broken planner goes through the suite the real planner
 * goes through, and does not pass.
 */
const planners = brokenPlanners();
const cases = sampleCases(ACCEPTANCE_SEED, ACCEPTANCE_CASES);

describe('the broken planners', () => {
  it.each([
    'ignores a window by one second',
    'drops the buffer',
    'ignores the Dealbreaker',
    'double-counts a leg',
    'skips a pin',
  ])('hold one that %s', (defect) => {
    expect(planners.some((broken) => broken.name.startsWith(defect))).toBe(true);
  });

  it('hold one for every code the verifier can report: a new code needs a planner that earns it', () => {
    const earned = new Set(planners.map((broken) => broken.caughtAs));

    expect(routeViolationCodes.filter((code) => !earned.has(code))).toEqual([]);
  });

  it('hold one for every Dealbreaker of the closed list', () => {
    const ignored = planners.flatMap((broken) =>
      broken.dealbreaker === null ? [] : [broken.dealbreaker],
    );

    expect(ignored).toEqual([...dealbreakers]);
  });

  it('are told apart by their names', () => {
    expect(new Set(planners.map((broken) => broken.name)).size).toBe(planners.length);
  });
});

describe.each(planners)('a planner that $name', (broken) => {
  it('fails the acceptance suite', () => {
    const run = runAcceptance(broken.plan, { shrink: false });

    expect(run.passed).toBe(false);
  });

  it(`is caught by the verifier on the generated set, as "${broken.caughtAs}"`, () => {
    const caught = firstCatch(broken, cases);

    expect(caught, 'The defect went through every problem of the set.').not.toBeNull();
    expect(caught?.finding.kind).toBe('rejected');
  });
});
