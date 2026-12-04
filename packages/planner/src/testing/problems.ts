/**
 * Test-only builders of planning problems for the planner's suites: small
 * problems written by hand, the same problem with its candidates in another
 * order, and one large problem of the measured size.
 *
 * Themes and kinds are names that mean nothing; no problem belongs to a city.
 * The folder is left out of `dist`.
 */
import type {
  BreakCandidate,
  CandidateFlags,
  PartyMember,
  PlaceCandidate,
  PlanningCandidate,
  PlanningProblem,
} from '@promenade/contracts';

import { currentPlannerConfig } from '../config.ts';

const HOUR = 3600;

/** The instant the hand-written problems start at. */
export const START_AT = 1_000_000;

type PlaceOverrides = Partial<Omit<PlaceCandidate, 'flags' | 'type'>> & {
  readonly flags?: Partial<CandidateFlags>;
};

/** A Place seen from outside, open, with unknown hours, that breaks no Dealbreaker. */
export function placeOf(placeId: string, overrides: PlaceOverrides = {}): PlaceCandidate {
  const { flags, ...rest } = overrides;
  const experience = rest.experience ?? 'outside';

  return {
    type: 'place',
    placeId,
    kind: 'kind-a',
    status: 'open',
    visitSeconds: 600,
    hours: { confidence: 'unknown' },
    themeScores: [],
    popularity: 0,
    manual: false,
    excludedByDefault: false,
    ...rest,
    experience,
    flags: {
      alcohol: false,
      stairs: false,
      paidEntry: false,
      religious: false,
      cemeteryOrMemorial: false,
      ...flags,
      // One attribute, stated twice: the flag follows the experience.
      inside: experience === 'inside',
    },
  };
}

/** A Break option of ten minutes with unknown hours. */
export function breakOf(
  breakId: string,
  overrides: Partial<Omit<BreakCandidate, 'type'>> = {},
): BreakCandidate {
  return {
    type: 'break',
    breakId,
    visitSeconds: 600,
    hours: { confidence: 'unknown' },
    ...overrides,
  };
}

/** A member at normal pace with a neutral Profile. */
export function memberOf(overrides: Partial<PartyMember> = {}): PartyMember {
  return {
    memberId: 'member-1',
    themeWeights: [],
    dealbreakers: [],
    pacePercent: 100,
    ...overrides,
  };
}

/** Travel times where every two different nodes are the same time apart. */
export function evenTravel(candidateCount: number, seconds: number): (number | null)[][] {
  const size = candidateCount + 2;
  return Array.from({ length: size }, (_, from) =>
    Array.from({ length: size }, (__, to) => (from === to ? 0 : seconds)),
  );
}

/**
 * A problem of one member with three hours, in which every two nodes are a
 * minute apart unless `travel` says otherwise.
 */
export function problemOf(
  candidates: readonly PlanningCandidate[],
  overrides: Partial<Omit<PlanningProblem, 'candidates'>> = {},
): PlanningProblem {
  return {
    travelMode: 'foot',
    party: { members: [memberOf()] },
    startAt: START_AT,
    timeBudgetSeconds: 3 * HOUR,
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
    travel: { avoidsStairs: false, seconds: evenTravel(candidates.length, 60) },
    ...overrides,
  };
}

/**
 * The same problem, planned with the current configuration. A generated
 * problem names a configuration that does not exist, which the planner
 * refuses.
 */
export function withCurrentConfig(problem: PlanningProblem): PlanningProblem {
  return {
    ...problem,
    versions: { ...problem.versions, plannerConfigId: currentPlannerConfig.id },
  };
}

/**
 * The same problem, planned with the configuration of this identifier. A test
 * of what every version does alike, written on problems where a rule of a
 * later version would stand in the way — every Place a minute from the start,
 * two Places in all —, names the first version.
 */
export function withConfig(problem: PlanningProblem, plannerConfigId: string): PlanningProblem {
  return { ...problem, versions: { ...problem.versions, plannerConfigId } };
}

/** The identifier of the first version of the configuration, which plans as S1.1-10 did. */
export const FIRST_CONFIG_ID = 'planner-1';

/**
 * The same problem with its candidates in another order: the candidate at
 * position `i` is the one that stood at `order[i]`, and the matrix follows.
 */
