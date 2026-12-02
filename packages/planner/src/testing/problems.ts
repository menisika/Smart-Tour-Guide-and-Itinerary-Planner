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
      plannerConfigId: 'config-1',
    },
    candidates,
    travel: { avoidsStairs: false, seconds: evenTravel(candidates.length, 60) },
    ...overrides,
  };
}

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
