import {
  planningAnswerSchema,
  planningProblemSchema,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningProblem,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { planRoute, UnknownPlannerConfigError } from './plan-route.ts';
import {
  breakOf,
  DOMINANT_KIND,
  evenTravel,
  FIRST_CONFIG_ID,
  largeProblem,
  memberOf,
  monotonousProblem,
  placeOf,
  problemOf,
  reordered as reorderedBy,
  shuffledOrder,
  START_AT,
  townProblem,
  withConfig,
  withCurrentConfig,
} from './testing/problems.ts';
import { isLeftOutByKind, singleStopRoutes } from './testing/single-stop.ts';

const config = currentPlannerConfig;
const HOUR = 3600;

/**
 * The same problem planned by the first version of the configuration. The
 * small problems of these tests put every Place a minute from the start and
 * hold a few Places only: the second version would keep the first stop from
 * the door and leave half the Places to the next options, which its own tests
 * show. What they show here holds for both versions.
 */
const firstVersion = (problem: PlanningProblem): PlanningProblem =>
  withConfig(problem, FIRST_CONFIG_ID);

/** The same problem asking for its first option: what a request is answered with before any other. */
const firstOption = (problem: PlanningProblem): PlanningProblem => ({
  ...problem,
  optionNumber: 0,
});

/**
 * The seed of the suites of ADR-0027, points 1 and 2: generated problems, each
 * Route accepted by the verifier, the same Route on every repetition. A
 * problem asks for the option its number says, one of the first six.
 */
const problems = planningProblemArbitrary().map(withCurrentConfig);
/** The same problems, each asking for its first option. */
const requests = problems.map(firstOption);
/**
 * Problems with enough candidates for the search to have something to choose
 * from: the generator of `contracts` gives ten at most, and Routes of four
 * stops. They ask for one of the first four options.
 */
const townProblems = fc.integer({ min: 0, max: 0x7fffffff }).map(townProblem);

/** The same problem with its candidates, and their rows of the matrix, in reverse order. */
function reordered(problem: PlanningProblem): PlanningProblem {
  const count = problem.candidates.length;
  const nodes = [0, 1, ...problem.candidates.map((_, index) => count + 1 - index)];

  return {
    ...problem,
    candidates: [...problem.candidates].reverse(),
    travel: {
      ...problem.travel,
      seconds: nodes.map((from) => nodes.map((to) => problem.travel.seconds[from]?.[to] ?? null)),
    },
  };
}

/** A problem with two Places on one street: start, a, b, finish, a minute apart. */
function street(overrides: Partial<PlanningProblem> = {}): PlanningProblem {
  const place = (placeId: string) => ({
    type: 'place' as const,
    placeId,
    kind: 'kind-a',
    experience: 'outside' as const,
    status: 'open' as const,
    visitSeconds: 600,
    hours: { confidence: 'unknown' as const },
    flags: {
      alcohol: false,
      inside: false,
      stairs: false,
      paidEntry: false,
      religious: false,
      cemeteryOrMemorial: false,
    },
    themeScores: [],
    popularity: 0,
    manual: false,
    excludedByDefault: false,
  });

  return {
    travelMode: 'foot',
    party: {
      members: [{ memberId: 'member-1', themeWeights: [], dealbreakers: [], pacePercent: 100 }],
    },
    startAt: 1_000_000,
    timeBudgetSeconds: 3600,
    bufferSeconds: 300,
    allowInside: true,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: { required: false },
    optionNumber: 0,
    versions: {
      cityVersion: { cityId: 'city-1', versionId: 'version-1' },
      scoreVersions: [],
      plannerConfigId: config.id,
    },
    candidates: [place('place-a'), place('place-b')],
    travel: {
      avoidsStairs: false,
      // start, finish, a, b
      seconds: [
        [0, 180, 60, 120],
        [180, 0, 120, 60],
        [60, 120, 0, 60],
        [120, 60, 60, 0],
      ],
    },
    ...overrides,
  };
}

describe('planRoute', () => {
  it('answers every generated problem in the shape of the contract', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const answer = planRoute(problem);

        expect(planningAnswerSchema.parse(answer)).toEqual(answer);
      }),
      { numRuns: 1000 },
    );
  });

  it('is accepted by the verifier for every generated problem', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const answer = planRoute(problem);
        if (answer.outcome !== 'route') return;

        expect(verifyRoute(problem, answer.route)).toEqual([]);
      }),
      { numRuns: 1000 },
    );
  });

  it('gives the same answer when repeated and when the candidates are reordered', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const first = planRoute(problem);

        expect(planRoute(problem)).toEqual(first);
        expect(planRoute(reordered(problem))).toEqual(first);
      }),
      { numRuns: 1000 },
    );
  });

  it('plans a Route for a good part of the problems, so the properties above test something', () => {
    const sampled = fc.sample(problems, { seed: 1, numRuns: 300 });
    const routesOf = (answers: readonly PlanningAnswer[]) =>
      answers.flatMap((answer) => (answer.outcome === 'route' ? [answer.route] : []));

    // A request with a Route: the generator gives a dozen candidates at most,
    // one in four of a kind left out by default, and budgets from nothing.
    const first = routesOf(sampled.map(firstOption).map(planRoute));
    expect(first.length).toBeGreaterThan(80);
    expect(first.every((route) => route.stops.some((stop) => stop.type === 'place'))).toBe(true);

    // The numbers the problems ask for reach past what so few candidates give.
    const asked = sampled.map(planRoute);
    expect(routesOf(asked).length).toBeGreaterThan(20);
    expect(asked.filter((answer) => answer.outcome === 'no-further-option').length).toBeGreaterThan(
      20,
    );
  });

  // The first version: the second keeps the first stop from the door, a
  // minute away, and leaves one of the two Places to the next option.
  it('walks the street: both Places, with their times', () => {
    expect(planRoute(firstVersion(street()))).toEqual({
      outcome: 'route',
      route: {
        origin: 'planner',
        travelMode: 'foot',
        optionNumber: 0,
        character: 'classic',
        startAt: 1_000_000,
        stops: [
          {
            type: 'place',
            placeId: 'place-a',
            arriveAt: 1_000_060,
            visitStartAt: 1_000_060,
            departAt: 1_000_660,
            warnings: [],
            // No theme and no view speaks for it: it is on the way, with
            // time to look in.
            why: [{ feature: 'on-the-way' }],
          },
          {
            type: 'place',
            placeId: 'place-b',
            arriveAt: 1_000_720,
            visitStartAt: 1_000_720,
            departAt: 1_001_320,
            warnings: [],
            why: [{ feature: 'on-the-way' }],
          },
        ],
        legs: [{ travelSeconds: 60 }, { travelSeconds: 60 }, { travelSeconds: 60 }],
        finishAt: 1_001_380,
      },
    });
  });

  it('slows a slower Party down, rounding up', () => {
    const problem = firstVersion(street());
    const answer = planRoute({
      ...problem,
      party: {
        members: [{ memberId: 'member-1', themeWeights: [], dealbreakers: [], pacePercent: 125 }],
      },
    });

    expect(answer.outcome === 'route' && answer.route.legs).toEqual([
      { travelSeconds: 75 },
      { travelSeconds: 75 },
      { travelSeconds: 75 },
    ]);
  });

  it('says how much time to add when the finish itself is out of reach', () => {
    // A hundred seconds are left after the buffer; the walk alone takes 180,
    // and the least Route — one Place — 780.
    expect(planRoute(street({ timeBudgetSeconds: 400 }))).toEqual({
      outcome: 'infeasible',
      reason: 'budget-below-travel',
      relaxations: [{ relax: 'time-budget', addSeconds: 680 }],
    });
  });

  it('does not call the walk from the start to the finish alone a Route', () => {
    // The walk fits into the five minutes there are, and no Place does.
    expect(planRoute(street({ timeBudgetSeconds: 600 }))).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [{ relax: 'time-budget', addSeconds: 480 }],
    });
  });

  it('says how much time the pinned Place lacks, and not to unpin it when nothing else fits either', () => {
    expect(planRoute(street({ timeBudgetSeconds: 600, pinnedPlaceIds: ['place-b'] }))).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [{ relax: 'time-budget', addSeconds: 480 }],
    });
  });
});

