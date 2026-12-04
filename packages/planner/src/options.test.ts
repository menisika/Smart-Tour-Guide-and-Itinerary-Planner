import {
  FIRST_OPTIONS,
  latestFinishAt,
  type PlannedRoute,
  type PlanningAnswer,
  planningAnswerSchema,
  planningOptionsSchema,
  type PlanningProblem,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { isStubOf } from './option.ts';
import { planFirstOptions, planRoute } from './plan-route.ts';
import { preselectCandidates } from './preselect.ts';
import { profiledProblem, profileOf } from './profile.ts';
import {
  FIRST_CONFIG_ID,
  largeProblem,
  memberOf,
  placeOf,
  problemOf,
  reordered,
  shuffledOrder,
  townProblem,
  withConfig,
  withCurrentConfig,
} from './testing/problems.ts';

const config = currentPlannerConfig;
const HOUR = 3600;

/** Generated problems of up to two dozen candidates: enough for a second and a third option. */
const problems = planningProblemArbitrary({ maxCandidates: 24 }).map(withCurrentConfig);
const townProblems = fc.integer({ min: 0, max: 0x7fffffff }).map(townProblem);

const asking = (problem: PlanningProblem, optionNumber: number): PlanningProblem => ({
  ...problem,
  optionNumber,
});

function routeOf(answer: PlanningAnswer): PlannedRoute {
  if (answer.outcome !== 'route') throw new Error(`No Route: ${JSON.stringify(answer)}`);
  return answer.route;
}

const placeIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

/** The Places of a Route the planner chose itself, counted here from the Route and the request alone. */
const freeOf = (problem: PlanningProblem, route: PlannedRoute): string[] =>
  placeIdsOf(route).filter((placeId) => !problem.pinnedPlaceIds.includes(placeId));

/**
 * What two options of a request share, in per cent of the free Places of the
 * shorter one; more than a hundred when one of them chose no Place itself.
 */
function sharedPercent(problem: PlanningProblem, a: PlannedRoute, b: PlannedRoute): number {
  const freeA = freeOf(problem, a);
  const freeB = freeOf(problem, b);
  const shorter = Math.min(freeA.length, freeB.length);
  if (shorter === 0) return 101;
  return (freeA.filter((placeId) => freeB.includes(placeId)).length * 100) / shorter;
}

/** The first options of a problem; none when nothing fits. */
function firstRoutes(problem: PlanningProblem): readonly PlannedRoute[] {
  const answer = planFirstOptions(problem);
  return answer.outcome === 'options' ? answer.routes : [];
}

/** Thirty Places of six kinds a minute apart, each liked for one of three themes and viewed more or less. */
function district(overrides: Parameters<typeof problemOf>[1] = {}): PlanningProblem {
  const places = Array.from({ length: 30 }, (_, index) =>
    placeOf(`place-${String(index).padStart(2, '0')}`, {
      kind: `kind-${index % 6}`,
      visitSeconds: 900,
      themeScores: [{ themeId: `theme-${index % 3}`, value: 400 + ((index * 37) % 500) }],
      // Every other Place is looked up, the later ones more.
      popularity: index % 2 === 0 ? 1000 * index : 0,
    }),
  );

  return problemOf(places, {
    party: {
      members: [
        memberOf({
          themeWeights: [
            { themeId: 'theme-0', value: 1000 },
            { themeId: 'theme-1', value: 600 },
          ],
        }),
      ],
    },
    timeBudgetSeconds: 2 * HOUR,
    bufferSeconds: 12 * 60,
    ...overrides,
  });
}

describe('the options of one request (RTE-7)', () => {
  it('are pairwise different by the configured threshold, or fewer, and every one is accepted by the verifier', () => {
    const counts = [0, 0, 0, 0];

    const check = (problem: PlanningProblem): void => {
      const answer = planFirstOptions(problem);
      expect(planningOptionsSchema.parse(answer)).toEqual(answer);
      if (answer.outcome !== 'options') {
        counts[0] = (counts[0] ?? 0) + 1;
        return;
      }
      counts[answer.routes.length] = (counts[answer.routes.length] ?? 0) + 1;

      answer.routes.forEach((route, number) => {
        expect(verifyRoute(problem, route)).toEqual([]);
        expect(freeOf(problem, route).length + problem.pinnedPlaceIds.length).toBeGreaterThan(0);

        for (const earlier of answer.routes.slice(0, number)) {
          expect(sharedPercent(problem, earlier, route)).toBeLessThanOrEqual(
            config.options.maxSharedPercent,
          );
        }
      });
    };

    fc.assert(fc.property(problems, check), { numRuns: 1000 });
    fc.assert(fc.property(townProblems, check), { numRuns: 200 });

    // Nothing fits, one option, two, three: each happens, so each is tested.
    expect(counts.every((count) => count > 50)).toBe(true);
  }, 240_000);

  it('are the Routes the option numbers give, one by one', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const answer = planFirstOptions(problem);
        const first = planRoute(asking(problem, 0));

        if (answer.outcome === 'infeasible') {
          expect(first).toEqual(answer);
          return;
        }
        for (let number = 0; number < FIRST_OPTIONS; number += 1) {
          const route = answer.routes[number];
          expect(planRoute(asking(problem, number))).toEqual(
            route === undefined ? { outcome: 'no-further-option' } : { outcome: 'route', route },
          );
        }
      }),
      { numRuns: 300 },
    );
  }, 120_000);

  it('do not depend on the option number the problem happens to carry', () => {
    const problem = district();

    expect(planFirstOptions(asking(problem, 7))).toEqual(planFirstOptions(problem));
  });

  it('are three in a district of thirty Places, each with the character of its profile', () => {
    const problem = district();
    const routes = firstRoutes(problem);

    expect(routes.map((route) => route.optionNumber)).toEqual([0, 1, 2]);
    expect(routes.map((route) => route.character)).toEqual(['classic', 'unusual', 'relaxed']);
    expect(routes.map((route) => route.character)).toEqual(
      config.options.profiles.map((profile) => profile.character),
    );
  });

  it('are fewer rather than the same Route twice: one where every Place is on the first (planner-1)', () => {
    const problem = withConfig(
      problemOf([placeOf('place-a'), placeOf('place-b')]),
      FIRST_CONFIG_ID,
    );
    const answer = planFirstOptions(problem);

    expect(
      answer.outcome === 'options' && answer.routes.map((route) => [...placeIdsOf(route)].sort()),
    ).toEqual([['place-a', 'place-b']]);
    expect(planRoute(asking(problem, 1))).toEqual({ outcome: 'no-further-option' });
  });

  it('share what the threshold lets them: the best Place of the first option stays on the second', () => {
    // Two Places fit into the time, of five that score from the best down.
    const places = ['a', 'b', 'c', 'd', 'e'].map((name, index) =>
      placeOf(`place-${name}`, {
        kind: `kind-${name}`,
        themeScores: [{ themeId: 'theme-a', value: 900 - index * 100 }],
      }),
    );
    const problem = problemOf(places, {
      party: { members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })] },
      timeBudgetSeconds: 1800,
      bufferSeconds: 300,
    });

    expect(firstRoutes(problem).map((route) => [...placeIdsOf(route)].sort())).toEqual([
      ['place-a', 'place-b'],
      // One of the two may stay, and the better one does.
      ['place-a', 'place-c'],
      // The relaxed option has time for one Place. Alone, the Place the
      // others share would be all of it, so it takes the best of the rest.
      ['place-d'],
    ]);
  });

  it('hold every pinned Place, and do not count it as shared', () => {
    const pinned = ['place-04', 'place-11'];
    const problem = district({ pinnedPlaceIds: pinned });
    const routes = firstRoutes(problem);

    expect(routes).toHaveLength(3);
    for (const route of routes) {
      expect(placeIdsOf(route)).toEqual(expect.arrayContaining(pinned));
      expect(verifyRoute(problem, route)).toEqual([]);
    }
  });

  it('are one where the pinned Places are all there is time for', () => {
    const problem = district({
      pinnedPlaceIds: ['place-04', 'place-11'],
      // Two visits of a quarter of an hour and three legs of a minute.
      timeBudgetSeconds: 2100,
      bufferSeconds: 0,
    });

    expect(firstRoutes(problem).map((route) => [...placeIdsOf(route)].sort())).toEqual([
      ['place-04', 'place-11'],
    ]);
  });
});

