import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { planningProblemSchema } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { describe, expect, it } from 'vitest';

import {
  TIMING_FIXTURE_CANDIDATES,
  TIMING_FIXTURE_FILE,
  timingFixtureProblem,
} from '@promenade/planner-suites';

const root = join(import.meta.dirname, '../../..');

/**
 * The problem the check build times the planner on, on the phone's engine
 * (`NFR-4`), is the one `tools/planner-suites` draws: a change of the town,
 * the seed or the configuration in force shows here first. To write it again:
 *
 *     pnpm --filter @promenade/engine-parity timing-fixture
 */
describe('the problem the device times the planner on', () => {
  const kept: unknown = JSON.parse(readFileSync(join(root, TIMING_FIXTURE_FILE), 'utf8'));

  it('is the problem the generator draws, byte for byte', () => {
    expect(readFileSync(join(root, TIMING_FIXTURE_FILE), 'utf8')).toBe(
      `${JSON.stringify(timingFixtureProblem())}\n`,
    );
  });

  it('is a valid planning problem of 150 candidates', () => {
    const problem = planningProblemSchema.parse(kept);
    const places = problem.candidates.filter((candidate) => candidate.type === 'place');

    expect(places).toHaveLength(TIMING_FIXTURE_CANDIDATES);
  });

  it('has a Route of several stops, so that the time is that of a real search', () => {
    const answer = planRoute(planningProblemSchema.parse(kept));

    expect(answer.outcome).toBe('route');
    if (answer.outcome === 'route') expect(answer.route.stops.length).toBeGreaterThanOrEqual(5);
  });
});
