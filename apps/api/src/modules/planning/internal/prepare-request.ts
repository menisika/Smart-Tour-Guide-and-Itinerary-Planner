import {
  type BreakCandidate,
  type CityVersionPlace,
  dealbreakerFlags,
  type GeoPoint,
  type InfeasibleReason,
  type Party,
  type PlaceCandidate,
  type PlanningCandidate,
  type PlanningProblem,
  type RouteEndpoint,
  type RouteRequest,
} from '@promenade/contracts';
import { snapToNode } from '@promenade/geo';
import { bufferSecondsOf, type PlannerConfig } from '@promenade/planner/config';
import type { Endpoint } from '@promenade/routing';

import { ApiError } from '../../../platform/http/index.ts';
import type { LoadedCity } from './loaded-cities.ts';
import type { PlanningSettings } from './planning.settings.ts';
import { horizonOf, requestedHours, weeklyShiftSeconds } from './requested-hours.ts';

/** The last instant a Route may be asked for: the end of the year 9999. */
const LAST_INSTANT = 253_402_300_799;

const PERCENT = 100;

/** What marks the identifier of a Break option, before the identifier of the Place it is taken at. */
const BREAK_PREFIX = 'break:';

/** The longest identifier a candidate may have (`contracts`). */
const LONGEST_IDENTIFIER = 128;

/**
 * A Route request turned into a planning problem over one version of a city,
 * with what the problem itself may not hold: where its nodes are.
 */
export interface PreparedRequest {
  readonly city: LoadedCity;
  /** The problem, asking for the option the request asks for. */
  readonly problem: PlanningProblem;
  /** The node of the city's graph the start was snapped to. */
  readonly startNode: number;
  readonly finishNode: number;
  /** True when a member rules out stairs: times and lines are then of paths without them. */
  readonly avoidStairs: boolean;
  /** The node each candidate of the problem stands at, by the candidate's identifier. */
  readonly nodeOfCandidate: ReadonlyMap<string, number>;
  /** By how much the opening intervals of the version were moved (ADR-0029, point 6). */
  readonly hoursShiftSeconds: number;
  /**
   * Whether the reach `walking-cut-off` would write the problem over more
   * Places than this one is written over. When it would not, the two
   * problems are the same problem, and a request with no Route is not
   * prepared and planned again only to be answered the same (S1.1-12).
   * Always false for a problem written over the walking cut-off.
   */
  readonly widerReachAddsPlaces: boolean;
  /**
   * How far a walk of the whole budget goes at the pace of the Party, in
   * seconds at normal pace: as far as the walks from the start and to the
   * finish are searched for, and the paths of the legs of its Routes.
   */
  readonly limitSeconds: number;
  /**
   * Whether the start and the finish lie farther apart than the walking
   * cut-off, and a walk of the budget farther than it: a request with no Route
   * may then be planned again with `ends: 'time-budget'`.
   */
  readonly endsApart: boolean;
}

/**
 * Which Places of the city a problem is written over.
 *
 * - `time-budget` — those a Route of the request could hold: walked to from
 *   the start and on to the finish inside the time budget, through any chain
 *   of Places. This is what a request is planned over. No Place left out
 *   could be on a Route, so whether a Route exists is answered exactly.
 * - `walking-cut-off` — those, and every Place walked to from the start and
 *   on to the finish in one go, whatever the time. This is what a request
 *   with no Route is planned over again: "add 20 minutes" is found among the
 *   Places the time budget does not reach (`RTE-10`).
 */
export type CandidateReach = 'time-budget' | 'walking-cut-off';

/**
 * How far the walks from the start and to the finish are searched for.
 *
 * - `walking-cut-off` — as far as the walking cut-off of the city, as every
 *   time between two points is. This is what a request is planned with.
 * - `time-budget` — as far as a walk of the whole budget goes, where the
 *   cut-off does not join the start and the finish (`endsApart`). This is
 *   what such a request is planned with again when it has no Route (S1.1-12):
 *   few Places or none lie within the cut-off of both ends, and the search
 *   adds a Place to a Route only where it has a time from the one before it
 *   and on to the one after.
 */
export type EndsReach = 'walking-cut-off' | 'time-budget';

/**
 * Whether a request with no Route, prepared with the ends' walks within the
 * cut-off, is planned again with them as far as the budget: its ends lie
 * apart, and what it lacked is not the walk between them — "no path" and "a
 * budget below the walk" are the same whatever else is searched for. The
 * planning service and the rebuild of an option decide by this alone.
 */
