import type { PlannedRoute, PlanningAnswer, PlanningProblem } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { currentPlannerConfig } from '@promenade/planner/config';
import { describe, expect, it } from 'vitest';

import { checkCase } from './acceptance.ts';
import {
  addCounts,
  type Breach,
  checkOuting,
  longestCategoryRun,
  noCounts,
  type PropertyCounts,
} from './properties.ts';
import { sampleCases } from './scenarios.ts';
import { fitsAlone } from './witness.ts';

/**
 * The properties of step S1.1-11 over the generated set of the suites, and
 * over the outings drawn for it, on the configuration new Routes are planned
 * with. A breach is reported with the problem it was found in.
 */
const SEED = 20_261_204;
const MIXED = sampleCases(SEED, 400).map((suiteCase) => suiteCase.problem);
const OUTING_CASES = sampleCases(SEED, 300, 'outing');
const OUTINGS = OUTING_CASES.map((suiteCase) => suiteCase.problem);

const FIRST_VERSION = 'planner-1';
const firstVersion = (problem: PlanningProblem): PlanningProblem => ({
  ...problem,
  versions: { ...problem.versions, plannerConfigId: FIRST_VERSION },
});

const routeOf = (answer: PlanningAnswer | undefined): PlannedRoute | null =>
  answer?.outcome === 'route' ? answer.route : null;
const placeIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

function run(problems: readonly PlanningProblem[]) {
  let counts: PropertyCounts = noCounts;
  const breaches: { readonly breach: Breach; readonly problem: PlanningProblem }[] = [];
  for (const problem of problems) {
    const result = checkOuting(planRoute, problem);
    counts = addCounts(counts, result.counts);
    for (const breach of result.breaches) breaches.push({ breach, problem });
  }
  return { counts, breaches };
}

const describeBreaches = (breaches: ReturnType<typeof run>['breaches']): string =>
  breaches
    .slice(0, 3)
    .map(
      ({ breach, problem }) =>
        `${breach.kind} (option ${String(breach.optionNumber)}): ${breach.detail}\n${JSON.stringify(problem)}`,
    )
    .join('\n\n');

describe('the properties of an outing (S1.1-11)', () => {
  it('find every option of the outings accepted by the verifier, as the acceptance suite does', () => {
    for (const suiteCase of OUTING_CASES) {
      const { findings } = checkCase(planRoute, suiteCase);
      expect(findings, JSON.stringify(suiteCase.problem)).toEqual([]);
    }
  }, 600_000);

  it('hold over the generated set of the suites', () => {
    const { counts, breaches } = run(MIXED);

    expect(breaches, describeBreaches(breaches)).toEqual([]);
    expect(counts.laterOptions).toBeGreaterThan(100);
  }, 600_000);

  it('hold over the outings, and each of them is put to the test', () => {
    const { counts, breaches } = run(OUTINGS);

    expect(breaches, describeBreaches(breaches)).toEqual([]);
    expect(counts.doorsPassed).toBeGreaterThan(50);
    expect(counts.stopsUnknownToSources).toBeGreaterThan(200);
    expect(counts.laterOptions).toBeGreaterThan(150);
    expect(counts.wantedBreaks).toBeGreaterThan(50);
  }, 600_000);
});

describe('what the outings show taken together (S1.1-11)', () => {
  const runLength = currentPlannerConfig.monotony.runLength;

  it('counts monotony over the category of a Place: fewer runs of one category than the first version, which counts kinds', () => {
    const monotonous = (problems: readonly PlanningProblem[]) =>
      problems.filter((problem) => {
        const route = routeOf(planRoute(problem));
        return route !== null && longestCategoryRun(problem, route) > runLength;
      }).length;

    const now = monotonous(OUTINGS);
    const before = monotonous(OUTINGS.map(firstVersion));
    expect(now).toBeLessThan(before);
  }, 600_000);

  it('moves the first option with "Which places": "Main sights" and "Off the beaten path" differ in a third of their Places', () => {
    /** How many first options of the two differ by a third, of how many hold three Places or more. */
    const differ = (problems: readonly PlanningProblem[]) => {
      let compared = 0;
      let differing = 0;
      for (const problem of problems) {
        const main = routeOf(planRoute({ ...problem, unusualPercent: 0 }));
        const off = routeOf(planRoute({ ...problem, unusualPercent: 100 }));
        if (main === null || off === null) continue;
        const a = placeIdsOf(main);
        const b = placeIdsOf(off);
        if (a.length < 3 || b.length < 3) continue;
        compared += 1;
        const onlyA = a.filter((placeId) => !b.includes(placeId)).length;
        const onlyB = b.filter((placeId) => !a.includes(placeId)).length;
        if (onlyA * 3 >= a.length && onlyB * 3 >= b.length) differing += 1;
      }
      return { compared, differing };
    };

    const now = differ(OUTINGS);
    const before = differ(OUTINGS.map(firstVersion));
    expect(now.compared).toBeGreaterThan(50);
    // Most of them; small towns hold few Places that either could take.
    expect(now.differing * 10).toBeGreaterThanOrEqual(now.compared * 7);
    expect(now.differing * before.compared).toBeGreaterThan(before.differing * now.compared);
  }, 600_000);

  it('goes inside where the request allows it, an hour inside fits, and the Outing is long', () => {
    let asked = 0;
    let inside = 0;
    for (const problem of OUTINGS) {
      const long = problem.candidates[0];
      if (long?.type !== 'place' || !problem.allowInside) continue;
      if (problem.timeBudgetSeconds - problem.bufferSeconds < 3 * 3600 - 20 * 60) continue;
      if (
        !fitsAlone({ ...problem, pinnedPlaceIds: [], break: { required: false } }, long.placeId)
      ) {
        continue;
      }
      asked += 1;
      const routes = [0, 1, 2].flatMap((optionNumber) => {
        const route = routeOf(planRoute({ ...problem, optionNumber }));
        return route === null ? [] : [route];
      });
      if (routes.some((route) => placeIdsOf(route).includes(long.placeId))) inside += 1;
    }
    expect(asked).toBeGreaterThan(20);
    expect(inside * 10).toBeGreaterThanOrEqual(asked * 8);
  }, 600_000);

  it('takes a Break the Party would like more often than one it would not', () => {
    let wanted = 0;
    let withWish = 0;
    let withoutWish = 0;
    for (const problem of OUTINGS) {
      if (problem.break.wanted !== true) continue;
      if (!problem.candidates.some((candidate) => candidate.type === 'break')) continue;
      wanted += 1;
      const hasBreak = (answer: PlanningAnswer) =>
        answer.outcome === 'route' && answer.route.stops.some((stop) => stop.type === 'break');
      if (hasBreak(planRoute(problem))) withWish += 1;
      if (hasBreak(planRoute({ ...problem, break: { required: false } }))) withoutWish += 1;
    }
    expect(wanted).toBeGreaterThan(50);
    expect(withWish).toBeGreaterThan(withoutWish);
  }, 600_000);
});
