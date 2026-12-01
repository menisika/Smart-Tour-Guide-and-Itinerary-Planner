/**
 * The small world the verifier's tests are written in: every two points are
 * five minutes apart, a visit takes ten, and the one member walks at normal
 * pace. A test states only what differs from it.
 *
 * Nothing here computes a schedule the way the verifier does — the times of a
 * Route are laid out with the two constants below, so that a test still says
 * what it expects in plain numbers.
 */
import {
  type BreakCandidate,
  type CandidateFlags,
  type PartyMember,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningCandidate,
  type PlanningProblem,
  planningProblemSchema,
  type RouteStop,
  type RouteViolation,
  type StopWarning,
} from '@promenade/contracts';

/** When the Party leaves the start. */
export const START_AT = 1_000_000;
/** Seconds between any two different points of the fixture world. */
export const LEG = 300;
/** Seconds a visit or a Break takes in the fixture world. */
export const VISIT = 600;

const NO_FLAGS: CandidateFlags = {
  alcohol: false,
  inside: false,
  stairs: false,
  paidEntry: false,
  religious: false,
  cemeteryOrMemorial: false,
};

type PlaceOverrides = Partial<Omit<PlaceCandidate, 'flags' | 'type' | 'placeId'>> & {
  readonly flags?: Partial<CandidateFlags>;
};

/** An open Place seen from outside, with unknown hours, that breaks no Dealbreaker. */
export function place(placeId: string, overrides: PlaceOverrides = {}): PlaceCandidate {
  const experience = overrides.experience ?? 'outside';
  return {
    type: 'place',
    placeId,
    kind: 'kind-a',
    status: 'open',
    visitSeconds: VISIT,
    hours: { confidence: 'unknown' },
    themeScores: [],
    popularity: 0,
    manual: false,
    excludedByDefault: false,
    ...overrides,
    experience,
    flags: { ...NO_FLAGS, ...overrides.flags, inside: experience === 'inside' },
  };
}

/** A way to take a Break, with unknown hours. */
export function breakOption(
  breakId: string,
  overrides: Partial<Omit<BreakCandidate, 'type' | 'breakId'>> = {},
): BreakCandidate {
  return {
    type: 'break',
    breakId,
    visitSeconds: VISIT,
    hours: { confidence: 'unknown' },
    ...overrides,
  };
}

export function member(memberId: string, overrides: Partial<PartyMember> = {}): PartyMember {
  return { memberId, themeWeights: [], dealbreakers: [], pacePercent: 100, ...overrides };
}

/** Travel times of the fixture world for `count` candidates. */
export function uniformTravel(count: number): (number | null)[][] {
  const size = count + 2;
  return Array.from({ length: size }, (_, from) =>
    Array.from({ length: size }, (__, to) => (from === to ? 0 : LEG)),
  );
}

/** The travel times of the fixture world with one path taken away, by the indices of its nodes. */
export function travelWithoutPath(
  count: number,
  missing: { readonly from: number; readonly to: number },
): (number | null)[][] {
  return uniformTravel(count).map((row, from) =>
    row.map((seconds, to) => (from === missing.from && to === missing.to ? null : seconds)),
  );
}

type ProblemOverrides = Partial<Omit<PlanningProblem, 'candidates' | 'travel'>> & {
  /** The whole matrix, when the test is about a path. */
  readonly seconds?: readonly (readonly (number | null)[])[];
};

/**
 * A problem over the given candidates that leaves two hours, ten minutes of
 * them as the buffer, and asks for nothing else. The schema accepts it.
 */
export function problemOf(
  candidates: readonly PlanningCandidate[],
  overrides: ProblemOverrides = {},
): PlanningProblem {
  const { seconds, ...rest } = overrides;
  // The times are those of paths without stairs whenever a member rules stairs out.
  const avoidsStairs = (rest.party?.members ?? []).some((one) =>
    one.dealbreakers.includes('no-stairs'),
  );
  return planningProblemSchema.parse({
    travelMode: 'foot',
    party: { members: [member('member-1')] },
    startAt: START_AT,
    timeBudgetSeconds: 7200,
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
      plannerConfigId: 'config-1',
    },
    ...rest,
    candidates,
    travel: { avoidsStairs, seconds: seconds ?? uniformTravel(candidates.length) },
  });
}

/** One stop of a Route of the fixture world, by what differs from the usual. */
export interface StopSpec {
  readonly placeId?: string;
  readonly breakId?: string;
  /** Seconds the Party waits between the arrival and the visit. Default 0. */
  readonly waitSeconds?: number;
  readonly warnings?: readonly StopWarning[];
}

/**
 * The Route that leaves at `startAt`, takes {@link LEG} seconds for every leg
 * and {@link VISIT} for every visit, and states its times accordingly.
 */
export function routeThrough(
  specs: readonly StopSpec[],
  overrides: Partial<PlannedRoute> = {},
): PlannedRoute {
  const startAt = overrides.startAt ?? START_AT;
  let at = startAt;
  const stops: RouteStop[] = specs.map((spec) => {
    const arriveAt = at + LEG;
    const visitStartAt = arriveAt + (spec.waitSeconds ?? 0);
    const departAt = visitStartAt + VISIT;
    at = departAt;
    const times = { arriveAt, visitStartAt, departAt };
    return spec.breakId === undefined
      ? {
          type: 'place',
          placeId: spec.placeId ?? '',
          ...times,
          warnings: spec.warnings ?? [],
          why: [],
        }
      : { type: 'break', breakId: spec.breakId, ...times };
  });

  return {
    origin: 'planner',
    travelMode: 'foot',
    optionNumber: 0,
    character: 'classic',
    startAt,
    stops,
    legs: Array.from({ length: stops.length + 1 }, () => ({ travelSeconds: LEG })),
    finishAt: at + LEG,
    ...overrides,
  };
}

/** A violation with every field the contract gives it, `null` where the test names none. */
export function violation(
  code: RouteViolation['code'],
  about: Partial<Omit<RouteViolation, 'code'>> = {},
): RouteViolation {
  return { code, stopIndex: null, candidateId: null, seconds: null, dealbreaker: null, ...about };
}