// ── Helpers of the suites below ─────────────────────────────────────────────

function routeOf(answer: PlanningAnswer): PlannedRoute {
  if (answer.outcome !== 'route') throw new Error(`No Route: ${JSON.stringify(answer)}`);
  return answer.route;
}

const placeIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

const breakIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'break' ? [stop.breakId] : []));

/** True when the verifier accepts some Route that holds the Place and nothing else. */
function fitsAlone(problem: PlanningProblem, placeId: string): boolean {
  return singleStopRoutes(problem, placeId).some(
    (route) => verifyRoute(problem, route).length === 0,
  );
}

/** The Places of a problem, each with its position among the candidates. */
function placesOf(problem: PlanningProblem) {
  return problem.candidates.flatMap((candidate, index) =>
    candidate.type === 'place' ? [{ place: candidate, index }] : [],
  );
}

/**
 * The longest run of Places of one kind on the Route — or of one category,
 * counted over a Place's kind where it has none. A Break ends a run, and so
 * does a Place of a kind the request asks for (`RTE-15`).
 */
function longestRun(
  problem: PlanningProblem,
  route: PlannedRoute,
  over: 'kind' | 'category' = 'kind',
): number {
  const places = new Map(placesOf(problem).map(({ place }) => [place.placeId, place]));
  let longest = 0;
  let length = 0;
  let key: string | null = null;

  for (const stop of route.stops) {
    const place = stop.type === 'place' ? places.get(stop.placeId) : undefined;
    const counted = place !== undefined && !problem.requestedKindIds.includes(place.kind);
    const stopKey = counted
      ? over === 'category' && place.category !== undefined
        ? `category ${place.category}`
        : `kind ${place.kind}`
      : null;
    length = stopKey !== null && stopKey === key ? length + 1 : stopKey !== null ? 1 : 0;
    key = stopKey;
    longest = Math.max(longest, length);
  }
  return longest;
}

/** Neutral Places with unknown hours, every two points a minute apart. */
function neutralPlaces(count: number, visitSeconds = 600) {
  return Array.from({ length: count }, (_, index) =>
    placeOf(`place-${String(index).padStart(2, '0')}`, {
      visitSeconds,
      // Kinds in turn, so that monotony has no say in these problems.
      kind: `kind-${index % 4}`,
    }),
  );
}

const known = (opensAt: number, closesAt: number) =>
  ({ confidence: 'known', intervals: [{ opensAt, closesAt }] }) as const;

// ── What the lane is done by ────────────────────────────────────────────────