export function reordered(problem: PlanningProblem, order: readonly number[]): PlanningProblem {
  const nodes = [0, 1, ...order.map((index) => index + 2)];

  return {
    ...problem,
    candidates: order.flatMap((index) => {
      const candidate = problem.candidates[index];
      return candidate === undefined ? [] : [candidate];
    }),
    travel: {
      ...problem.travel,
      seconds: nodes.map((from) => nodes.map((to) => problem.travel.seconds[from]?.[to] ?? null)),
    },
  };
}

/** A seeded generator of whole numbers below a bound, the same on every engine. */
export function numbersFrom(seed: number): (bound: number) => number {
  let state = seed >>> 0;

  return (bound) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
  };
}

/** A whole number of positions in a random order, by the same generator. */
export function shuffledOrder(count: number, seed: number): number[] {
  const next = numbersFrom(seed);
  const order = Array.from({ length: count }, (_, index) => index);

  for (let last = count - 1; last > 0; last -= 1) {
    const other = next(last + 1);
    const moved = order[last] ?? 0;
    order[last] = order[other] ?? 0;
    order[other] = moved;
  }
  return order;
}

/** The kind half of the Places of the large problem belong to. */
export const DOMINANT_KIND = 'kind-a';
/** The kind the large problem marks as left out unless it is asked for. */
export const KIND_LEFT_OUT = 'kind-left-out';
/** How many Places the large problem pins. */
export const LARGE_PROBLEM_PINS = 3;

const OTHER_KINDS = ['kind-b', 'kind-c', 'kind-d', 'kind-e', 'kind-f'] as const;
const THEMES = ['theme-a', 'theme-b', 'theme-c', 'theme-d', 'theme-e', 'theme-f'] as const;

const GRID = 40;
const SECONDS_PER_BLOCK = 30;

interface GridNode {
  readonly x: number;
  readonly y: number;
  readonly reachable: boolean;
}

/**
 * One large problem of `placeCount` Places and two Break options, the same for
 * the same seed. Half of the Places are of one kind, as measured; some break a
 * Dealbreaker of the member, some are closed, some have no path.
 *
 * The last three Places are pinned. They are of the dominant kind, can be
 * visited, and score nothing, so that only the pin keeps them.
 */
export function largeProblem(seed: number, placeCount: number): PlanningProblem {
  const next = numbersFrom(seed);
  const oneIn = (chances: number): boolean => next(chances) === 0;
  const free = placeCount - LARGE_PROBLEM_PINS;

  const places: PlaceCandidate[] = [];
  const nodes: GridNode[] = [
    { x: 18, y: 20, reachable: true },
    { x: 22, y: 20, reachable: true },
  ];

  for (let index = 0; index < free; index += 1) {
    const kind = oneIn(20)
      ? KIND_LEFT_OUT
      : index % 2 === 0
        ? DOMINANT_KIND
        : (OTHER_KINDS[next(OTHER_KINDS.length)] ?? DOMINANT_KIND);
    const opensAt = START_AT - HOUR + next(2 * HOUR);

    places.push(
      placeOf(`place-${index}`, {
        kind,
        excludedByDefault: kind === KIND_LEFT_OUT,
        experience: oneIn(5) ? 'inside' : 'outside',
        status: oneIn(30) ? 'permanently-closed' : oneIn(30) ? 'temporarily-closed' : 'open',
        visitSeconds: 300 + next(1500),
        hours: oneIn(3)
          ? {
              confidence: 'known',
              intervals: [{ opensAt, closesAt: opensAt + 2 * HOUR + next(8 * HOUR) }],
            }
          : { confidence: 'unknown' },
        flags: {
          alcohol: oneIn(8),
          stairs: oneIn(8),
          paidEntry: oneIn(8),
          religious: oneIn(8),
          cemeteryOrMemorial: oneIn(8),
        },
        themeScores: THEMES.flatMap((themeId) =>
          oneIn(3) ? [{ themeId, value: next(1001) }] : [],
        ),
        popularity: oneIn(2) ? next(100_000) : 0,
      }),
    );
    nodes.push({ x: next(GRID), y: next(GRID), reachable: !oneIn(25) });
  }

  for (let index = 0; index < LARGE_PROBLEM_PINS; index += 1) {
    places.push(placeOf(`pinned-${index}`, { kind: DOMINANT_KIND }));
    nodes.push({ x: 19 + index, y: 21, reachable: true });
  }

  const breaks = [breakOf('break-0'), breakOf('break-1')];
  nodes.push({ x: 20, y: 18, reachable: true }, { x: 20, y: 24, reachable: true });

  return problemOf([...places, ...breaks], {
    party: {
      members: [
        memberOf({
          themeWeights: [
            { themeId: 'theme-a', value: 1000 },
            { themeId: 'theme-b', value: 1000 },
            { themeId: 'theme-c', value: -500 },
          ],
          dealbreakers: ['no-alcohol'],
        }),
      ],
    },
    pinnedPlaceIds: Array.from({ length: LARGE_PROBLEM_PINS }, (_, index) => `pinned-${index}`),
    travel: {
      avoidsStairs: false,
      seconds: nodes.map((from, fromIndex) =>
        nodes.map((to, toIndex) => {
          if (fromIndex === toIndex) return 0;
          if (!from.reachable || !to.reachable) return null;
          return (Math.abs(from.x - to.x) + Math.abs(from.y - to.y)) * SECONDS_PER_BLOCK;
        }),
      ),
    },
  });
}