describe('the first option and the ones after it (S1.1-11)', () => {
  const placesOf = (route: PlannedRoute) => placeIdsOf(route).length;

  it('leave each other Places: the first takes at most the configured share of the free Places the search works on', () => {
    let bound = 0;
    const check = (problem: PlanningProblem): void => {
      const answer = planRoute(asking(problem, 0));
      if (answer.outcome !== 'route') return;
      const planned = profiledProblem(problem, profileOf(config, 0), false);
      const free = preselectCandidates(planned, config).places.filter(
        (entry) => !entry.pinned,
      ).length;
      const most = Math.max(1, Math.trunc((free * config.options.firstMaxSharePercent) / 100));

      expect(freeOf(problem, answer.route).length).toBeLessThanOrEqual(most);
      if (freeOf(problem, answer.route).length === most && most < free) bound += 1;
    };

    fc.assert(fc.property(problems, check), { numRuns: 500 });
    fc.assert(fc.property(townProblems, check), { numRuns: 100 });
    // The share is what holds the first option back, in some of them.
    expect(bound).toBeGreaterThan(20);
  }, 120_000);

  it('offer no stub of the first: every option after it has half its Places and half its time at least', () => {
    let after = 0;
    const check = (problem: PlanningProblem): void => {
      const [first, ...rest] = firstRoutes(problem);
      if (first === undefined) return;
      for (const route of rest) {
        after += 1;
        expect(isStubOf(config, route, first)).toBe(false);
        expect(placesOf(route) * 100).toBeGreaterThanOrEqual(
          config.options.minPercentOfFirst * placesOf(first),
        );
        expect((route.finishAt - route.startAt) * 100).toBeGreaterThanOrEqual(
          config.options.minPercentOfFirst * (first.finishAt - first.startAt),
        );
      }
    };

    fc.assert(fc.property(problems, check), { numRuns: 500 });
    fc.assert(fc.property(townProblems, check), { numRuns: 100 });
    expect(after).toBeGreaterThan(150);
  }, 240_000);

  it('tells a stub by its Places or by its time', () => {
    const route = (places: number, minutes: number): PlannedRoute => ({
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 1,
      character: 'unusual',
      startAt: 0,
      stops: Array.from({ length: places }, (_, index) => ({
        type: 'place' as const,
        placeId: `place-${index}`,
        arriveAt: 0,
        visitStartAt: 0,
        departAt: 0,
        warnings: [],
        why: [{ feature: 'on-the-way' as const }],
      })),
      legs: Array.from({ length: places + 1 }, () => ({ travelSeconds: 0 })),
      finishAt: minutes * 60,
    });
    const first = route(6, 180);

    expect(isStubOf(config, route(3, 90), first)).toBe(false);
    expect(isStubOf(config, route(2, 180), first)).toBe(true);
    expect(isStubOf(config, route(6, 89), first)).toBe(true);
  });

  it('give the next options Places of their own in a district: the first holds no more than half of those it could choose', () => {
    const problem = district();
    const [first, second, third] = firstRoutes(problem);
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('Three options expected.');
    }

    for (const later of [second, third]) {
      expect(sharedPercent(problem, first, later)).toBeLessThanOrEqual(
        config.options.maxSharedPercent,
      );
      expect(isStubOf(config, later, first)).toBe(false);
    }
  });
});

