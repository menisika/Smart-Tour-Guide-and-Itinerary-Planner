import {
  type PlannedRoute,
  type PlanningProblem,
  reducedProblem,
  stopRefOf,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { exclusionRule } from '../exclude.ts';
import { planRoute } from '../plan-route.ts';
import { breakOf, placeOf, problemOf, START_AT, withCurrentConfig } from '../testing/problems.ts';
import { applyLocalEdit, type EditOutcome, insertStop } from './edit.ts';
import { retimedRoute } from './retime.ts';
import { chooseSpares, similarPlaces } from './similar.ts';

/** A planned Route of a generated problem, where it has one with at least `places` Places. */
function plannedWith(problem: PlanningProblem, places: number): PlannedRoute | null {
  const answer = planRoute(problem);
  if (answer.outcome !== 'route') return null;
  const count = answer.route.stops.filter((stop) => stop.type === 'place').length;
  return count >= places ? answer.route : null;
}

const problems = planningProblemArbitrary().map(withCurrentConfig);

function applied(outcome: EditOutcome): Extract<EditOutcome, { applied: true }> {
  if (!outcome.applied) throw new Error(`The edit was refused: ${outcome.refusal}.`);
  return outcome;
}

/** Three Places a minute apart, ten minutes each; the Route visits A and B. */
function threePlaces(overrides: Partial<PlanningProblem> = {}): {
  problem: PlanningProblem;
  route: PlannedRoute;
} {
  const problem = problemOf([placeOf('A'), placeOf('B'), placeOf('C')], overrides);
  const route = retimedRoute(
    problem,
    [
      { type: 'place', placeId: 'A' },
      { type: 'place', placeId: 'B' },
    ],
    {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 0,
      character: 'classic',
      startAt: START_AT,
      stops: [],
      legs: [{ travelSeconds: 0 }],
      finishAt: START_AT,
    },
    'planner',
  );
  return { problem, route };
}

describe('re-timing a Route', () => {
  it('gives back the very Route the planner made, for every generated problem', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const route = plannedWith(problem, 1);
        if (route === null) return;
        expect(retimedRoute(problem, route.stops.map(stopRefOf), route, route.origin)).toEqual(
          route,
        );
      }),
      { numRuns: 150 },
    );
  });
});

describe('removing a stop', () => {
  it('Removing a stop from a verified Route always yields a verified Route that is not longer', () => {
    fc.assert(
      fc.property(problems, fc.nat(), (problem, pick) => {
        const route = plannedWith(problem, 2);
        if (route === null) return;
        expect(verifyRoute(problem, route)).toEqual([]);
        const places = route.stops.filter((stop) => stop.type === 'place');
        const removed = places[pick % places.length];
        if (removed === undefined) return;

        const outcome = applied(
          applyLocalEdit(problem, route, { op: 'remove', stop: stopRefOf(removed) }, verifyRoute),
        );

        expect(outcome.violations).toEqual([]);
        expect(verifyRoute(outcome.problem, outcome.route)).toEqual([]);
        expect(outcome.route.finishAt).toBeLessThanOrEqual(route.finishAt);
        expect(outcome.route.stops).toHaveLength(route.stops.length - 1);
        expect(outcome.route.origin).toBe('edited');
      }),
      { numRuns: 200 },
    );
  });

  it('takes the pin off a pinned Place it removes', () => {
    const { problem, route } = threePlaces({ pinnedPlaceIds: ['A'] });
    const outcome = applied(
      applyLocalEdit(
        problem,
        route,
        { op: 'remove', stop: { type: 'place', placeId: 'A' } },
        verifyRoute,
      ),
    );
    expect(outcome.problem.pinnedPlaceIds).toEqual([]);
    expect(outcome.violations).toEqual([]);
  });

  it('refuses to take off the only Place of the Route', () => {
    const problem = problemOf([placeOf('A')]);
    const { route } = threePlaces();
    const single = retimedRoute(problem, [{ type: 'place', placeId: 'A' }], route, 'planner');
    expect(
      applyLocalEdit(
        problem,
        single,
        { op: 'remove', stop: { type: 'place', placeId: 'A' } },
        verifyRoute,
      ),
    ).toEqual({ applied: false, refusal: 'last-place' });
  });

  it('lists the missing Break when the Break the request asks for is removed', () => {
    const problem = problemOf([placeOf('A'), placeOf('B'), breakOf('cafe')], {
      break: { required: true },
    });
    const { route: base } = threePlaces();
    const route = retimedRoute(
      problem,
      [
        { type: 'place', placeId: 'A' },
        { type: 'break', breakId: 'cafe' },
      ],
      base,
      'planner',
    );
    const outcome = applied(
      applyLocalEdit(
        problem,
        route,
        { op: 'remove', stop: { type: 'break', breakId: 'cafe' } },
        verifyRoute,
      ),
    );
    expect(outcome.violations.map((violation) => violation.code)).toEqual(['break-missing']);
    expect(outcome.route.origin).toBe('edited');
  });
});