export function plansEndsApartAgain(prepared: PreparedRequest, reason: InfeasibleReason): boolean {
  return prepared.endsApart && reason !== 'no-path' && reason !== 'budget-below-travel';
}

function refuse(message: string): never {
  throw new ApiError('planning.invalid-request', message);
}

/**
 * The Party of the request as the problem states it (`PRF-2…4`).
 *
 * The wire request does not require what the problem does. A member listed
 * twice is refused: which of the two Profiles is meant cannot be told. A
 * Dealbreaker listed twice is the same Dealbreaker, so the list is folded.
 */
function partyOf(request: RouteRequest, settings: PlanningSettings): Party {
  const seen = new Set<string>();
  for (const { memberId } of request.members) {
    if (seen.has(memberId)) refuse('A member of the Party is listed once.');
    seen.add(memberId);
  }

  return {
    members: request.members.map((member) => ({
      memberId: member.memberId,
      themeWeights: member.interests.map(({ themeId, attitude }) => ({
        themeId,
        value: settings.themeWeights[attitude],
      })),
      dealbreakers: [...new Set(member.dealbreakers)],
      pacePercent: settings.pacePercents[member.pace],
    })),
  };
}

/** Where a start or a finish is: the point as picked, or the centre of the cell (invariant 8 of §3.6). */
export function pointOfEndpoint(endpoint: RouteEndpoint): GeoPoint {
  return endpoint.kind === 'cell'
    ? { latitude: endpoint.centerLatitude, longitude: endpoint.centerLongitude }
    : { latitude: endpoint.latitude, longitude: endpoint.longitude };
}

/**
 * Whether a Break of this Party can be taken at a Place of a kind Breaks are
 * taken at.
 *
 * Not at a Place that is closed for now. And not at one that breaks a
 * Dealbreaker of a member (invariant 7 of §3.6): a Break names no Place, so
 * neither the planner nor the verifier can hold it to the Dealbreakers, and
 * it is done here, by the flags they would read. "Not inside" is the one
 * exception — a Break is time kept free where Venues are, not a visit inside
 * one of them.
 */
function allowsBreak(place: CityVersionPlace, party: Party): boolean {
  if (place.status === 'temporarily-closed' || place.status === 'permanently-closed') {
    return false;
  }
  return party.members.every((member) =>
    member.dealbreakers.every((dealbreaker) => {
      const flag = dealbreakerFlags[dealbreaker];
      return flag === 'inside' || !place.flags[flag];
    }),
  );
}

/** The identifier of the Break option taken at a Place. */
export function breakIdAt(placeId: string): string {
  return `${BREAK_PREFIX}${placeId}`;
}

/** The Place a Break option is taken at; `null` for an identifier that is no Break option of this module. */
export function placeOfBreak(breakId: string): string | null {
  return breakId.startsWith(BREAK_PREFIX) ? breakId.slice(BREAK_PREFIX.length) : null;
}

/**
 * Whether the Party would like a Break for the theme the settings name: a
 * member likes it, and the Outing is at least as long as they say (S1.1-11).
 * It is wanted of the planner, never required, and only where a Break option
 * is within reach: a request is not refused for a Break nobody asked for.
 */
function breakForTheme(
  request: RouteRequest,
  settings: PlanningSettings,
  hasBreakOption: boolean,
): boolean {
  const forTheme = settings.breaks.forTheme ?? null;
  if (forTheme === null || !hasBreakOption) return false;
  if (request.durationSeconds < forTheme.fromSeconds) return false;
  return request.members.some((member) =>
    member.interests.some(
      ({ themeId, attitude }) => themeId === forTheme.themeId && attitude === 'like',
    ),
  );
}

/**
 * A Place of the version as a candidate of the problem. Its category and the
 * mark of a Place no Source of popularity knows are stated only where the
 * version has them, so that a problem over a version built before them is the
 * problem it was (`RTE-8`).
 */
function placeCandidate(place: CityVersionPlace, hours: PlaceCandidate['hours']): PlaceCandidate {
  return {
    type: 'place',
    placeId: place.placeId,
    kind: place.kindId,
    ...(place.categoryId === null ? {} : { category: place.categoryId }),
    experience: place.experience,
    status: place.status,
    visitSeconds: place.visitSeconds,
    hours,
    flags: place.flags,
    themeScores: place.themeScores.map(({ themeId, score }) => ({ themeId, value: score })),
    popularity: place.popularity,
    ...(place.unknownPopularity ? { unknownPopularity: true } : {}),
    manual: place.manual,
    excludedByDefault: place.excludedByDefault,
  };
}

