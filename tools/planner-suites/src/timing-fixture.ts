import type { PlanningProblem } from '@promenade/contracts';
import fc from 'fast-check';

import { HOUR, problemOf, townArbitrary } from './town.ts';

/**
 * The planning problem the device times the planner on (S1.3-10, the timing
 * screen of the check build; `NFR-4` asks two seconds on a mid-range phone):
 * a town of 150 candidates — the limit of the preselection (ADR-0006, point
 * 12) — and an afternoon of four hours, the first option asked, planned with
 * the configuration in force. The same seed always gives the same problem;
 * the application carries it as a file (`TIMING_FIXTURE_FILE`), which a test
 * of `tools/engine-parity` compares with what this gives.
 */
export const TIMING_FIXTURE_SEED = 20261213;
export const TIMING_FIXTURE_CANDIDATES = 150;
export const TIMING_FIXTURE_FILE = 'apps/mobile/src/outing/check/timing/fixture-problem.json';

export function timingFixtureProblem(): PlanningProblem {
  const [town] = fc.sample(
    townArbitrary({
      places: { min: TIMING_FIXTURE_CANDIDATES, max: TIMING_FIXTURE_CANDIDATES },
      budgetSeconds: { min: 4 * HOUR, max: 4 * HOUR },
    }),
    { seed: TIMING_FIXTURE_SEED, numRuns: 1 },
  );
  if (town === undefined) throw new Error('The town of the timing fixture was not drawn.');
  return problemOf({ ...town, pinned: [], breakRequired: false, optionNumber: 0 });
}