describe('adding a stop', () => {
  it("Adding a stop that breaks the budget lists exactly the 'over budget' violation with its size", () => {
    // A and B take three legs of a minute and two visits of ten minutes: 1380 s.
    // With C, four legs and three visits: 2040 s. The budget leaves 1480 s
    // before the buffer, so the Route is over by 560 s.
    const { problem, route } = threePlaces({ timeBudgetSeconds: 1480 + 600, bufferSeconds: 600 });
    expect(verifyRoute(problem, route)).toEqual([]);

    const outcome = applied(
      insertStop(problem, route, { type: 'place', placeId: 'C' }, 1, verifyRoute),
    );

    expect(outcome.violations).toEqual([
      {
        code: 'over-time-budget',
        stopIndex: null,
        candidateId: null,
        seconds: 560,
        dealbreaker: null,
      },
    ]);
    expect(outcome.route.origin).toBe('edited');
    expect(outcome.route.stops.map(stopRefOf)).toEqual([
      { type: 'place', placeId: 'A' },
      { type: 'place', placeId: 'C' },
      { type: 'place', placeId: 'B' },
    ]);
  });

  it('refuses a Place that is already on the Route, or a place beyond the stops', () => {
    const { problem, route } = threePlaces();
    expect(insertStop(problem, route, { type: 'place', placeId: 'A' }, 0, verifyRoute)).toEqual({
      applied: false,
      refusal: 'not-a-spare',
    });
    expect(insertStop(problem, route, { type: 'place', placeId: 'C' }, 3, verifyRoute)).toEqual({
      applied: false,
      refusal: 'index-out-of-range',
    });
  });
});