describe('every Route the planner builds', () => {
  // Four hundred whole searches, each parsed and verified: CPU time that no
  // wait shortens. About 15 s with the machine half busy and 47 s of the old
  // 60 s at a load average of 38 on 14 cores; three times the slowest
  // measured run is the budget, the same as the suites of `tools`.
  it('is accepted by the verifier, over the problems of a town too', () => {
    fc.assert(
      fc.property(townProblems, (problem) => {
        const answer = planRoute(problem);

        expect(planningAnswerSchema.parse(answer)).toEqual(answer);
        if (answer.outcome === 'route') expect(verifyRoute(problem, answer.route)).toEqual([]);
      }),
      { numRuns: 400 },
    );
  }, 150_000);

  it('builds Routes of many stops out of those problems, so the property above tests the search', () => {
    const problemsOfTowns = fc.sample(townProblems, { seed: 2, numRuns: 100 });
    const routesOf = (answers: readonly PlanningAnswer[]) =>
      answers.flatMap((answer) => (answer.outcome === 'route' ? [answer.route] : []));
    const first = routesOf(problemsOfTowns.map(firstOption).map(planRoute));
    const asked = routesOf(problemsOfTowns.map(planRoute));

    expect(
      problemsOfTowns.every((problem) => planningProblemSchema.safeParse(problem).success),
    ).toBe(true);
    expect(first.length).toBeGreaterThan(60);
    expect(first.filter((route) => route.stops.length >= 6).length).toBeGreaterThan(30);
    expect(first.some((route) => route.stops.some((stop) => stop.type === 'break'))).toBe(true);
    // And of the options the problems ask for, which reach to the fourth.
    expect(asked.length).toBeGreaterThan(40);
    expect(asked.filter((route) => route.optionNumber > 0).length).toBeGreaterThan(20);
  }, 60_000);

  it('is accepted by the verifier on problems of the measured size', () => {
    for (const seed of [1, 2, 3, 4]) {
      const problem = largeProblem(seed, 709);
      const route = routeOf(planRoute(problem));

      expect(verifyRoute(problem, route)).toEqual([]);
      expect(placeIdsOf(route).length).toBeGreaterThan(5);
    }
  }, 60_000);

  it('is the same, byte for byte, ten times over and with the candidate list reversed', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const first = JSON.stringify(planRoute(problem));

        for (let repetition = 1; repetition < 10; repetition += 1) {
          expect(JSON.stringify(planRoute(problem))).toBe(first);
        }
        expect(JSON.stringify(planRoute(reordered(problem)))).toBe(first);
      }),
      { numRuns: 300 },
    );
  }, 60_000);

  it('is the same for the problems of a town, however their candidates are listed', () => {
    fc.assert(
      fc.property(townProblems, fc.nat(), (problem, seed) => {
        const first = JSON.stringify(planRoute(problem));
        const shuffled = reorderedBy(problem, shuffledOrder(problem.candidates.length, seed));

        expect(JSON.stringify(planRoute(problem))).toBe(first);
        expect(JSON.stringify(planRoute(shuffled))).toBe(first);
      }),
      { numRuns: 100 },
    );
    // A Party of several members is planned in rounds (`planner-3`), each a search of its own.
  }, 180_000);

  it('is the same on a problem of the measured size, however its candidates are listed', () => {
    const problem = largeProblem(5, 709);
    const first = JSON.stringify(planRoute(problem));

    expect(JSON.stringify(planRoute(problem))).toBe(first);
    expect(JSON.stringify(planRoute(reordered(problem)))).toBe(first);
    expect(
      JSON.stringify(planRoute(reorderedBy(problem, shuffledOrder(problem.candidates.length, 9)))),
    ).toBe(first);
  }, 60_000);

  it('holds a pinned Place that fits', () => {
    fc.assert(
      fc.property(requests, fc.nat(), (problem, pick) => {
        const places = placesOf(problem);
        const picked = places[pick % Math.max(1, places.length)];
        fc.pre(picked !== undefined);

        const pinning: PlanningProblem = {
          ...problem,
          pinnedPlaceIds: [picked.place.placeId],
          break: { required: false },
        };
        // The verifier says whether the Place fits; the planner is not asked.
        fc.pre(fitsAlone(pinning, picked.place.placeId));

        const route = routeOf(planRoute(pinning));
        expect(placeIdsOf(route)).toContain(picked.place.placeId);
        expect(verifyRoute(pinning, route)).toEqual([]);
      }),
      { numRuns: 500 },
    );
  }, 60_000);

  it('holds every one of several pinned Places, whichever option is asked for, or says that they do not fit', () => {
    let routes = 0;
    let refused = 0;
    fc.assert(
      fc.property(townProblems, (problem) => {
        fc.pre(problem.pinnedPlaceIds.length > 0);
        const answer = planRoute(problem);

        if (answer.outcome === 'route') {
          routes += 1;
          for (const placeId of problem.pinnedPlaceIds) {
            expect(placeIdsOf(answer.route)).toContain(placeId);
          }
        } else if (answer.outcome === 'infeasible') {
          refused += 1;
          expect(planRoute(firstOption(problem))).toEqual(answer);
        }
      }),
      { numRuns: 200 },
    );

    expect(routes).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(20);
  }, 60_000);

  it('has exactly one stop when the problem has one candidate, and it fits (RTE-11)', () => {
    fc.assert(
      fc.property(requests, fc.nat(), (problem, pick) => {
        const places = placesOf(problem);
        const picked = places[pick % Math.max(1, places.length)];
        fc.pre(picked !== undefined);

        const nodes = [0, 1, picked.index + 2];
        const alone: PlanningProblem = {
          ...problem,
          candidates: [picked.place],
          pinnedPlaceIds: [],
          break: { required: false },
          travel: {
            ...problem.travel,
            seconds: nodes.map((from) =>
              nodes.map((to) => problem.travel.seconds[from]?.[to] ?? null),
            ),
          },
        };
        fc.pre(!isLeftOutByKind(alone, picked.place) && fitsAlone(alone, picked.place.placeId));

        const route = routeOf(planRoute(alone));
        expect(route.stops.map((stop) => stop.type)).toEqual(['place']);
        expect(placeIdsOf(route)).toEqual([picked.place.placeId]);
      }),
      { numRuns: 500 },
    );
  });

  it('has exactly that Place when one candidate among many is the only one that fits', () => {
    fc.assert(
      fc.property(requests, (problem) => {
        const free: PlanningProblem = {
          ...problem,
          pinnedPlaceIds: [],
          break: { required: false },
        };
        const fitting = placesOf(free).filter(
          ({ place }) => !isLeftOutByKind(free, place) && fitsAlone(free, place.placeId),
        );
        fc.pre(fitting.length === 1);

        expect(placeIdsOf(routeOf(planRoute(free)))).toEqual(
          fitting.map(({ place }) => place.placeId),
        );
      }),
      { numRuns: 200 },
    );
  });

  it('is a Route with a Place whenever one fits, and no Route only when none does', () => {
    fc.assert(
      fc.property(requests, (problem) => {
        const free: PlanningProblem = {
          ...problem,
          pinnedPlaceIds: [],
          break: { required: false },
        };
        const answer = planRoute(free);
        // The verifier says whether a Place fits; the planner is not asked.
        const anyFits = placesOf(free).some(
          ({ place }) => !isLeftOutByKind(free, place) && fitsAlone(free, place.placeId),
        );

        expect(answer.outcome).toBe(anyFits ? 'route' : 'infeasible');
        if (answer.outcome === 'route') {
          expect(placeIdsOf(answer.route).length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('monotony (RTE-15)', () => {
  const seeds = fc.integer({ min: 0, max: 1_000_000 });

  it('never lines up more Places of one kind than the run length, where one kind dominates the scores (planner-1)', () => {
    fc.assert(
      fc.property(seeds, (seed) => {
        const problem = firstVersion(monotonousProblem(seed));
        const route = routeOf(planRoute(problem));

        expect(verifyRoute(problem, route)).toEqual([]);
        expect(placeIdsOf(route).length).toBeGreaterThan(4);
        expect(longestRun(problem, route)).toBeLessThanOrEqual(config.monotony.runLength);
      }),
      { numRuns: 100 },
    );
  }, 60_000);

  it('lets the run be as long as the scores make it when the request asks for the kind', () => {
    const runs = Array.from({ length: 30 }, (_, seed) => {
      const asking = { ...monotonousProblem(seed), requestedKindIds: [DOMINANT_KIND] };
      const route = routeOf(planRoute(asking));
      // Counted as if the kind were not asked for: how the Places really stand.
      return longestRun({ ...asking, requestedKindIds: [] }, route);
    });

    // Without the rule most of these Routes would be monotonous: the rule is
    // what keeps the Routes of the test above varied, not the problems.
    expect(runs.filter((run) => run > config.monotony.runLength).length).toBeGreaterThan(20);
  }, 60_000);

  it('pays for variety with score: the varied Route holds fewer Places of the dominant kind', () => {
    let varied = 0;
    let asked = 0;
    for (let seed = 0; seed < 20; seed += 1) {
      const problem = monotonousProblem(seed);
      const kindOf = new Map(placesOf(problem).map(({ place }) => [place.placeId, place.kind]));
      const dominant = (route: PlannedRoute) =>
        placeIdsOf(route).filter((placeId) => kindOf.get(placeId) === DOMINANT_KIND).length;

      varied += dominant(routeOf(planRoute(problem)));
      asked += dominant(routeOf(planRoute({ ...problem, requestedKindIds: [DOMINANT_KIND] })));
    }

    expect(varied).toBeLessThan(asked);
  }, 60_000);

  it('keeps a run that only pinned Places make, and adds nothing to it (planner-1)', () => {
    const pinned = ['pin-1', 'pin-2', 'pin-3', 'pin-4', 'pin-5'];
    const problem = firstVersion(
      problemOf(
        [
          ...pinned.map((placeId) => placeOf(placeId, { kind: 'kind-a' })),
          placeOf('place-a', { kind: 'kind-a' }),
        ],
        { pinnedPlaceIds: pinned },
      ),
    );
    const route = routeOf(planRoute(problem));

    // Five pinned Places of one kind and no other kind to part them: the run
    // is there, and the sixth Place of the kind stays off the Route.
    expect([...placeIdsOf(route)].sort()).toEqual(pinned);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('parts a run of pinned Places with a Place of another kind when there is one', () => {
    const pinned = ['pin-1', 'pin-2', 'pin-3', 'pin-4'];
    const problem = problemOf(
      [
        ...pinned.map((placeId) => placeOf(placeId, { kind: 'kind-a' })),
        placeOf('place-other', { kind: 'kind-b' }),
      ],
      { pinnedPlaceIds: pinned },
    );
    const route = routeOf(planRoute(problem));

    expect(placeIdsOf(route)).toHaveLength(5);
    expect(longestRun(problem, route)).toBeLessThanOrEqual(config.monotony.runLength);
  });
});

describe('monotony as a cost (RTE-15, planner-2)', () => {
  const liking = {
    members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })],
  };
  /** Places of one category, each of a kind of its own, that the member likes this much. */
  const ofCategory = (category: string, count: number, value: number) =>
    Array.from({ length: count }, (_, index) =>
      placeOf(`${category}-${String(index).padStart(2, '0')}`, {
        kind: `kind-${category}-${index}`,
        category,
        themeScores: [{ themeId: 'theme-a', value }],
      }),
    );

  it('parts a run of one category, however many kinds it holds, where a Place of another is worth nearly as much', () => {
    // Each Place of the liked category is worth three tenths more than a
    // neutral one, less than a Place beyond the run length costs.
    const problem = problemOf(
      [...ofCategory('category-a', 20, 300), ...ofCategory('category-b', 20, 0)],
      { party: liking },
    );
    const route = routeOf(planRoute(problem));

    expect(verifyRoute(problem, route)).toEqual([]);
    expect(placeIdsOf(route).length).toBeGreaterThan(config.monotony.runLength + 1);
    expect(longestRun(problem, route, 'category')).toBeLessThanOrEqual(config.monotony.runLength);
    // The first version counts kinds, and every Place here is a kind of its own.
    const counted = routeOf(planRoute(firstVersion(problem)));
    expect(longestRun(problem, counted, 'category')).toBeGreaterThan(config.monotony.runLength);
  });

  it('costs and does not rule: with nothing else in reach the Route still fills its time', () => {
    const problem = problemOf(ofCategory('category-a', 30, 0), { timeBudgetSeconds: 2 * HOUR });
    const route = routeOf(planRoute(problem));

    expect(verifyRoute(problem, route)).toEqual([]);
    expect(longestRun(problem, route, 'category')).toBeGreaterThan(config.monotony.runLength);
    expect(route.finishAt - route.startAt).toBeGreaterThan(HOUR);
  });

  it('costs as much for each member as worth gives: a Party of three adds the Place where one member would, and leaves it where one would', () => {
    const pinned = ['pin-1', 'pin-2', 'pin-3', 'pin-4', 'pin-5'];
    const withPlace = (visitSeconds: number, members: number) =>
      problemOf(
        [
          ...pinned.map((placeId) => placeOf(placeId, { kind: 'kind-a' })),
          placeOf('place-a', { kind: 'kind-a', visitSeconds }),
        ],
        {
          pinnedPlaceIds: pinned,
          party: {
            members: Array.from({ length: members }, (_, index) =>
              memberOf({ memberId: `member-${String(index + 1)}` }),
            ),
          },
        },
      );
    const added = (visitSeconds: number, members: number) =>
      placeIdsOf(routeOf(planRoute(withPlace(visitSeconds, members)))).includes('place-a');

    // Two minutes are worth less than a Place beyond the run costs, ten more,
    // for one member as for three: a penalty that did not grow with the
    // Party would let three members take the two minutes.
    for (const members of [1, 3]) {
      expect(added(600, members)).toBe(true);
      expect(added(120, members)).toBe(false);
    }
  });

  it('adds a Place to a run of pinned Places only where it is worth more than the run costs', () => {
    const pinned = ['pin-1', 'pin-2', 'pin-3', 'pin-4', 'pin-5'];
    const withPlace = (visitSeconds: number) =>
      problemOf(
        [
          ...pinned.map((placeId) => placeOf(placeId, { kind: 'kind-a' })),
          placeOf('place-a', { kind: 'kind-a', visitSeconds }),
        ],
        { pinnedPlaceIds: pinned },
      );

    // Ten minutes are worth a whole Place, more than one beyond the run
    // costs; two minutes are worth less.
    expect([...placeIdsOf(routeOf(planRoute(withPlace(600))))].sort()).toEqual([
      ...pinned,
      'place-a',
    ]);
    expect([...placeIdsOf(routeOf(planRoute(withPlace(120))))].sort()).toEqual(pinned);
  });
});

describe('what the planner chooses', () => {
  const liking = {
    members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })],
  };
  const scored = (placeId: string, value: number, kind: string) =>
    placeOf(placeId, { kind, themeScores: [{ themeId: 'theme-a', value }] });

  it('takes the Places the Party likes most when not all of them fit', () => {
    // Two visits of ten minutes and three legs of one fit into 25 minutes; a third does not.
    const problem = problemOf(
      [
        scored('place-1', 100, 'kind-a'),
        scored('place-2', 900, 'kind-b'),
        scored('place-3', 300, 'kind-c'),
        scored('place-4', 800, 'kind-d'),
        scored('place-5', 0, 'kind-e'),
      ],
      { party: liking, timeBudgetSeconds: 1800, bufferSeconds: 300 },
    );

    expect([...placeIdsOf(routeOf(planRoute(problem)))].sort()).toEqual(['place-2', 'place-4']);
  });

  it('fills the time that is left with Places that score nothing', () => {
    const problem = firstVersion(
      problemOf([scored('place-1', 900, 'kind-a'), placeOf('place-2', { kind: 'kind-b' })], {
        party: liking,
        timeBudgetSeconds: HOUR,
      }),
    );

    expect([...placeIdsOf(routeOf(planRoute(problem)))].sort()).toEqual(['place-1', 'place-2']);
  });

  it('leaves out a Place the Party dislikes on balance, which a Dealbreaker would forbid', () => {
    const disliking = {
      members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: -1000 }] })],
    };
    const problem = problemOf(
      [scored('place-disliked', 500, 'kind-a'), placeOf('place-neutral', { kind: 'kind-b' })],
      { party: disliking, timeBudgetSeconds: HOUR },
    );

    expect(placeIdsOf(routeOf(planRoute(problem)))).toEqual(['place-neutral']);
  });

  it('takes a disliked Place rather than no Place at all (RTE-11)', () => {
    const disliking = {
      members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: -1000 }] })],
    };
    const problem = problemOf(
      [scored('place-worse', 900, 'kind-a'), scored('place-disliked', 200, 'kind-b')],
      { party: disliking, timeBudgetSeconds: HOUR },
    );

    expect(placeIdsOf(routeOf(planRoute(problem)))).toEqual(['place-disliked']);
  });

  it('orders the stops so that the walk is short', () => {
    // Five Places along a line, a minute between neighbours; the start at one
    // end and the finish at the other.
    const line = [0, 6, 1, 2, 3, 4, 5];
    const seconds = line.map((from) => line.map((to) => Math.abs(from - to) * 60));
    const problem = firstVersion(
      problemOf(neutralPlaces(5), {
        timeBudgetSeconds: 2 * HOUR,
        travel: { avoidsStairs: false, seconds },
      }),
    );
    const route = routeOf(planRoute(problem));

    expect(placeIdsOf(route)).toEqual(['place-00', 'place-01', 'place-02', 'place-03', 'place-04']);
    expect(route.finishAt).toBe(START_AT + 6 * 60 + 5 * 600);
  });

  it('gives the reasons of a stop from the numbers of its score, the leading theme first', () => {
    const problem = problemOf(
      [
        placeOf('place-1', {
          themeScores: [
            { themeId: 'theme-a', value: 400 },
            { themeId: 'theme-b', value: 900 },
            { themeId: 'theme-c', value: 800 },
            { themeId: 'theme-d', value: 700 },
          ],
        }),
      ],
      {
        party: {
          members: [
            memberOf({
              themeWeights: [
                { themeId: 'theme-a', value: 1000 },
                { themeId: 'theme-b', value: 1000 },
                { themeId: 'theme-c', value: -1000 },
                { themeId: 'theme-d', value: 500 },
              ],
            }),
          ],
        },
      },
    );
    const [stop] = routeOf(planRoute(problem)).stops;

    expect(stop?.type === 'place' && stop.why).toEqual([
      { feature: 'theme', themeId: 'theme-b', contribution: 900_000 },
      { feature: 'theme', themeId: 'theme-a', contribution: 400_000 },
    ]);
  });

  it('warns at a stop with unknown hours inside, and at one closed for a time seen from outside', () => {
    const problem = firstVersion(
      problemOf([
        placeOf('place-inside', { experience: 'inside' }),
        placeOf('place-closed', { status: 'temporarily-closed' }),
        placeOf('place-plain'),
      ]),
    );
    const warnings = new Map(
      routeOf(planRoute(problem)).stops.map((stop) => [
        stop.type === 'place' ? stop.placeId : stop.breakId,
        stop.type === 'place' ? stop.warnings : [],
      ]),
    );

    expect(warnings.get('place-inside')).toEqual(['unknown-hours']);
    expect(warnings.get('place-closed')).toEqual(['temporarily-closed']);
    expect(warnings.get('place-plain')).toEqual([]);
  });
});

