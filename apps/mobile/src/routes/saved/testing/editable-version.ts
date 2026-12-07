import {
  type PlannedRoute,
  type PlanningProblem,
  type RoutePlace,
  type RouteVersion,
  routeVersionSchema,
} from '@promenade/contracts';
import { retimedRoute } from '@promenade/planner';
import { currentPlannerConfig } from '@promenade/planner/config';
import { verifyRoute } from '@promenade/verifier';

/**
 * A saved version for the tests of the collection and of editing, written by
 * hand: no city, a minute between any two points, and everything its edits
 * are computed with. Its points lie nowhere in particular.
 */

/** The Place of a candidate as a map and a list show it. */
export function placeOfCandidate(placeId: string): RoutePlace {
  return {
    placeId,
    kindId: 'kind-a',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: { latitude: 1, longitude: 1 },
    names: [{ locale: 'en', name: placeId }],
  };
}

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

/**
 * A saved version that carries what its edits are computed with: six Places a
 * minute apart and three hours; the Route visits the first four, and the other
 * two are its spare Places.
 */
export function editableVersion(seed = 1): { version: RouteVersion; problem: PlanningProblem } {
  const ids = ['place-a', 'place-b', 'place-c', 'place-d', 'place-e', 'place-f'];
  const candidates = ids.map((id, index) => candidate(id, 3 - (index % 3)));
  const size = candidates.length + 2;
  const problem: PlanningProblem = {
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
  // The Route the planner would make of the first four, timed as the planner times one.
  const route: PlannedRoute = retimedRoute(
    problem,
    ids.slice(0, 4).map((placeId) => ({ type: 'place' as const, placeId })),
    {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 0,
      character: 'classic',
      startAt: problem.startAt,
      stops: [],
      legs: [{ travelSeconds: 0 }],
      finishAt: problem.startAt,
    },
    'planner',
  );
  if (verifyRoute(problem, route).length > 0) throw new Error('The Route breaks a rule.');
  const onRoute = new Set(ids.slice(0, 4));
  const hex = seed.toString(16).padStart(12, '0');
  const version: RouteVersion = {
    routeId: `0a1b2c3d-4e5f-4a6b-8c7d-${hex}`,
    versionId: `1f2e3d4c-5b6a-4987-8a6b-${hex}`,
    parentVersionId: null,
    createdAt: problem.startAt - 3600,
    requestId: `2b3c4d5e-6f70-4182-9a3b-${hex}`,
    request: {
      cityId: 'city-1',
      travelMode: 'foot',
      members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
      start: { kind: 'point', latitude: 1.5, longitude: 2.5 },
      finish: { kind: 'point', latitude: 1.51, longitude: 2.51 },
      when: { kind: 'at', startAt: problem.startAt },
      durationSeconds: problem.timeBudgetSeconds,
      goInside: true,
      unusualPercent: 50,
      excludeUnknownHours: false,
      pinnedPlaceIds: [],
      requestedKindIds: [],
      break: 'auto',
      optionNumber: 0,
    },
    versions: problem.versions,
    checkedAt: problem.startAt - 3600,
    route,
    legLines: route.legs.map(() => [
      [2.5, 1.5],
      [2.51, 1.51],
    ]),
    violations: [],
    places: [...onRoute].sort().map(placeOfCandidate),
    breaks: [],
    travel: {
      problem,
      spares: ids.filter((id) => !onRoute.has(id)).map(placeOfCandidate),
    },
  };
  const checked = routeVersionSchema.safeParse(version);
  if (!checked.success) throw new Error(JSON.stringify(checked.error.issues.slice(0, 3)));
  return { version, problem };
}