describe('moving a stop', () => {
  it('puts the stop at its new place and re-times the Route', () => {
    const { problem, route } = threePlaces();
    const outcome = applied(
      applyLocalEdit(
        problem,
        route,
        { op: 'move', stop: { type: 'place', placeId: 'B' }, toIndex: 0 },
        verifyRoute,
      ),
    );
    expect(outcome.route.stops.map(stopRefOf)).toEqual([
      { type: 'place', placeId: 'B' },
      { type: 'place', placeId: 'A' },
    ]);
    expect(outcome.route.stops[0]?.arriveAt).toBe(START_AT + 60);
    expect(outcome.route.origin).toBe('edited');
  });

  it('lists a visit that misses the hours with its size', () => {
    // A is open only for its ten minutes from the moment the Route first reaches it.
    const opensAt = START_AT + 60;
    const closesAt = opensAt + 600;
    const problem = problemOf([
      placeOf('A', { hours: { confidence: 'known', intervals: [{ opensAt, closesAt }] } }),
      placeOf('B'),
    ]);
    const { route: base } = threePlaces();
    const route = retimedRoute(
      problem,
      [
        { type: 'place', placeId: 'A' },
        { type: 'place', placeId: 'B' },
      ],
      base,
      'planner',
    );
    expect(verifyRoute(problem, route)).toEqual([]);

    const outcome = applied(
      applyLocalEdit(
        problem,
        route,
        { op: 'move', stop: { type: 'place', placeId: 'A' }, toIndex: 1 },
        verifyRoute,
      ),
    );
    // A is now reached after B, at 720 s, and the visit ends 660 s after A closes.
    expect(outcome.violations).toEqual([
      {
        code: 'outside-opening-hours',
        stopIndex: 1,
        candidateId: 'A',
        seconds: START_AT + 720 + 600 - closesAt,
        dealbreaker: null,
      },
    ]);
    expect(outcome.route.origin).toBe('edited');
  });

  it('refuses a move that changes nothing or goes beyond the stops', () => {
    const { problem, route } = threePlaces();
    const stop = { type: 'place', placeId: 'A' } as const;
    expect(applyLocalEdit(problem, route, { op: 'move', stop, toIndex: 0 }, verifyRoute)).toEqual({
      applied: false,
      refusal: 'no-change',
    });
    expect(applyLocalEdit(problem, route, { op: 'move', stop, toIndex: 2 }, verifyRoute)).toEqual({
      applied: false,
      refusal: 'index-out-of-range',
    });
  });
});

describe('pinning a Place', () => {
  it('pins and unpins a stop and leaves who made the Route as it was', () => {
    const { problem, route } = threePlaces();
    const pinned = applied(
      applyLocalEdit(problem, route, { op: 'pin', placeId: 'B' }, verifyRoute),
    );
    expect(pinned.problem.pinnedPlaceIds).toEqual(['B']);
    expect(pinned.route.origin).toBe('planner');
    expect(pinned.route.stops[1]).toMatchObject({ why: [{ feature: 'pinned' }] });

    const unpinned = applied(
      applyLocalEdit(pinned.problem, pinned.route, { op: 'unpin', placeId: 'B' }, verifyRoute),
    );
    expect(unpinned.problem.pinnedPlaceIds).toEqual([]);
    expect(unpinned.route).toEqual(route);
  });

  it('refuses to pin a Place that is not a stop, or twice', () => {
    const { problem, route } = threePlaces({ pinnedPlaceIds: ['A'] });
    expect(applyLocalEdit(problem, route, { op: 'pin', placeId: 'C' }, verifyRoute)).toEqual({
      applied: false,
      refusal: 'stop-not-on-route',
    });
    expect(applyLocalEdit(problem, route, { op: 'pin', placeId: 'A' }, verifyRoute)).toEqual({
      applied: false,
      refusal: 'already-pinned',
    });
    expect(applyLocalEdit(problem, route, { op: 'unpin', placeId: 'B' }, verifyRoute)).toEqual({
      applied: false,
      refusal: 'not-pinned',
    });
  });
});

