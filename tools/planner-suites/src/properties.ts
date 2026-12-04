/**
 * The properties of an outing (step S1.1-11; ADR-0006, points 3 and 5;
 * ADR-0015, points 4 and 7): what the answers of the planner keep besides
 * being accepted by the verifier. Like the other suites, the properties read
 * the problem and the answers of a planner, and nothing else of it; the
 * numbers they hold the answers to are those of the configuration the
 * problem names.
 *
 * - `first-stop-at-the-door` — the first option starts at a Place within the
 *   configured walk of the start that the person did not pin, where the
 *   request pins a Place, or a Place beyond that walk makes a Route alone;
 * - `claim-without-a-source` — a stop at a Place no Source of popularity
 *   knows says it is popular, or off the beaten path;
 * - `first-takes-too-much` — the first option holds more of the Places it
 *   chose itself than the configured share of the Places it could choose
 *   from, counted here as every Place candidate the request does not pin;
 * - `shares-too-much` — an option after the first holds more of the first's
 *   free Places than the configuration lets two options share;
 * - `stub-of-the-first` — an option after the first holds fewer Places, or
 *   takes less time, than the configured share of the first's;
 * - `wanted-break-refused` — a Break the Party would like, and did not ask
 *   for, changes whether the request has a Route, or why it has none.
 */
import {
  candidateNode,
  FIRST_OPTIONS,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningProblem,
  START_NODE,
} from '@promenade/contracts';
import { type PlannerConfig, plannerConfigById } from '@promenade/planner/config';

import type { Planner } from './acceptance.ts';
import { placesThatFitAlone } from './witness.ts';

const PERCENT = 100;

export const breachKinds = [
  'first-stop-at-the-door',
  'claim-without-a-source',
  'first-takes-too-much',
  'shares-too-much',
  'stub-of-the-first',
  'wanted-break-refused',
] as const;
export type BreachKind = (typeof breachKinds)[number];

export interface Breach {
  readonly kind: BreachKind;
  /** The option the breach is about; `null` when it is about the request. */
  readonly optionNumber: number | null;
  readonly detail: string;
}

/** What the properties checked in one request, for a run to count. */
export interface PropertyCounts {
  /** The first option began beyond a Place at the door it could have begun with. */
  readonly doorsPassed: number;
  /** Stops at a Place no Source knows. */
  readonly stopsUnknownToSources: number;
  /** Options after the first held to the first. */
  readonly laterOptions: number;
  /** First options that hold as many free Places as the share lets them. */
  readonly firstOptionsAtTheShare: number;
  /** Requests whose Party would like a Break, planned both ways. */
  readonly wantedBreaks: number;
}

export interface PropertyResult {
  /** The answer to each of the first options, by its number. */
  readonly answers: readonly PlanningAnswer[];
  readonly breaches: readonly Breach[];
  readonly counts: PropertyCounts;
}

const placeIdsOf = (route: PlannedRoute): string[] =>
  route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

function configOf(problem: PlanningProblem): PlannerConfig {
  const config = plannerConfigById(problem.versions.plannerConfigId);
  if (config === undefined) {
    throw new Error(`No configuration "${problem.versions.plannerConfigId}".`);
  }
  return config;
}

/** The walk from the start to each Place at normal pace, by Place identifier; `null` for no path. */
function walksFromTheStart(problem: PlanningProblem): Map<string, number | null> {
  const walks = new Map<string, number | null>();
  problem.candidates.forEach((candidate, index) => {
    if (candidate.type !== 'place') return;
    walks.set(
      candidate.placeId,
      problem.travel.seconds[START_NODE]?.[candidateNode(index)] ?? null,
    );
  });
  return walks;
}

/** True when the planner answers the request with a Break it would like as it does without. */
function sameWithoutTheWish(planner: Planner, problem: PlanningProblem, answer: PlanningAnswer) {
  const without = planner({ ...problem, optionNumber: 0, break: { required: false } });
  if (without.outcome === 'route' || answer.outcome === 'route') {
    return without.outcome === answer.outcome;
  }
  return JSON.stringify(without) === JSON.stringify(answer);
}