/**
 * Turns a Route request into the planning problem of one of its options, over
 * a version of a city (ADR-0025, point 2: the wire request says what a person
 * asked for, and the server makes the integer problem of it with the city's
 * data).
 *
 * A Break is required when the person asked for one, and when a member of
 * the Party likes the theme the settings name for it and the Outing is long
 * enough (S1.1-11); the Break of a long Outing the planner adds itself.
 *
 * The result is a function of the request, the instant the Party leaves, the
 * version, the planner configuration, the settings and the reach — nothing
 * else is read, so the same six give the same problem (`RTE-8`, `NFR-2`).
 *
 * Refuses, with a stable code:
 *
 * - `planning.invalid-request` — a member listed twice; more pinned Places
 *   than the search can hold (pinned Places are always kept, so nothing else
 *   bounds it; ADR-0006, point 12); a pinned Place that is no stop by its
 *   kind, or a Venue no Curator selected; a time the calendar does not reach;
 * - `planning.unknown-place` — a pinned Place the version does not hold;
 * - `planning.outside-any-city` — a start or a finish with no street of the
 *   city within the snap limit.
 *
 * What is not refused and is left to the planner to answer: a finish that
 * cannot be walked to from the start within the cut-off of the city is "no
 * path", a budget shorter than the walk is "budget below travel".
 */