/** How many Places a problem of {@link monotonousProblem} holds. */
const MONOTONOUS_PLACES = 36;
const MONOTONOUS_GRID = 12;

/**
 * A problem in which one kind dominates the scores, the same for the same
 * seed: two Places in three are of {@link DOMINANT_KIND} and fit the member's
 * one interest almost fully, the others are of five kinds and fit it barely.
 * Nothing else is in the way — no hours, no pins, no Dealbreaker, three hours —
 * so a planner that only followed the scores would line the dominant kind up.
 */
export function monotonousProblem(seed: number): PlanningProblem {
  const next = numbersFrom(seed);
  const places: PlaceCandidate[] = [];
  const nodes: { readonly x: number; readonly y: number }[] = [
    { x: 2, y: 6 },
    { x: 9, y: 6 },
  ];

  for (let index = 0; index < MONOTONOUS_PLACES; index += 1) {
    const dominant = next(3) !== 0;
    places.push(
      placeOf(`place-${index}`, {
        kind: dominant ? DOMINANT_KIND : (OTHER_KINDS[next(OTHER_KINDS.length)] ?? 'kind-b'),
        visitSeconds: 300 + next(600),
        themeScores: [{ themeId: 'theme-a', value: dominant ? 700 + next(301) : next(301) }],
      }),
    );
    nodes.push({ x: next(MONOTONOUS_GRID), y: next(MONOTONOUS_GRID) });
  }

  return problemOf(places, {
    party: { members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })] },
    timeBudgetSeconds: 3 * HOUR,
    bufferSeconds: 18 * 60,
    travel: {
      avoidsStairs: false,
      seconds: nodes.map((from, fromIndex) =>
        nodes.map((to, toIndex) =>
          fromIndex === toIndex
            ? 0
            : (Math.abs(from.x - to.x) + Math.abs(from.y - to.y)) * SECONDS_PER_BLOCK,
        ),
      ),
    },
  });
}

const TOWN_GRID = 14;
const TOWN_KINDS = ['kind-a', 'kind-a', 'kind-b', 'kind-c', 'kind-d', KIND_LEFT_OUT] as const;
const TOWN_DEALBREAKERS = ['no-alcohol', 'no-stairs', 'no-paid-entry', 'no-religious'] as const;

/**
 * A problem of a small town, the same for the same seed: a few dozen Places —
 * enough for a Route of many stops, which the generator of `contracts` never
 * gives — with everything a search can stumble on. Opening hours in one or
 * two intervals, closures, pins that may not fit, a Party of up to three with
 * dislikes and Dealbreakers, any budget from one hour to seven, and travel
 * times that are those of a street grid but for two things walking times do
 * not promise: some pairs have no path, and some are longer one way.
 */
