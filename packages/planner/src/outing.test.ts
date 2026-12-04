/**
 * The outings step S1.1-11 was made for (ADR-0006, points 3 and 5; ADR-0015,
 * point 7), in districts drawn here: a street grid of short stops in a few
 * categories, and a museum within reach of the start. Kinds, categories and
 * themes are names that mean nothing; a district belongs to no city.
 */
import type {
  PlaceCandidate,
  PlannedRoute,
  PlanningAnswer,
  PlanningProblem,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';
import { describe, expect, it } from 'vitest';

import { planFirstOptions, planRoute } from './plan-route.ts';
import { FIRST_CONFIG_ID, memberOf, placeOf, problemOf, withConfig } from './testing/problems.ts';

const HOUR = 3600;
const MINUTE = 60;

/** A whole-number generator of its own, so that a district is the same on every run. */
function drawer(seed: number) {
  let state = seed >>> 0;
  return (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) % below;
  };
}

const CATEGORIES = ['category-a', 'category-b', 'category-c', 'category-d', 'category-e'];
const THEMES = ['theme-a', 'theme-b', 'theme-c', 'theme-d'];
/** The side of the street grid, in blocks, and the walk along one block. */
const SIDE = 9;
const BLOCK_SECONDS = 2 * MINUTE;

/**
 * A district of three hours: three dozen Places outside, of five to twenty
 * minutes, anywhere on the grid; a museum of an hour, inside, within three
 * blocks of the start, which is also the finish. Every Place is known to a
 * Source, viewed more or less; the member likes two of the four themes.
 */
function district(seed: number): PlanningProblem {
  const draw = drawer(seed);
  const centre = { x: 4, y: 4 };
  const spots = [centre, centre];
  const candidates: PlaceCandidate[] = [];
  const themeScores = () => [
    { themeId: THEMES[draw(THEMES.length)] ?? 'theme-a', value: 200 + draw(600) },
  ];

  for (let index = 0; index < 36; index += 1) {
    spots.push({ x: draw(SIDE), y: draw(SIDE) });
    candidates.push(
      placeOf(`place-${String(index).padStart(2, '0')}`, {
        kind: 'kind-sight',
        category: CATEGORIES[draw(CATEGORIES.length)] ?? 'category-a',
        visitSeconds: 5 * MINUTE + MINUTE * draw(16),
        themeScores: themeScores(),
        popularity: draw(5000),
      }),
    );
  }
  spots.push({ x: 3 + draw(3), y: 3 + draw(3) });
  candidates.push(
    placeOf('museum', {
      kind: 'kind-museum',
      category: 'category-museum',
      experience: 'inside',
      visitSeconds: HOUR,
      themeScores: themeScores(),
      popularity: draw(5000),
    }),
  );

  const seconds = spots.map((from, a) =>
    spots.map((to, b) =>
      a === b
        ? 0
        : Math.max(MINUTE, (Math.abs(from.x - to.x) + Math.abs(from.y - to.y)) * BLOCK_SECONDS),
    ),
  );
  return problemOf(candidates, {
    party: {
      members: [
        memberOf({
          themeWeights: [
            { themeId: 'theme-a', value: 600 },
            { themeId: 'theme-b', value: 300 },
          ],
        }),
      ],
    },
    timeBudgetSeconds: 3 * HOUR,
    bufferSeconds: 18 * MINUTE,
    travel: { avoidsStairs: false, seconds },
  });
}

const SEEDS = Array.from({ length: 30 }, (_, index) => index + 1);
/** The settings of "Which places" the request screen offers: "Main sights", the middle, "Off the beaten path". */
const SETTINGS = [0, 50, 100];

const placeIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

function routesOf(problem: PlanningProblem): readonly PlannedRoute[] {
  const answer = planFirstOptions(problem);
  return answer.outcome === 'options' ? answer.routes : [];
}

function routeOf(answer: PlanningAnswer): PlannedRoute {
  if (answer.outcome !== 'route') throw new Error(`No Route: ${JSON.stringify(answer)}`);
  return answer.route;
}

/** How many of the districts have an option that goes into the museum. */
function goingInside(problems: readonly PlanningProblem[]): number {
  return problems.filter((problem) =>
    routesOf(problem).some((route) => placeIdsOf(route).includes('museum')),
  ).length;
}