describe('the character of an option', () => {
  const viewsOf = (problem: PlanningProblem, route: PlannedRoute): number => {
    const views = new Map(
      problem.candidates.flatMap((candidate) =>
        candidate.type === 'place' ? [[candidate.placeId, candidate.popularity] as const] : [],
      ),
    );
    return placeIdsOf(route).reduce((sum, placeId) => sum + (views.get(placeId) ?? 0), 0);
  };

  it('is classic for the Route that leans to the most viewed Places, and unusual for the one that leans away', () => {
    let classicViews = 0;
    let unusualViews = 0;
    for (let seed = 0; seed < 40; seed += 1) {
      const problem = townProblem(seed);
      const routes = firstRoutes(problem);
      const classic = routes.find((route) => route.character === 'classic');
      const unusual = routes.find((route) => route.character === 'unusual');
      if (classic === undefined || unusual === undefined) continue;

      classicViews += viewsOf(problem, classic) / placeIdsOf(classic).length;
      unusualViews += viewsOf(problem, unusual) / placeIdsOf(unusual).length;
    }

    expect(classicViews).toBeGreaterThan(unusualViews);
  }, 60_000);

  it('says "popular" only on a classic Route and "off the beaten path" never on one, whatever the request sets', () => {
    for (const unusualPercent of [0, 50, 100]) {
      for (const route of firstRoutes(district({ unusualPercent }))) {
        const features = route.stops.flatMap((stop) =>
          stop.type === 'place' ? stop.why.map((reason) => reason.feature) : [],
        );

        if (route.character === 'classic') {
          expect(features).not.toContain('off-the-beaten-path');
        }
        if (route.character === 'unusual') expect(features).not.toContain('popular');
      }
    }
  });

  it('is relaxed for the Route that takes three quarters of the time and holds fewer stops', () => {
    const problem = district();
    const [classic, , relaxed] = firstRoutes(problem);
    if (classic === undefined || relaxed === undefined) throw new Error('Three options expected.');

    const usable = latestFinishAt(problem) - problem.startAt;
    expect(relaxed.finishAt - relaxed.startAt).toBeLessThanOrEqual((usable * 3) / 4);
    expect(classic.finishAt - classic.startAt).toBeGreaterThan((usable * 3) / 4);
    expect(relaxed.stops.length).toBeLessThan(classic.stops.length);
  });

  it('is relaxed in the whole time where the pinned Places do not fit into less', () => {
    // Four pinned visits of a quarter of an hour take 65 minutes of the 72
    // there are; three quarters of them are 54.
    const pinned = ['place-01', 'place-02', 'place-03', 'place-04'];
    const problem = district({
      pinnedPlaceIds: pinned,
      timeBudgetSeconds: 80 * 60,
      bufferSeconds: 8 * 60,
    });
    const first = routeOf(planRoute(problem));

    expect([...placeIdsOf(first)].sort()).toEqual(pinned);
    // And nothing else fits beside them, so no other option is told apart.
    expect(planRoute(asking(problem, 2))).toEqual({ outcome: 'no-further-option' });

    // With a fifth Place to choose, the relaxed option is planned in the whole time.
    const roomy = { ...problem, timeBudgetSeconds: 100 * 60, bufferSeconds: 10 * 60 };
    const relaxed = routeOf(planRoute(asking(roomy, 2)));
    expect(relaxed.character).toBe('relaxed');
    expect(placeIdsOf(relaxed)).toEqual(expect.arrayContaining(pinned));
    expect(relaxed.finishAt - relaxed.startAt).toBeGreaterThan((90 * 60 * 3) / 4);
    expect(verifyRoute(roomy, relaxed)).toEqual([]);
  });

  it('follows the profiles in turn for the numbers beyond the first three', () => {
    const problem = district();

    for (let number = 3; number < 6; number += 1) {
      const route = routeOf(planRoute(asking(problem, number)));
      expect(route.optionNumber).toBe(number);
      expect(route.character).toBe(config.options.profiles[number % 3]?.character);
    }
  });
});

