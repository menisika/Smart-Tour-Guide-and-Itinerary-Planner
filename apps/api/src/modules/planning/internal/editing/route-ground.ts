import {
  candidateId,
  type CityVersionPlace,
  CUSTOM_PLACE_KIND,
  isCustomPlace,
  type PlaceCandidate,
  partyPacePercent,
  type PlannedRoute,
  type PlanningProblem,
  reducedProblem,
  type RouteEditGround,
  type RoutePlace,
  type StopRef,
  stopRefOf,
} from '@promenade/contracts';

import type { LoadedCity } from '../loaded-cities.ts';
import type { PreparedRequest } from '../prepare-request.ts';
import { placeOfBreak } from '../prepare-request.ts';

const PERCENT = 100;

/**
 * A Custom Place (`EDT-5`) as a candidate of a problem: a point with a name,
 * seen from outside, open, with unknown hours, no Access Rules and no Story
 * to start (`manual`). No Source knows it, so it stands where the planner
 * puts a Place of unknown popularity, not among the least known ones.
 */
export function customCandidate(placeId: string, visitSeconds: number): PlaceCandidate {
  return {
    type: 'place',
    placeId,
    kind: CUSTOM_PLACE_KIND,
    experience: 'outside',
    status: 'open',
    visitSeconds,
    hours: { confidence: 'unknown' },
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
    unknownPopularity: true,
    manual: true,
    excludedByDefault: false,
  };
}

/** A Place of the version as a map and a list show it (`routePlaceSchema`). */
export function routePlaceOf(place: CityVersionPlace): RoutePlace {
  return {
    placeId: place.placeId,
    kindId: place.kindId,
    role: place.role,
    experience: place.experience,
    status: place.status,
    location: place.location,
    names: place.names.map(({ locale, name }) => ({ locale, name })),
  };
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** The Places of the version with these identifiers, as shown, in ascending order of identifier. */
export function routePlacesOf(city: LoadedCity, placeIds: Iterable<string>): RoutePlace[] {
  return [...new Set(placeIds)].sort(compareIds).flatMap((placeId) => {
    const index = city.placeIndex.get(placeId);
    const place = index === undefined ? undefined : city.places[index];
    return place === undefined ? [] : [routePlaceOf(place)];
  });
}

/**
 * How far a walk of the whole budget goes at the pace of the Party, in
 * seconds at normal pace: as far as a missing time of a ground is searched
 * for (`PreparedRequest.limitSeconds`).
 */
export function walkLimitSeconds(problem: PlanningProblem): number {
  return Math.floor((problem.timeBudgetSeconds * PERCENT) / partyPacePercent(problem.party));
}

/**
 * The travel times of a ground made complete: every pair of its points the
 * matrix has no time for — the sparse matrix of the city stores none beyond
 * its walking cut-off — is searched for along the streets, as far as a walk
 * of the whole budget goes, so that any order of the stops and the spare
 * Places can be timed (ADR-0009, point 5, as amended). `null` stays only where
 * no such walk joins two points. `nodes` are the nodes of the points, in the
 * order of the matrix.
 */
export function completedTravel(
  city: LoadedCity,
  problem: PlanningProblem,
  nodes: readonly (number | null)[],
  avoidStairs: boolean,
): PlanningProblem['travel'] {
  const farthestSeconds = walkLimitSeconds(problem);
  const seconds = problem.travel.seconds.map((row, from) =>
    row.map((known, to) => {
      if (known !== null) return known;
      const [fromNode, toNode] = [nodes[from], nodes[to]];
      if (fromNode === undefined || toNode === undefined || fromNode === null || toNode === null) {
        return null;
      }
      if (fromNode === toNode) return 0;
      const path = city.routing.paths.path({
        travelMode: problem.travelMode,
        avoidStairs,
        from: { type: 'node', node: fromNode },
        to: { type: 'node', node: toNode },
        farthestSeconds,
      });
      return path.outcome === 'path' ? path.seconds : null;
    }),
  );
  return { avoidsStairs: problem.travel.avoidsStairs, seconds };
}

/**
 * What a Route offered for a prepared request carries for its edits
 * (`routeEditGroundSchema`): the problem reduced to the stops of the Route
 * and the spare Places chosen for it, asking for the Route's option, with its
 * travel times made complete; and how the spare Places are shown.
 */
export function groundOfPrepared(
  prepared: PreparedRequest,
  route: PlannedRoute,
  spareIds: readonly string[],
): RouteEditGround {
  const keep: StopRef[] = [
    ...route.stops.map(stopRefOf),
    ...spareIds.map((placeId): StopRef => ({ type: 'place', placeId })),
  ];
  const reduced = reducedProblem(prepared.problem, keep);
  const nodes = [
    prepared.startNode,
    prepared.finishNode,
    ...reduced.candidates.map((candidate) => prepared.nodeOfCandidate.get(candidateId(candidate))),
  ].map((node) => node ?? null);
  const problem: PlanningProblem = { ...reduced, optionNumber: route.optionNumber };
  return {
    problem: {
      ...problem,
      travel: completedTravel(prepared.city, problem, nodes, prepared.avoidStairs),
    },
    spares: routePlacesOf(prepared.city, spareIds),
  };
}

/**
 * The node of the city's graph each candidate of a ground stands at: a Place
 * of the version at its own node, a Break option at the node of its Place, a
 * Custom Place at the node it was snapped to (`customNodes`). `null` for a
 * candidate this version of the city does not hold.
 */
export function nodesOfCandidates(
  city: LoadedCity,
  problem: PlanningProblem,
  customNodes: ReadonlyMap<string, number>,
): (number | null)[] {
  const nodeOfPlace = (placeId: string): number | null => {
    if (isCustomPlace(placeId)) return customNodes.get(placeId) ?? null;
    const index = city.placeIndex.get(placeId);
    return index === undefined ? null : (city.matrix.placeNode[index] ?? null);
  };
  return problem.candidates.map((candidate) => {
    if (candidate.type === 'place') return nodeOfPlace(candidate.placeId);
    const placeId = candidate.placeId ?? placeOfBreak(candidate.breakId);
    return placeId === null ? null : nodeOfPlace(placeId);
  });
}