describe('an Outing of three hours with a museum within reach (S1.1-11)', () => {
  it('goes inside in one of its options, where the request allows going inside', () => {
    const problems = SEEDS.map(district);

    for (const problem of problems) {
      for (const route of routesOf(problem)) expect(verifyRoute(problem, route)).toEqual([]);
    }
    expect(goingInside(problems)).toBe(problems.length);
  }, 120_000);

  it('stays outside where the request does not allow going inside', () => {
    const problems = SEEDS.slice(0, 5).map((seed) => ({ ...district(seed), allowInside: false }));

    expect(goingInside(problems)).toBe(0);
  }, 60_000);
});

describe('"Which places" (RTE-14, S1.1-11)', () => {
  /** True when each of the two Routes has a third of its Places or more that the other has not. */
  const differByAThird = (a: PlannedRoute, b: PlannedRoute): boolean => {
    const onlyIn = (route: PlannedRoute, other: PlannedRoute) =>
      placeIdsOf(route).filter((placeId) => !placeIdsOf(other).includes(placeId)).length;
    return onlyIn(a, b) * 3 >= placeIdsOf(a).length && onlyIn(b, a) * 3 >= placeIdsOf(b).length;
  };
  const mainAndOff = (problem: PlanningProblem) =>
    differByAThird(
      routeOf(planRoute({ ...problem, unusualPercent: 0 })),
      routeOf(planRoute({ ...problem, unusualPercent: 100 })),
    );

  it('gives first options for "Main sights" and "Off the beaten path" that differ in a third of their Places at least', () => {
    const problems = SEEDS.map(district);
    const differing = problems.filter(mainAndOff).length;
    const before = problems
      .map((problem) => withConfig(problem, FIRST_CONFIG_ID))
      .filter(mainAndOff).length;

    expect(differing).toBe(problems.length);
    // The first version told the two apart in a third of them.
    expect(before).toBeLessThan(problems.length / 2);
    // The first options lean the way each was asked to.
    const first = district(1);
    expect(routeOf(planRoute({ ...first, unusualPercent: 0 })).character).toBe('classic');
    expect(routeOf(planRoute({ ...first, unusualPercent: 100 })).character).toBe('unusual');
  }, 120_000);

  it('gives each of its three settings a first option of its own, and the middle one differs from either end in a third of its Places most of the time', () => {
    /** The first options of a request at "Main sights", the middle and "Off the beaten path". */
    const firstOptions = (problem: PlanningProblem) =>
      SETTINGS.map((unusualPercent) => routeOf(planRoute({ ...problem, unusualPercent })));
    const placesOf = (route: PlannedRoute) => [...placeIdsOf(route)].sort().join(' ');
    const count = (problems: readonly PlanningProblem[]) => {
      let ownFirst = 0;
      let mainAndMiddle = 0;
      let middleAndOff = 0;
      for (const problem of problems) {
        const [main, middle, off] = firstOptions(problem);
        if (main === undefined || middle === undefined || off === undefined) continue;
        if (new Set([main, middle, off].map(placesOf)).size === 3) ownFirst += 1;
        if (differByAThird(main, middle)) mainAndMiddle += 1;
        if (differByAThird(middle, off)) middleAndOff += 1;
      }
      return { ownFirst, mainAndMiddle, middleAndOff };
    };

    const problems = SEEDS.map(district);
    const now = count(problems);
    const before = count(problems.map((problem) => withConfig(problem, FIRST_CONFIG_ID)));

    // Measured: 30, 25 and 27 of 30.
    expect(now.ownFirst).toBe(problems.length);
    expect(now.mainAndMiddle).toBeGreaterThanOrEqual(24);
    expect(now.middleAndOff).toBeGreaterThanOrEqual(24);
    // The first version planned "Main sights" and the middle at one lean:
    // their first options parted only where the seed of the search did.
    expect(before.ownFirst).toBeLessThanOrEqual(3);
    expect(before.mainAndMiddle).toBeLessThanOrEqual(3);
    // The options of one request stay apart as before (RTE-7).
    for (const problem of problems.slice(0, 10)) {
      const routes = routesOf(problem);
      expect(new Set(routes.map(placesOf)).size).toBe(routes.length);
    }
  }, 240_000);
});