/** The first options of the request, and what the properties find in them. */
export function checkOuting(planner: Planner, problem: PlanningProblem): PropertyResult {
  const config = configOf(problem);
  const answers = Array.from({ length: FIRST_OPTIONS }, (_, optionNumber) =>
    planner({ ...problem, optionNumber }),
  );
  const breaches: Breach[] = [];
  const say = (kind: BreachKind, optionNumber: number | null, detail: string): void => {
    breaches.push({ kind, optionNumber, detail });
  };
  const counts = {
    doorsPassed: 0,
    stopsUnknownToSources: 0,
    laterOptions: 0,
    firstOptionsAtTheShare: 0,
    wantedBreaks: 0,
  };

  const pinned = new Set(problem.pinnedPlaceIds);
  const places = new Map(
    problem.candidates.flatMap((candidate) =>
      candidate.type === 'place' ? [[candidate.placeId, candidate] as const] : [],
    ),
  );
  const routes = answers.flatMap((answer) => (answer.outcome === 'route' ? [answer.route] : []));
  const first = answers[0]?.outcome === 'route' ? answers[0].route : null;

  // A Place no Source knows is neither popular nor off the beaten path.
  for (const route of routes) {
    for (const stop of route.stops) {
      if (stop.type !== 'place' || places.get(stop.placeId)?.unknownPopularity !== true) continue;
      counts.stopsUnknownToSources += 1;
      const claims = stop.why.filter(
        (reason) => reason.feature === 'popular' || reason.feature === 'off-the-beaten-path',
      );
      if (claims.length > 0) {
        say(
          'claim-without-a-source',
          route.optionNumber,
          `"${stop.placeId}" is known to no Source and is said to be ${claims[0]?.feature ?? ''}.`,
        );
      }
    }
  }

  // No first stop at the door, unless it is pinned or nothing else starts a Route.
  const door = config.stops.firstStopMinWalkSeconds;
  if (first !== null && door > 0) {
    const walks = walksFromTheStart(problem);
    const atTheDoor = (placeId: string): boolean => {
      const walk = walks.get(placeId) ?? null;
      return walk !== null && walk <= door;
    };
    const [opening] = placeIdsOf(first);
    if (opening !== undefined && atTheDoor(opening) && !pinned.has(opening)) {
      const beyond =
        problem.pinnedPlaceIds.length > 0 ||
        placesThatFitAlone(problem).some((placeId) => !atTheDoor(placeId));
      if (beyond) {
        say(
          'first-stop-at-the-door',
          0,
          `The first stop "${opening}" is ${walks.get(opening) ?? '?'} s from the start, and another Place could begin the Route.`,
        );
      }
    } else if (
      opening !== undefined &&
      [...walks.keys()].some((placeId) => atTheDoor(placeId) && !pinned.has(placeId))
    ) {
      counts.doorsPassed += 1;
    }
  }

  // The first option leaves Places to the others.
  if (first !== null) {
    const free = [...places.keys()].filter((placeId) => !pinned.has(placeId)).length;
    const most = Math.max(1, Math.trunc((free * config.options.firstMaxSharePercent) / PERCENT));
    const held = placeIdsOf(first).filter((placeId) => !pinned.has(placeId)).length;
    if (held > most) {
      say(
        'first-takes-too-much',
        0,
        `The first option chose ${held} Places of ${free}; the share lets it ${most}.`,
      );
    }
    if (held === most && most < free) counts.firstOptionsAtTheShare += 1;
  }

  // Every option after the first has Places of its own, and is no stub of it.
  if (first !== null) {
    const firstFree = placeIdsOf(first).filter((placeId) => !pinned.has(placeId));
    const firstPlaces = placeIdsOf(first).length;
    const firstSeconds = first.finishAt - first.startAt;
    for (const route of routes.slice(1)) {
      counts.laterOptions += 1;
      const free = placeIdsOf(route).filter((placeId) => !pinned.has(placeId));
      const shorter = Math.min(free.length, firstFree.length);
      const shared = free.filter((placeId) => firstFree.includes(placeId)).length;
      if (shared * PERCENT > config.options.maxSharedPercent * shorter) {
        say(
          'shares-too-much',
          route.optionNumber,
          `It shares ${shared} of ${shorter} free Places with the first option.`,
        );
      }
      const share = config.options.minPercentOfFirst;
      if (
        placeIdsOf(route).length * PERCENT < share * firstPlaces ||
        (route.finishAt - route.startAt) * PERCENT < share * firstSeconds
      ) {
        say(
          'stub-of-the-first',
          route.optionNumber,
          `It holds ${placeIdsOf(route).length} Places in ${route.finishAt - route.startAt} s; the first holds ${firstPlaces} in ${firstSeconds} s.`,
        );
      }
    }
  }

  // A Break the Party would like is tried, and never refuses the request.
  if (problem.break.wanted === true && !problem.break.required) {
    counts.wantedBreaks += 1;
    const answer = answers[0];
    if (answer !== undefined && !sameWithoutTheWish(planner, problem, answer)) {
      say(
        'wanted-break-refused',
        null,
        `With the Break the Party would like the answer is "${answer.outcome}", and without it another.`,
      );
    }
  }

  return { answers, breaches, counts };
}

/** The counts of many requests, added up. */
export function addCounts(a: PropertyCounts, b: PropertyCounts): PropertyCounts {
  return {
    doorsPassed: a.doorsPassed + b.doorsPassed,
    stopsUnknownToSources: a.stopsUnknownToSources + b.stopsUnknownToSources,
    laterOptions: a.laterOptions + b.laterOptions,
    firstOptionsAtTheShare: a.firstOptionsAtTheShare + b.firstOptionsAtTheShare,
    wantedBreaks: a.wantedBreaks + b.wantedBreaks,
  };
}

export const noCounts: PropertyCounts = {
  doorsPassed: 0,
  stopsUnknownToSources: 0,
  laterOptions: 0,
  firstOptionsAtTheShare: 0,
  wantedBreaks: 0,
};

/**
 * The longest run of Places seen alike on the Route: of one category, or of
 * one kind where a Place has no category. A Break ends a run, and so does a
 * Place of a kind the request asks for (`RTE-15`).
 */
export function longestCategoryRun(problem: PlanningProblem, route: PlannedRoute): number {
  const places = new Map(
    problem.candidates.flatMap((candidate) =>
      candidate.type === 'place' ? [[candidate.placeId, candidate] as const] : [],
    ),
  );
  let longest = 0;
  let length = 0;
  let key: string | null = null;
  for (const stop of route.stops) {
    const place = stop.type === 'place' ? places.get(stop.placeId) : undefined;
    const counted = place !== undefined && !problem.requestedKindIds.includes(place.kind);
    const stopKey = counted
      ? place.category === undefined
        ? `kind ${place.kind}`
        : `category ${place.category}`
      : null;
    length = stopKey !== null && stopKey === key ? length + 1 : stopKey === null ? 0 : 1;
    key = stopKey;
    longest = Math.max(longest, length);
  }
  return longest;
}
