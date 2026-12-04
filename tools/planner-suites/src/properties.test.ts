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

/** The settings of "Which places" the request screen offers: "Main sights", the middle, "Off the beaten path". */
const SETTINGS = [0, 50, 100];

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

  it('moves the first option with "Which places": each of its three settings gives a first option of its own, and the two ends differ in a third of their Places', () => {
    /** True when each of the two Routes has a third of its Places or more that the other has not. */
    const differByAThird = (a: readonly string[], b: readonly string[]): boolean =>
      a.filter((placeId) => !b.includes(placeId)).length * 3 >= a.length &&
      b.filter((placeId) => !a.includes(placeId)).length * 3 >= b.length;
    /**
     * Over the first options at "Main sights", the middle and "Off the beaten
     * path": how many requests got one at each, and how many of them three of
     * their own; then, among those whose three hold three Places or more each,
     * how many are of their own and how many pairs differ by a third.
     */
    const count = (problems: readonly PlanningProblem[]) => {
      let planned = 0;
      let ownFirst = 0;
      let compared = 0;
      let comparedOwn = 0;
      let mainAndOff = 0;
      let mainAndMiddle = 0;
      let middleAndOff = 0;
      for (const problem of problems) {
        const firsts = SETTINGS.map((unusualPercent) =>
          routeOf(planRoute({ ...problem, optionNumber: 0, unusualPercent })),
        );
        const [main, middle, off] = firsts.map((route) =>
          route === null ? null : placeIdsOf(route),
        );
        if (main == null || middle == null || off == null) continue;
        planned += 1;
        const own = new Set([main, middle, off].map((ids) => [...ids].sort().join(' '))).size === 3;
        if (own) ownFirst += 1;
        if (main.length < 3 || middle.length < 3 || off.length < 3) continue;
        compared += 1;
        if (own) comparedOwn += 1;
        if (differByAThird(main, off)) mainAndOff += 1;
        if (differByAThird(main, middle)) mainAndMiddle += 1;
        if (differByAThird(middle, off)) middleAndOff += 1;
      }
      return { planned, ownFirst, compared, comparedOwn, mainAndOff, mainAndMiddle, middleAndOff };
    };

    const now = count(OUTINGS);
    const before = count(OUTINGS.map(firstVersion));
    // Measured: 177 of 289 first options of their own (the first version: 5);
    // of the 179 that hold three Places or more, 139 of their own, the ends
    // apart in 168 and the middle apart from either end in 117 and 102. The
    // others are short or small: a first option of one or two Places, or a
    // town of a few, leaves no room for three of their own.
    expect(now.planned).toBeGreaterThan(250);
    expect(now.ownFirst * 2).toBeGreaterThan(now.planned);
    expect(before.ownFirst * 10).toBeLessThan(before.planned);
    expect(now.compared).toBeGreaterThan(150);
    expect(now.comparedOwn * 10).toBeGreaterThanOrEqual(now.compared * 7);
    expect(now.mainAndOff * 100).toBeGreaterThanOrEqual(now.compared * 85);
    expect(now.mainAndMiddle * 2).toBeGreaterThanOrEqual(now.compared);
    expect(now.middleAndOff * 2).toBeGreaterThanOrEqual(now.compared);
    expect(now.mainAndOff * before.compared).toBeGreaterThan(before.mainAndOff * now.compared);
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