describe('replacing a Place', () => {
  it('puts the spare Place where the Place was and drops the pin of the one replaced', () => {
    const { problem, route } = threePlaces({ pinnedPlaceIds: ['A'] });
    const outcome = applied(
      applyLocalEdit(
        problem,
        route,
        { op: 'replace', placeId: 'A', withPlaceId: 'C' },
        verifyRoute,
      ),
    );
    expect(outcome.route.stops.map(stopRefOf)).toEqual([
      { type: 'place', placeId: 'C' },
      { type: 'place', placeId: 'B' },
    ]);
    expect(outcome.problem.pinnedPlaceIds).toEqual([]);
    expect(outcome.violations).toEqual([]);
  });

  it('refuses a Place that is no spare', () => {
    const { problem, route } = threePlaces();
    expect(
      applyLocalEdit(
        problem,
        route,
        { op: 'replace', placeId: 'A', withPlaceId: 'B' },
        verifyRoute,
      ),
    ).toEqual({ applied: false, refusal: 'not-a-spare' });
    expect(
      applyLocalEdit(
        problem,
        route,
        { op: 'replace', placeId: 'A', withPlaceId: 'Z' },
        verifyRoute,
      ),
    ).toEqual({ applied: false, refusal: 'not-a-spare' });
  });

  it('replace with similar never offers a closed Place or a Place that would make the Route infeasible', () => {
    fc.assert(
      fc.property(problems, (problem) => {
        const route = plannedWith(problem, 1);
        if (route === null) return;
        const excluded = exclusionRule(problem);
        const onRoute = new Set(
          route.stops.map((stop) => stopRefOf(stop)).map((ref) => JSON.stringify(ref)),
        );

        for (const stop of route.stops) {
          if (stop.type !== 'place') continue;
          for (const placeId of similarPlaces(problem, route, stop.placeId, verifyRoute, 5)) {
            const candidate = problem.candidates.find(
              (item) => item.type === 'place' && item.placeId === placeId,
            );
            expect(candidate?.type).toBe('place');
            if (candidate?.type !== 'place') continue;
            expect(candidate.status).toBe('open');
            expect(excluded(candidate)).toEqual([]);
            expect(onRoute.has(JSON.stringify({ type: 'place', placeId }))).toBe(false);
            const outcome = applied(
              applyLocalEdit(
                problem,
                route,
                { op: 'replace', placeId: stop.placeId, withPlaceId: placeId },
                verifyRoute,
              ),
            );
            expect(outcome.violations).toEqual([]);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('ranks Places of the same kind first, then by their themes', () => {
    const problem = problemOf([
      placeOf('A', { kind: 'kind-a', themeScores: [{ themeId: 'theme-1', value: 800 }] }),
      placeOf('B'),
      placeOf('other-kind', { kind: 'kind-b', themeScores: [{ themeId: 'theme-1', value: 800 }] }),
      placeOf('far-theme', { kind: 'kind-a', themeScores: [{ themeId: 'theme-2', value: 900 }] }),
      placeOf('near-theme', { kind: 'kind-a', themeScores: [{ themeId: 'theme-1', value: 700 }] }),
      placeOf('closed', { kind: 'kind-a', status: 'permanently-closed' }),
    ]);
    const { route: base } = threePlaces();
    const route = retimedRoute(
      problem,
      [
        { type: 'place', placeId: 'A' },
        { type: 'place', placeId: 'B' },
      ],
      base,
      'planner',
    );
    expect(similarPlaces(problem, route, 'A', verifyRoute, 10)).toEqual([
      'near-theme',
      'far-theme',
      'other-kind',
    ]);
    expect(similarPlaces(problem, route, 'A', verifyRoute, 1)).toEqual(['near-theme']);
  });
});

describe('the ground of a Route', () => {
  it('gives the same edits over the problem reduced to the stops and the spare Places', () => {
    fc.assert(
      fc.property(problems, fc.nat(), (problem, pick) => {
        const route = plannedWith(problem, 2);
        if (route === null) return;
        const spares = chooseSpares(problem, route, 2, verifyRoute);
        const ground = reducedProblem(problem, [
          ...route.stops.map(stopRefOf),
          ...spares.map((placeId) => ({ type: 'place' as const, placeId })),
        ]);
        expect(verifyRoute(ground, route)).toEqual([]);

        const places = route.stops.filter((stop) => stop.type === 'place');
        const removed = places[pick % places.length];
        if (removed === undefined) return;
        const edit = { op: 'remove', stop: stopRefOf(removed) } as const;
        const full = applied(applyLocalEdit(problem, route, edit, verifyRoute));
        const reduced = applied(applyLocalEdit(ground, route, edit, verifyRoute));
        expect(reduced.route).toEqual(full.route);
        expect(reduced.violations).toEqual(full.violations);

        for (const placeId of spares) {
          expect(
            route.stops.some((stop) => stop.type === 'place' && stop.placeId === placeId),
          ).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });
});