describe('"another option" (RTE-8)', () => {
  it('is the option number: the same number gives the same Route on every repetition, however the candidates are listed', () => {
    fc.assert(
      fc.property(problems, fc.integer({ min: 0, max: 8 }), fc.nat(), (problem, number, seed) => {
        const asked = asking(problem, number);
        const first = JSON.stringify(planRoute(asked));

        for (let repetition = 1; repetition < 5; repetition += 1) {
          expect(JSON.stringify(planRoute(asked))).toBe(first);
        }
        const shuffled = reordered(asked, shuffledOrder(asked.candidates.length, seed));
        expect(JSON.stringify(planRoute(shuffled))).toBe(first);
      }),
      { numRuns: 300 },
    );
  }, 240_000);

  it('gives the same Route for the same number in a town, ten times over', () => {
    fc.assert(
      fc.property(townProblems, fc.integer({ min: 1, max: 5 }), (problem, number) => {
        const asked = asking(problem, number);
        const first = JSON.stringify(planRoute(asked));

        for (let repetition = 1; repetition < 10; repetition += 1) {
          expect(JSON.stringify(planRoute(asked))).toBe(first);
        }
      }),
      { numRuns: 30 },
    );
  }, 240_000);

  it('differs from every option with a lower number, and is accepted by the verifier', () => {
    const problem = district();
    const routes = [0, 1, 2, 3, 4, 5].map((number) => routeOf(planRoute(asking(problem, number))));

    routes.forEach((route, number) => {
      expect(verifyRoute(problem, route)).toEqual([]);
      for (const earlier of routes.slice(0, number)) {
        expect(sharedPercent(problem, earlier, route)).toBeLessThanOrEqual(
          config.options.maxSharedPercent,
        );
      }
    });
  });

  it('runs out: after a number that has no Route, no number has one', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const outcomes = [0, 1, 2, 3, 4, 5, 6].map(
          (number) => planRoute(asking(problem, number)).outcome,
        );
        const first = outcomes[0];

        if (first === 'infeasible') {
          // Nothing fits, whichever option is asked for.
          expect(new Set(outcomes)).toEqual(new Set(['infeasible']));
          return;
        }
        expect(first).toBe('route');
        const ended = outcomes.indexOf('no-further-option');
        if (ended === -1) return;
        expect(outcomes.slice(0, ended).every((outcome) => outcome === 'route')).toBe(true);
        expect(outcomes.slice(ended).every((outcome) => outcome === 'no-further-option')).toBe(
          true,
        );
      }),
      { numRuns: 200 },
    );
  }, 240_000);

  it('answers in the shape of the contract, whatever number is asked for', () => {
    fc.assert(
      fc.property(townProblems, fc.integer({ min: 0, max: 20 }), (problem, number) => {
        const asked = asking(problem, number);
        const answer = planRoute(asked);

        expect(planningAnswerSchema.parse(answer)).toEqual(answer);
        if (answer.outcome === 'route') {
          expect(answer.route.optionNumber).toBe(number);
          expect(verifyRoute(asked, answer.route)).toEqual([]);
        }
      }),
      { numRuns: 60 },
    );
  }, 240_000);

  it('has an end: no number beyond the limit of the configuration is planned', () => {
    const problem = largeProblem(3, 709);

    expect(planRoute(asking(problem, config.options.limit - 1)).outcome).toBe('route');
    expect(planRoute(asking(problem, config.options.limit))).toEqual({
      outcome: 'no-further-option',
    });
    expect(planRoute(asking(problem, Number.MAX_SAFE_INTEGER))).toEqual({
      outcome: 'no-further-option',
    });
  }, 120_000);

  it('gives three options on a problem of the measured size, each accepted by the verifier', () => {
    const problem = largeProblem(1, 709);
    const routes = firstRoutes(problem);

    expect(routes).toHaveLength(3);
    for (const route of routes) expect(verifyRoute(problem, route)).toEqual([]);
  }, 120_000);
});