export function prepareRequest(input: {
  readonly request: RouteRequest;
  /** When the Party leaves the start: the instant of the request, or the clock for "now". */
  readonly startAt: number;
  readonly city: LoadedCity;
  readonly settings: PlanningSettings;
  readonly config: PlannerConfig;
  /** `time-budget` when left out. */
  readonly reach?: CandidateReach;
  /** `walking-cut-off` when left out. */
  readonly ends?: EndsReach;
  /**
   * Custom Places (`EDT-5`) the problem holds: candidates that are no Places
   * of the version, each at the node its point was snapped to, and pinned
   * where `pinned` says — every one a rebuild keeps (`EDT-3`), and those of a
   * version whose ground is filled in as the version pins them. None when
   * left out.
   */
  readonly customPlaces?: readonly {
    readonly candidate: PlaceCandidate;
    readonly node: number;
    readonly pinned: boolean;
  }[];
}): PreparedRequest {
  const { request, startAt, city, settings, config } = input;
  const wide = input.reach === 'walking-cut-off';
  const { matrix, places } = city;

  const party = partyOf(request, settings);
  const endAt = startAt + request.durationSeconds;
  if (!Number.isSafeInteger(endAt) || endAt > LAST_INSTANT) {
    refuse('The Outing ends later than a date can be written.');
  }

  const pinnedPlaceIds = [...new Set(request.pinnedPlaceIds)];
  if (pinnedPlaceIds.length > config.preselection.limit) {
    refuse(
      `A request pins at most ${config.preselection.limit} Places, and this one pins ${pinnedPlaceIds.length}.`,
    );
  }
  const pinned = new Set<number>();
  for (const placeId of pinnedPlaceIds) {
    const index = city.placeIndex.get(placeId);
    const place = index === undefined ? undefined : places[index];
    if (index === undefined || place === undefined) {
      throw new ApiError(
        'planning.unknown-place',
        'A pinned Place is not in the published version of the city.',
      );
    }
    if (place.role !== 'stop') refuse('A pinned Place is of a kind that is no stop of a Route.');
    if (place.breakOnly) {
      refuse(
        'A pinned Place is a Venue no Curator selected: a Break is taken there, it is no stop.',
      );
    }
    pinned.add(index);
  }

  const snap = (endpoint: RouteEndpoint, which: string): number => {
    const snapped = snapToNode(
      city.graph,
      city.nodes,
      pointOfEndpoint(endpoint),
      settings.snapLimitMeters,
    );
    if (snapped === null) {
      throw new ApiError(
        'planning.outside-any-city',
        `The ${which} is farther than ${settings.snapLimitMeters} m from every street of the city.`,
      );
    }
    return snapped.node;
  };
  const startNode = snap(request.start, 'start');
  const finishNode = snap(request.finish, 'finish');

  const avoidStairs = party.members.some((member) => member.dealbreakers.includes('no-stairs'));
  let slowest = 0;
  for (const member of party.members) slowest = Math.max(slowest, member.pacePercent);

  // What a walk of the whole budget covers at the pace of the Party, in seconds at normal pace.
  const limitSeconds = Math.floor((request.durationSeconds * PERCENT) / slowest);
  const endsAsFarAsTheLimit = input.ends === 'time-budget';
  const reach = city.reach.between(
    startNode,
    finishNode,
    avoidStairs,
    limitSeconds,
    endsAsFarAsTheLimit,
  );
  const withinTheBudget = (index: number): boolean => {
    const there = reach.fromStart[index] ?? null;
    const onward = reach.toFinish[index] ?? null;
    return there !== null && onward !== null && there + onward <= limitSeconds;
  };
  const within = (index: number): boolean =>
    (wide && reach.inOneGo[index] === true) || withinTheBudget(index);
  const widerReachAddsPlaces =
    !wide && reach.inOneGo.some((inOneGo, index) => inOneGo && !withinTheBudget(index));

  const hoursShiftSeconds = weeklyShiftSeconds(horizonOf(city.manifest), { startAt, endAt });
  const breakKinds = new Set(settings.breaks.kindIds);

  const candidates: PlanningCandidate[] = [];
  const endpoints: Endpoint[] = [];
  const nodeOfCandidate = new Map<string, number>();
  const breaks: { readonly option: BreakCandidate; readonly index: number }[] = [];

  places.forEach((place, index) => {
    const isPinned = pinned.has(index);
    if (!isPinned && !within(index)) return;

    const hours = requestedHours(place, hoursShiftSeconds);
    // A Venue no Curator selected is in the version for its Break only (`PLC-6`; S1.1-10).
    if (place.role === 'stop' && !place.breakOnly) {
      candidates.push(placeCandidate(place, hours));
      endpoints.push({ type: 'place', place: index });
      nodeOfCandidate.set(place.placeId, matrix.placeNode[index] ?? 0);
    }
    const breakId = breakIdAt(place.placeId);
    if (
      breakKinds.has(place.kindId) &&
      within(index) &&
      allowsBreak(place, party) &&
      breakId.length <= LONGEST_IDENTIFIER
    ) {
      breaks.push({
        option: {
          type: 'break',
          breakId,
          placeId: place.placeId,
          visitSeconds: settings.breaks.seconds,
          hours,
        },
        index,
      });
    }
  });
  // A Custom Place after the Places of the version: its times are searched for from its node.
  const customPlaces = input.customPlaces ?? [];
  for (const { candidate, node } of customPlaces) {
    candidates.push(candidate);
    endpoints.push({ type: 'node', node });
    nodeOfCandidate.set(candidate.placeId, node);
  }
  // The Break options after the Places, as the search lists its stops.
  for (const { option, index } of breaks) {
    candidates.push(option);
    endpoints.push({ type: 'place', place: index });
    nodeOfCandidate.set(option.breakId, matrix.placeNode[index] ?? 0);
  }

  const travel = city.routing.travelTimes.amongProblemNodes({
    travelMode: request.travelMode,
    avoidStairs,
    start: { type: 'node', node: startNode },
    finish: { type: 'node', node: finishNode },
    candidates: endpoints,
    startToFinishLimitSeconds: limitSeconds,
    endsAsFarAsTheLimit,
  });
  if (travel.outcome !== 'matrix') {
    // The city was loaded for this Travel Mode, so its ports serve it.
    throw new Error(`The version ${city.manifest.versionId} does not serve ${request.travelMode}.`);
  }

  return {
    city,
    startNode,
    finishNode,
    avoidStairs,
    nodeOfCandidate,
    hoursShiftSeconds,
    widerReachAddsPlaces,
    limitSeconds,
    endsApart: reach.endsApart,
    problem: {
      travelMode: request.travelMode,
      party,
      startAt,
      timeBudgetSeconds: request.durationSeconds,
      bufferSeconds: bufferSecondsOf(config, request.durationSeconds),
      allowInside: request.goInside,
      unusualPercent: request.unusualPercent,
      excludeUnknownHours: request.excludeUnknownHours,
      pinnedPlaceIds: [
        ...pinnedPlaceIds,
        ...customPlaces.flatMap(({ candidate, pinned }) => (pinned ? [candidate.placeId] : [])),
      ],
      // The planner adds the Break of a long Outing itself (`RTE-5`).
      break: {
        required: request.break === 'requested',
        ...(breakForTheme(request, settings, breaks.length > 0) ? { wanted: true } : {}),
      },
      requestedKindIds: request.requestedKindIds,
      optionNumber: request.optionNumber,
      versions: {
        cityVersion: { cityId: city.manifest.cityId, versionId: city.manifest.versionId },
        scoreVersions: city.manifest.scoreVersions,
        plannerConfigId: config.id,
      },
      candidates,
      travel: travel.travel,
    },
  };
}
