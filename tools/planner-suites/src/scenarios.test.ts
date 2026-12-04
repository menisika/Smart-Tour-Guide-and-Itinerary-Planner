import {
  candidateNode,
  FINISH_NODE,
  latestFinishAt,
  partyPacePercent,
  type PlannedRoute,
  type PlanningProblem,
  planningProblemSchema,
  secondsAtPace,
  START_NODE,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';
import { describe, expect, it } from 'vitest';

import { ACCEPTANCE_CASES, ACCEPTANCE_SEED } from './acceptance.ts';
import { mixedScenarios, sampleCases, type Scenario, type SuiteCase } from './scenarios.ts';
import { fitsAlone, placesThatFitAlone, routesThrough } from './witness.ts';

/**
 * The scenarios say what their problems make true. These tests hold each to
 * it without the planner: by the numbers of the problem, and by the verifier
 * judging Routes written out by hand.
 */
const SEED = 20_261_204;
const PER_SCENARIO = 80;

const casesOf = (scenario: Scenario): SuiteCase[] => sampleCases(SEED, PER_SCENARIO, scenario);

function placesOf(problem: PlanningProblem) {
  return problem.candidates.flatMap((candidate) => (candidate.type === 'place' ? [candidate] : []));
}

/** The seconds the Party has from the start to the last instant it may reach the finish. */
function available(problem: PlanningProblem): number {
  return latestFinishAt(problem) - problem.startAt;
}

/** The walk from the start to the finish as the Party takes it; `null` without a path. */
function walk(problem: PlanningProblem): number | null {
  const direct = problem.travel.seconds[START_NODE]?.[FINISH_NODE] ?? null;
  return direct === null ? null : secondsAtPace(direct, partyPacePercent(problem.party));
}

/** The Route with no stop: the walk from the start to the finish. */
function walkAlone(problem: PlanningProblem): PlannedRoute {
  const seconds = walk(problem) ?? 0;
  return {
    origin: 'planner',
    travelMode: problem.travelMode,
    optionNumber: problem.optionNumber,
    character: 'classic',
    startAt: problem.startAt,
    stops: [],
    legs: [{ travelSeconds: seconds }],
    finishAt: problem.startAt + seconds,
  };
}

const unpinned = (problem: PlanningProblem): PlanningProblem => ({
  ...problem,
  pinnedPlaceIds: [],
});

describe('the generated set', () => {
  const cases = sampleCases(ACCEPTANCE_SEED, ACCEPTANCE_CASES);

  it('holds problems the schema of the contract accepts, and nothing else', () => {
    for (const { problem } of cases) {
      expect(planningProblemSchema.parse(problem)).toEqual(problem);
    }
  });

  it('holds at least a thousand problems, and two dozen of every scenario', () => {
    expect(cases.length).toBeGreaterThanOrEqual(1000);

    for (const scenario of mixedScenarios) {
      const held = cases.filter((suiteCase) => suiteCase.scenario === scenario).length;
      expect(held, scenario).toBeGreaterThanOrEqual(24);
    }
  });

  it('is the same set for the same seed', () => {
    expect(sampleCases(ACCEPTANCE_SEED, 50)).toEqual(cases.slice(0, 50));
    expect(sampleCases(ACCEPTANCE_SEED + 1, 50)).not.toEqual(cases.slice(0, 50));
  });

  it('names no configuration but one the planner knows', () => {
    const named = new Set(cases.map(({ problem }) => problem.versions.plannerConfigId));

    expect(named.size).toBe(1);
  });

  it('holds towns of many Places, beside the small problems of the contract', () => {
    const sizes = cases.map(({ problem }) => placesOf(problem).length);

    expect(sizes.filter((size) => size >= 15).length).toBeGreaterThan(300);
    expect(Math.max(...sizes)).toBeGreaterThanOrEqual(30);
  });
});

describe('what each scenario makes true', () => {
  it('pins: the request pins a Place', () => {
    for (const { problem } of casesOf('pins')) {
      expect(problem.pinnedPlaceIds.length).toBeGreaterThan(0);
    }
  });

  it('breaks: a Break option is on the paths with nothing against it, and the Break is asked for or the Outing is long', () => {
    for (const { problem } of casesOf('breaks')) {
      const takeable = problem.candidates.some(
        (candidate, index) =>
          candidate.type === 'break' &&
          candidate.hours.confidence === 'unknown' &&
          problem.travel.seconds.some(
            (row, from) => from !== candidateNode(index) && row[candidateNode(index)] !== null,
          ),
      );

      expect(takeable).toBe(true);
      expect(problem.break.required || problem.timeBudgetSeconds >= 4 * 3600).toBe(true);
    }
  });

  it('unknown-hours: half of the Places or more are visited inside and have unknown hours, and going inside is allowed', () => {
    for (const { problem } of casesOf('unknown-hours')) {
      const places = placesOf(problem);
      const unknownInside = places.filter(
        (place) => place.experience === 'inside' && place.hours.confidence === 'unknown',
      );

      expect(problem.allowInside).toBe(true);
      expect(unknownInside.length * 2).toBeGreaterThanOrEqual(places.length);
    }
  });

  it('territories: every nested Place has known hours, those it shares with its Territory', () => {
    for (const { problem, nestedPlaceIds } of casesOf('territories')) {
      expect(nestedPlaceIds.length).toBeGreaterThanOrEqual(3);

      for (const place of placesOf(problem)) {
        if (nestedPlaceIds.includes(place.placeId)) {
          expect(place.hours.confidence).toBe('known');
        }
      }
    }
  });

  it('dealbreakers: every member has one, and a Place of the town breaks one', () => {
    const binding = casesOf('dealbreakers').filter(({ problem }) => {
      expect(problem.party.members.every((member) => member.dealbreakers.length > 0)).toBe(true);
      return placesOf(problem).some((place) => Object.values(place.flags).some(Boolean));
    });

    expect(binding.length).toBe(PER_SCENARIO);
  });

  it('single-place: one Place fits by the verifier, and no two visits fit the time together', () => {
    for (const { problem } of casesOf('single-place')) {
      const pace = partyPacePercent(problem.party);
      const visits = placesOf(problem)
        .map((place) => secondsAtPace(place.visitSeconds, pace))
        .sort((a, b) => a - b);

      expect(placesThatFitAlone(problem)).not.toEqual([]);
      expect((visits[0] ?? 0) + (visits[1] ?? 0)).toBeGreaterThan(available(problem));
    }
  });

  it('tight: the pinned Place fits to the second, or misses by exactly one', () => {
    const cases = casesOf('tight');

    for (const { problem, expected } of cases) {
      const [pinned = ''] = problem.pinnedPlaceIds;

      if (expected?.outcome === 'route') {
        const place = placesOf(problem).find((candidate) => candidate.placeId === pinned);
        // Not one second to spare: the door closes as the visit ends, or the
        // time is up as the Party reaches the finish.
        const onTheEdge = routesThrough(problem, pinned)
          .filter((route) => verifyRoute(problem, route).length === 0)
          .some(
            (route) =>
              route.finishAt === latestFinishAt(problem) ||
              (place?.hours.confidence === 'known' &&
                place.hours.intervals.some(
                  (interval) => interval.closesAt === route.stops[0]?.departAt,
                )),
          );

        expect(onTheEdge).toBe(true);
        continue;
      }

      const misses = routesThrough(problem, pinned).map((route) => verifyRoute(problem, route));
      expect(misses.length).toBeGreaterThan(0);
      for (const violations of misses) {
        expect(violations.map((violation) => violation.seconds)).toContain(1);
      }
      // Without the pin the request has a Route.
      expect(placesThatFitAlone(unpinned(problem))).not.toEqual([]);
    }

    expect(cases.filter(({ expected }) => expected?.outcome === 'route').length).toBeGreaterThan(
      20,
    );
    expect(
      cases.filter(({ expected }) => expected?.outcome === 'infeasible').length,
    ).toBeGreaterThan(20);
  });

  it('no-path: the start has no path to the finish', () => {
    for (const { problem } of casesOf('no-path')) {
      expect(walk(problem)).toBeNull();
    }
  });

  it('budget-below-travel: the walk to the finish alone ends after the time does, and with time enough a Place fits', () => {
    for (const { problem } of casesOf('budget-below-travel')) {
      const unhurried = { ...problem, timeBudgetSeconds: problem.timeBudgetSeconds + 24 * 3600 };

      expect(walk(problem)).toBeGreaterThan(available(problem));
      expect(placesThatFitAlone(unhurried)).not.toEqual([]);
    }
  });

  it('all-closed: the walk fits, hours or distance keep each Place out, and one would fit if it were open', () => {
    for (const { problem } of casesOf('all-closed')) {
      const places = placesOf(problem);
      /** The problem with this one Place open at any time. */
      const withOpen = (placeId: string): PlanningProblem => ({
        ...problem,
        candidates: problem.candidates.map((candidate) =>
          candidate.type === 'place' && candidate.placeId === placeId
            ? { ...candidate, hours: { confidence: 'unknown' } }
            : candidate,
        ),
      });

      expect(verifyRoute(problem, walkAlone(problem))).toEqual([]);

      for (const place of places) {
        const against = routesThrough(problem, place.placeId).flatMap((route) =>
          verifyRoute(problem, route).map((violation) => violation.code),
        );
        expect(fitsAlone(problem, place.placeId)).toBe(false);
        expect(['outside-opening-hours', 'over-time-budget']).toEqual(
          expect.arrayContaining([...new Set(against)]),
        );
      }
      expect(places.some((place) => fitsAlone(withOpen(place.placeId), place.placeId))).toBe(true);
    }
  });

  it('pinned-do-not-fit: no Route of the pinned Place is accepted, and without the pin one Place fits', () => {
    for (const { problem } of casesOf('pinned-do-not-fit')) {
      const [pinned = ''] = problem.pinnedPlaceIds;

      expect(problem.pinnedPlaceIds).toHaveLength(1);
      expect(fitsAlone(problem, pinned)).toBe(false);
      expect(placesThatFitAlone(unpinned(problem))).not.toEqual([]);
    }
  });

  it('nothing-fits: a Break is asked for, none can be taken, and without it one Place fits', () => {
    for (const { problem } of casesOf('nothing-fits')) {
      const takeable = problem.candidates.some(
        (candidate, index) =>
          candidate.type === 'break' &&
          problem.travel.seconds[START_NODE]?.[candidateNode(index)] !== null &&
          (candidate.hours.confidence === 'unknown' || candidate.hours.intervals.length > 0),
      );

      expect(problem.break.required).toBe(true);
      expect(problem.pinnedPlaceIds).toEqual([]);
      expect(takeable).toBe(false);
      expect(placesThatFitAlone({ ...problem, break: { required: false } })).not.toEqual([]);
    }
  });
});