describe('the pinned Places', () => {
  const forbidden = [
    placeOf('place-open'),
    placeOf('place-shut', { status: 'permanently-closed' }),
    placeOf('place-bar', { flags: { alcohol: true } }),
  ];
  const sober = { members: [memberOf({ dealbreakers: ['no-alcohol' as const] })] };

  it('says which pinned Place the request itself forbids', () => {
    const problem = problemOf(forbidden, {
      party: sober,
      pinnedPlaceIds: ['place-shut', 'place-open'],
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [{ relax: 'pinned-place', placeId: 'place-shut' }],
    });
  });

  it('offers the one who planned alone to lift the Dealbreaker that forbids the pinned Place, after unpinning it', () => {
    const problem = problemOf(forbidden, {
      party: sober,
      pinnedPlaceIds: ['place-open', 'place-bar'],
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [
        { relax: 'pinned-place', placeId: 'place-bar' },
        { relax: 'dealbreaker', dealbreaker: 'no-alcohol' },
      ],
    });
  });

  it('offers nothing when two pinned Places are forbidden: no single change gives a Route', () => {
    const problem = problemOf(forbidden, {
      party: sober,
      pinnedPlaceIds: ['place-shut', 'place-open', 'place-bar'],
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [],
    });
    // The next answer, after one of them is unpinned, names the other.
    expect(planRoute({ ...problem, pinnedPlaceIds: ['place-open', 'place-shut'] })).toMatchObject({
      relaxations: [{ relax: 'pinned-place', placeId: 'place-shut' }],
    });
  });

  it('finds the one order of three pinned Places that is a Route, where seating them one by one fails', () => {
    const DAY = 24 * HOUR;
    const candidates = [
      placeOf('pin-a'),
      placeOf('pin-b'),
      // Open for one visit only, a quarter of an hour after the start.
      placeOf('pin-c', { hours: known(START_AT + 900, START_AT + 1500) }),
    ];
    // start, finish, a, b, c — a minute apart, but five from b to a, and no
    // path from c to b. Seated one by one, a and b stand as "a, b", the
    // shorter of the two; c then fits nowhere. Only "b, c, a" is a Route.
    const seconds = evenTravel(candidates.length, 60);
    const set = (from: number, to: number, value: number | null) => {
      const row = seconds[from];
      if (row !== undefined) row[to] = value;
    };
    set(3, 2, 300);
    set(4, 3, null);
    const problem = problemOf(candidates, {
      pinnedPlaceIds: ['pin-a', 'pin-b', 'pin-c'],
      timeBudgetSeconds: 2400,
      bufferSeconds: 0,
      travel: { avoidsStairs: false, seconds },
    });
    const route = routeOf(planRoute(problem));

    expect(placeIdsOf(route)).toEqual(['pin-b', 'pin-c', 'pin-a']);
    expect(verifyRoute(problem, route)).toEqual([]);
    expect(planRoute({ ...problem, timeBudgetSeconds: DAY }).outcome).toBe('route');
  });

  it('names every pinned Place when each fits alone and they do not fit together, after the time both take', () => {
    const problem = problemOf([placeOf('pin-a'), placeOf('pin-b'), placeOf('place-c')], {
      pinnedPlaceIds: ['pin-b', 'pin-a'],
      // One visit of ten minutes fits into twenty, two do not: they take 23,
      // and a tenth more with the buffer a longer budget comes back with.
      timeBudgetSeconds: 1200,
      bufferSeconds: 0,
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [
        { relax: 'time-budget', addSeconds: 334 },
        { relax: 'pinned-place', placeId: 'pin-a' },
        { relax: 'pinned-place', placeId: 'pin-b' },
      ],
    });
  });
});