export function townProblem(seed: number): PlanningProblem {
  const next = numbersFrom(seed);
  const oneIn = (chances: number): boolean => next(chances) === 0;
  const placeCount = 12 + next(34);
  const sparse = oneIn(2);

  const places: PlaceCandidate[] = [];
  const nodes: { readonly x: number; readonly y: number }[] = [
    { x: next(TOWN_GRID), y: next(TOWN_GRID) },
    { x: next(TOWN_GRID), y: next(TOWN_GRID) },
  ];

  const hoursOf = (): PlaceCandidate['hours'] => {
    if (!oneIn(2)) return { confidence: 'unknown' };
    const opensAt = START_AT - HOUR + next(3 * HOUR);
    const first = { opensAt, closesAt: opensAt + 1200 + next(4 * HOUR) };
    if (!oneIn(3)) return { confidence: 'known', intervals: [first] };
    const reopensAt = first.closesAt + 600 + next(HOUR);
    return {
      confidence: 'known',
      intervals: [{ opensAt: reopensAt, closesAt: reopensAt + 1200 + next(3 * HOUR) }, first],
    };
  };

  for (let index = 0; index < placeCount; index += 1) {
    const kind = TOWN_KINDS[next(TOWN_KINDS.length)] ?? 'kind-a';
    places.push(
      placeOf(`place-${index}`, {
        kind,
        excludedByDefault: kind === KIND_LEFT_OUT,
        experience: oneIn(4) ? 'inside' : 'outside',
        status: oneIn(25) ? 'permanently-closed' : oneIn(25) ? 'temporarily-closed' : 'open',
        visitSeconds: oneIn(12) ? 0 : 240 + next(1500),
        hours: hoursOf(),
        flags: {
          alcohol: oneIn(10),
          stairs: oneIn(10),
          paidEntry: oneIn(10),
          religious: oneIn(10),
        },
        themeScores: THEMES.flatMap((themeId) =>
          oneIn(3) ? [{ themeId, value: next(1001) }] : [],
        ),
        popularity: oneIn(2) ? next(100_000) : 0,
      }),
    );
    nodes.push({ x: next(TOWN_GRID), y: next(TOWN_GRID) });
  }

  const breaks: BreakCandidate[] = [];
  for (let index = next(4); index > 0; index -= 1) {
    breaks.push(breakOf(`break-${index}`, { visitSeconds: 600 + next(1200), hours: hoursOf() }));
    nodes.push({ x: next(TOWN_GRID), y: next(TOWN_GRID) });
  }

  const members: PartyMember[] = [];
  for (let index = 1 + next(3); index > 0; index -= 1) {
    members.push(
      memberOf({
        memberId: `member-${index}`,
        themeWeights: THEMES.flatMap((themeId) =>
          oneIn(2) ? [{ themeId, value: oneIn(4) ? -1000 : 1000 }] : [],
        ),
        dealbreakers: oneIn(4)
          ? [TOWN_DEALBREAKERS[next(TOWN_DEALBREAKERS.length)] ?? 'no-alcohol']
          : [],
        pacePercent: [80, 100, 125][next(3)] ?? 100,
      }),
    );
  }

  const secondsPerBlock = 45 + next(120);
  const timeBudgetSeconds = HOUR + next(6 * HOUR);

  return problemOf([...places, ...breaks], {
    party: { members },
    timeBudgetSeconds,
    bufferSeconds: next(1 + Math.trunc(timeBudgetSeconds / 8)),
    allowInside: !oneIn(5),
    unusualPercent: next(101),
    excludeUnknownHours: oneIn(5),
    pinnedPlaceIds: oneIn(2)
      ? []
      : [...new Set(Array.from({ length: 1 + next(3) }, () => `place-${next(placeCount)}`))],
    break: { required: oneIn(5) },
    requestedKindIds: oneIn(4) ? [TOWN_KINDS[next(TOWN_KINDS.length)] ?? 'kind-a'] : [],
    optionNumber: next(4),
    travel: {
      // Every time is one of paths without stairs, so that any member may rule them out.
      avoidsStairs: true,
      seconds: nodes.map((from, fromIndex) =>
        nodes.map((to, toIndex) => {
          if (fromIndex === toIndex) return 0;
          // The start always reaches the finish; among the rest a sparse town has gaps.
          if (sparse && fromIndex + toIndex > 1 && oneIn(10)) return null;
          const blocks = Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
          return blocks * secondsPerBlock + (oneIn(8) ? next(600) : 0);
        }),
      ),
    },
  });
}
