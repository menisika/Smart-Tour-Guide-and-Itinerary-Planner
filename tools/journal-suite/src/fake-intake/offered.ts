/**
 * Options as the stand-in of the intake offered them, written by hand: no
 * city, a minute between any two points, six Places of which a Route visits
 * four, and everything its edits are computed with — so that the suite's own
 * tests edit versions as the device does.
 */
import type { PlannedRoute, PlanningProblem } from '@promenade/contracts';
import { retimedRoute } from '@promenade/planner';
import { currentPlannerConfig } from '@promenade/planner/config';
import { verifyRoute } from '@promenade/verifier';

import type { OfferedGround } from '../entry-kind.ts';

const PLACE_IDS = ['place-a', 'place-b', 'place-c', 'place-d', 'place-e', 'place-f'] as const;

/** A Place seen from outside, open, with unknown hours, ten minutes there, of the theme `theme-a`. */
function candidate(placeId: string, popularity: number): PlanningProblem['candidates'][number] {
  return {
    type: 'place',
    placeId,
    kind: 'kind-a',
    experience: 'outside',
    status: 'open',
    visitSeconds: 600,
    hours: { confidence: 'unknown' },
    themeScores: [{ themeId: 'theme-a', value: 80 }],
    popularity,
    manual: false,
    excludedByDefault: false,
    flags: {
      alcohol: false,
      stairs: false,
      paidEntry: false,
      religious: false,
      cemeteryOrMemorial: false,
      inside: false,
    },
  };
}

const PROBLEM: PlanningProblem = (() => {
  const candidates = PLACE_IDS.map((id, index) => candidate(id, 3 - (index % 3)));
  const size = candidates.length + 2;
  return {
    travelMode: 'foot',
    party: {
      members: [
        {
          memberId: 'member-1',
          themeWeights: [{ themeId: 'theme-a', value: 100 }],
          dealbreakers: [],
          pacePercent: 100,
        },
      ],
    },
    startAt: 1_800_000_000,
    timeBudgetSeconds: 3 * 3600,
    bufferSeconds: 600,
    allowInside: true,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    break: { required: false },
    requestedKindIds: [],
    optionNumber: 0,
    versions: {
      cityVersion: { cityId: 'city-1', versionId: 'version-1' },
      scoreVersions: [],
      plannerConfigId: currentPlannerConfig.id,
    },
    candidates,
    travel: {
      avoidsStairs: false,
      seconds: Array.from({ length: size }, (_, from) =>
        Array.from({ length: size }, (__, to) => (from === to ? 0 : 60)),
      ),
    },
  };
})();

/**
 * Option `optionNumber` of a stored request: the Route of four of the six
 * Places, a different four for each number, timed as the planner times one.
 */
export function offeredGround(optionNumber: number): OfferedGround {
  const first = optionNumber % 3;
  const stops = PLACE_IDS.slice(first, first + 4).map((placeId) => ({
    type: 'place' as const,
    placeId,
  }));
  const empty: PlannedRoute = {
    origin: 'planner',
    travelMode: 'foot',
    optionNumber,
    character: 'classic',
    startAt: PROBLEM.startAt,
    stops: [],
    legs: [{ travelSeconds: 0 }],
    finishAt: PROBLEM.startAt,
  };
  const route = retimedRoute(PROBLEM, stops, empty, 'planner');
  if (verifyRoute(PROBLEM, route).length > 0) throw new Error('The offered Route breaks a rule.');
  return { route, problem: PROBLEM };
}