describe('the Break (RTE-5)', () => {
  /** Places enough for any budget here, and Break options of a quarter of an hour. */
  const town = (overrides: Parameters<typeof problemOf>[1] = {}, breaks = ['break-1', 'break-2']) =>
    problemOf(
      [...neutralPlaces(40, 900), ...breaks.map((id) => breakOf(id, { visitSeconds: 900 }))],
      overrides,
    );
  const fiveHours = { timeBudgetSeconds: 5 * HOUR, bufferSeconds: 30 * 60 };
  const twoHours = { timeBudgetSeconds: 2 * HOUR, bufferSeconds: 12 * 60 };

  it('is on the Route when the request asks for one, however short the Outing', () => {
    const problem = town({ ...twoHours, break: { required: true } });
    const route = routeOf(planRoute(problem));

    expect(breakIdsOf(route)).toHaveLength(1);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('is not on a Route that is no longer than the configured length and asks for none', () => {
    const route = routeOf(planRoute(town(twoHours)));

    expect(route.finishAt - route.startAt).toBeLessThanOrEqual(config.breaks.afterSeconds);
    expect(breakIdsOf(route)).toEqual([]);
  });

  it('is on a Route that lasts longer than the configured length, unasked', () => {
    const problem = town(fiveHours);
    const route = routeOf(planRoute(problem));

    expect(route.finishAt - route.startAt).toBeGreaterThan(config.breaks.afterSeconds);
    expect(breakIdsOf(route)).toHaveLength(1);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('lies in the middle third of the Outing, not where it happened to cost least', () => {
    for (const problem of [town(fiveHours), town({ ...twoHours, break: { required: true } })]) {
      const route = routeOf(planRoute(problem));
      const taken = route.stops.find((stop) => stop.type === 'break');
      const middle = taken === undefined ? 0 : (taken.visitStartAt + taken.departAt) / 2;
      const third = (route.finishAt - route.startAt) / 3;

      expect(middle).toBeGreaterThanOrEqual(route.startAt + third);
      expect(middle).toBeLessThanOrEqual(route.finishAt - third);
    }
  });

  it('is reserved time at an option and carries no reason: nothing is recommended there', () => {
    const route = routeOf(planRoute(town(fiveHours)));
    const taken = route.stops.find((stop) => stop.type === 'break');

    expect(Object.keys(taken ?? {}).sort()).toEqual([
      'arriveAt',
      'breakId',
      'departAt',
      'type',
      'visitStartAt',
    ]);
    expect(taken === undefined ? 0 : taken.departAt - taken.visitStartAt).toBe(900);
  });

  it('is on a short Route when the Party would like one, unasked (S1.1-11)', () => {
    const problem = town({ ...twoHours, break: { required: false, wanted: true } });
    const route = routeOf(planRoute(problem));

    expect(route.finishAt - route.startAt).toBeLessThanOrEqual(config.breaks.afterSeconds);
    expect(breakIdsOf(route)).toHaveLength(1);
    expect(placeIdsOf(route).length).toBeGreaterThan(0);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('is left out where the Party would like one and it would leave no Place, and the request is still answered', () => {
    // The one Place and the one Break option are open for the same quarter
    // of an hour and for nothing else: each fits, the two do not.
    const window = known(START_AT + 600, START_AT + 600 + 900);
    const problem = problemOf(
      [
        placeOf('place-1', { visitSeconds: 900, hours: window }),
        breakOf('break-1', { visitSeconds: 900, hours: window }),
      ],
      { ...twoHours, break: { required: false, wanted: true } },
    );
    const route = routeOf(planRoute(problem));

    expect(placeIdsOf(route)).toEqual(['place-1']);
    expect(breakIdsOf(route)).toEqual([]);
    expect(planRoute({ ...problem, break: { required: false } })).toEqual(planRoute(problem));
  });

  it('is left out of a long Route when the problem has no Break option', () => {
    const problem = town(fiveHours, []);
    const route = routeOf(planRoute(problem));

    expect(route.finishAt - route.startAt).toBeGreaterThan(config.breaks.afterSeconds);
    expect(breakIdsOf(route)).toEqual([]);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('is left out of a long Route when no option fits beside the pinned Place', () => {
    // The pinned Place and the only Break option are both open for the same
    // quarter of an hour and for nothing else: each fits, the two do not.
    const window = known(START_AT + HOUR, START_AT + HOUR + 900);
    const problem = problemOf(
      [
        ...neutralPlaces(40, 900),
        placeOf('pin-1', { visitSeconds: 900, hours: window, kind: 'kind-pin' }),
        breakOf('break-1', { visitSeconds: 900, hours: window }),
      ],
      { ...fiveHours, pinnedPlaceIds: ['pin-1'] },
    );
    const route = routeOf(planRoute(problem));

    expect(route.finishAt - route.startAt).toBeGreaterThan(config.breaks.afterSeconds);
    expect(placeIdsOf(route)).toContain('pin-1');
    expect(breakIdsOf(route)).toEqual([]);

    // Asked for, the same Break is what stands in the way — or the pin is.
    expect(planRoute({ ...problem, break: { required: true } })).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [{ relax: 'break' }, { relax: 'pinned-place', placeId: 'pin-1' }],
    });
  });

  it('is what to relax when the request asks for one and no option is open, after the start that would find it open', () => {
    const closed = known(START_AT - 2 * HOUR, START_AT - HOUR);
    const problem = problemOf([placeOf('place-1'), breakOf('break-1', { hours: closed })], {
      break: { required: true },
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      // An hour, the ten minutes of the Break and the minute to it.
      relaxations: [{ relax: 'start-time', shiftSeconds: -4260 }, { relax: 'break' }],
    });
  });

  it('is taken neither at a café the Route visits nor right beside one', () => {
    // A café pinned to the middle of five hours, where a Break may be taken
    // too, and a bakery to take it at instead.
    const middle = known(START_AT + 2 * HOUR + 600, START_AT + 3 * HOUR - 600);
    const cafe = placeOf('cafe', { visitSeconds: 1800, hours: middle, kind: 'kind-cafe' });
    const problemWith = (placeIds: { cafe?: string; bakery?: string }) =>
      firstVersion(
        problemOf(
          [
            ...neutralPlaces(40, 900),
            cafe,
            breakOf('break-cafe', {
              visitSeconds: 900,
              ...(placeIds.cafe && { placeId: placeIds.cafe }),
            }),
            breakOf('break-bakery', {
              visitSeconds: 900,
              ...(placeIds.bakery && { placeId: placeIds.bakery }),
            }),
          ],
          { ...fiveHours, pinnedPlaceIds: ['cafe'] },
        ),
      );
    const besideTheCafe = (route: PlannedRoute): string[] => {
      const at = route.stops.findIndex((stop) => stop.type === 'place' && stop.placeId === 'cafe');
      return [route.stops[at - 1], route.stops[at + 1]].flatMap((stop) =>
        stop?.type === 'break' ? [stop.breakId] : [],
      );
    };

    // Told nothing of where its options are, the planner puts the Break
    // against the café: that is where the middle of the Outing is.
    expect(besideTheCafe(routeOf(planRoute(problemWith({}))))).toHaveLength(1);

    const problem = problemWith({ cafe: 'cafe', bakery: 'bakery' });
    const route = routeOf(planRoute(problem));
    expect(placeIdsOf(route)).toContain('cafe');
    expect(breakIdsOf(route)).toEqual(['break-bakery']);
    expect(besideTheCafe(route)).toEqual([]);
    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('takes the option that costs the Outing less when both lie as near the middle', () => {
    // One Place, so the Break stands before it or after it, and by either
    // option as far from the middle; the far option is three minutes from
    // everything.
    const candidates = [placeOf('place-1'), breakOf('break-far'), breakOf('break-near')];
    const seconds = evenTravel(candidates.length, 60).map((row, from) =>
      row.map((time, to) => (from !== to && (from === 3 || to === 3) ? 180 : time)),
    );
    const problem = problemOf(candidates, {
      break: { required: true },
      travel: { avoidsStairs: false, seconds },
    });

    expect(breakIdsOf(routeOf(planRoute(problem)))).toEqual(['break-near']);
  });
});

describe('the configuration of a problem', () => {
  it('is the one the problem names', () => {
    const problem = problemOf([placeOf('place-1')]);

    expect(problem.versions.plannerConfigId).toBe(config.id);
    expect(planRoute(problem).outcome).toBe('route');
  });

  it('is refused when its identifier names none', () => {
    const problem = problemOf([placeOf('place-1')]);
    const naming = (plannerConfigId: string): PlanningProblem => ({
      ...problem,
      versions: { ...problem.versions, plannerConfigId },
    });

    expect(() => planRoute(naming('planner-0'))).toThrow(UnknownPlannerConfigError);
    expect(() => planRoute(naming('planner-0'))).toThrow('planner-0');
    try {
      planRoute(naming('no-such-version'));
      expect.unreachable('An unknown configuration was planned with.');
    } catch (error) {
      expect(error).toBeInstanceOf(UnknownPlannerConfigError);
      expect((error as UnknownPlannerConfigError).plannerConfigId).toBe('no-such-version');
    }
  });

  it('is part of what a Route is a function of: every generated problem of the contract is refused', () => {
    // The generator of `contracts` names configurations that do not exist; a
    // suite that plans its problems has to name one that does.
    fc.assert(
      fc.property(planningProblemArbitrary(), (problem) => {
        expect(() => planRoute(problem)).toThrow(UnknownPlannerConfigError);
      }),
      { numRuns: 50 },
    );
  });
});
