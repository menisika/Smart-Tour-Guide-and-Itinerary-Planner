/**
 * A small town as plain numbers, and the planning problem it gives.
 *
 * The generator of `@promenade/contracts/testing` draws a problem field by
 * field, which gives a dozen candidates at most and Routes of a stop or two.
 * A town is drawn as a street grid with Places on it — a few dozen — so that
 * a Route has many stops and every constraint has something to bind on. A
 * scenario of `scenarios.ts` then bends a town until it shows one thing.
 *
 * A town is laid out relative to the start of the Outing: hours are seconds
 * after the start, Places are positions in a list. `problemOf` turns it into
 * a problem of the contract. Themes and kinds are names that mean nothing; a
 * town belongs to no city.
 */
import {
  type BreakCandidate,
  type CandidateFlags,
  type Dealbreaker,
  dealbreakers,
  type Hours,
  partyPacePercent,
  type PartyMember,
  type PlaceCandidate,
  type PlaceStatus,
  type PlanningProblem,
  SCORE_SCALE,
  secondsAtPace,
} from '@promenade/contracts';
import { currentPlannerConfig } from '@promenade/planner/config';
import fc from 'fast-check';

export const MINUTE = 60;
export const HOUR = 3600;

export const THEME_IDS = ['theme-a', 'theme-b', 'theme-c', 'theme-d', 'theme-e', 'theme-f'];
/** The first kind is the common one: a town has more of it than of the others together. */
export const KIND_IDS = ['kind-a', 'kind-b', 'kind-c', 'kind-d'];
/** The kind that Routes leave out unless the request asks for it (`PLC-5`). */
export const KIND_LEFT_OUT = 'kind-left-out';

/** The side of the street grid, in blocks. */
const GRID = 12;
/** Identifiers are numbered so that their order as strings is not their order as numbers. */
const ID_STEP = 37;
const ID_COUNT = 1000;

/** A corner of the street grid, and how high it lies: walking up takes longer than down. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

/** An opening, in seconds after the start of the Outing; before it when negative. */
export interface IntervalSpec {
  readonly opensAfter: number;
  readonly length: number;
}

/** Known hours as their openings, or `null` for unknown hours. */
export type HoursSpec = readonly IntervalSpec[] | null;

export interface PlaceSpec {
  readonly spot: Spot;
  /** True when no path leads to the Place or from it. */
  readonly detached: boolean;
  readonly kind: string;
  readonly inside: boolean;
  readonly status: PlaceStatus;
  readonly visitSeconds: number;
  readonly hours: HoursSpec;
  readonly flags: Omit<CandidateFlags, 'inside'>;
  readonly themeScores: readonly { readonly themeId: string; readonly value: number }[];
  readonly popularity: number;
  readonly manual: boolean;
  /**
   * What a person sees the Place as, from its tags (S1.1-11); absent where
   * the tags say no more than the kind. A town drawn by `townArbitrary` has
   * none, so that its problems keep the bytes they had before.
   */
  readonly category?: string;
  /** True when no Source of popularity knows the Place; absent: one does. */
  readonly unknownPopularity?: boolean;
}

export interface BreakSpec {
  readonly spot: Spot;
  readonly detached: boolean;
  readonly visitSeconds: number;
  readonly hours: HoursSpec;
}

export type MemberSpec = Omit<PartyMember, 'memberId'>;

export interface TownSpec {
  readonly startAt: number;
  readonly start: Spot;
  readonly finish: Spot;
  /** True when no path leaves the start, or reaches the finish. */
  readonly startDetached: boolean;
  readonly finishDetached: boolean;
  readonly secondsPerBlock: number;
  /** Seconds one step of height adds to a walk up. */
  readonly climbSeconds: number;
  /**
   * Two candidates farther apart than this many blocks have no stored time,
   * as in the sparse matrix of a city; `null` when every pair has one. The
   * start always reaches the finish.
   */
  readonly cutOffBlocks: number | null;
  /** Where the numbering of identifiers begins. */
  readonly idOffset: number;
  readonly places: readonly PlaceSpec[];
  readonly breaks: readonly BreakSpec[];
  readonly members: readonly MemberSpec[];
  readonly timeBudgetSeconds: number;
  readonly bufferSeconds: number;
  readonly allowInside: boolean;
  readonly unusualPercent: number;
  readonly excludeUnknownHours: boolean;
  /** The pinned Places, by their position in `places`. */
  readonly pinned: readonly number[];
  readonly breakRequired: boolean;
  /** True when the Party would like a Break it did not ask for (S1.1-11); absent: false. */
  readonly breakWanted?: boolean;
  readonly requestedKindIds: readonly string[];
  readonly optionNumber: number;
  readonly avoidsStairs: boolean;
}

// ── From a town to a problem ────────────────────────────────────────────────

function numbered(spec: TownSpec, prefix: string, index: number): string {
  return `${prefix}-${String((spec.idOffset + index * ID_STEP) % ID_COUNT)}`;
}

/** The identifier of the Place at a position of `places`. */
export function placeIdAt(spec: TownSpec, index: number): string {
  return numbered(spec, 'place', index);
}

/** The identifier of the Break option at a position of `breaks`. */
export function breakIdAt(spec: TownSpec, index: number): string {
  return numbered(spec, 'break', index);
}

/** The nodes of the travel-time matrix: the start, the finish, the Places, the Break options. */
export const START = 0;
export const FINISH = 1;
export function placeNode(index: number): number {
  return index + 2;
}

interface Node {
  readonly spot: Spot;
  readonly detached: boolean;
}

function nodesOf(spec: TownSpec): Node[] {
  return [
    { spot: spec.start, detached: spec.startDetached },
    { spot: spec.finish, detached: spec.finishDetached },
    ...spec.places,
    ...spec.breaks,
  ];
}

function secondsBetween(spec: TownSpec, nodes: readonly Node[], from: number, to: number) {
  if (from === to) return 0;
  const a = nodes[from];
  const b = nodes[to];
  if (a === undefined || b === undefined || a.detached || b.detached) return null;

  const blocks = Math.abs(a.spot.x - b.spot.x) + Math.abs(a.spot.y - b.spot.y);
  const betweenEnds = from <= FINISH && to <= FINISH;
  if (spec.cutOffBlocks !== null && blocks > spec.cutOffBlocks && !betweenEnds) return null;

  return (
    blocks * spec.secondsPerBlock + Math.max(0, b.spot.height - a.spot.height) * spec.climbSeconds
  );
}

/** The time between two nodes at normal pace, or `null` when there is no path. */
export function travelSeconds(spec: TownSpec, from: number, to: number): number | null {
  return secondsBetween(spec, nodesOf(spec), from, to);
}

/** The pace of the town's Party, by the rule of the contract. */
export function paceOf(spec: TownSpec): number {
  return partyPacePercent({ members: spec.members });
}

/** A time stated at normal pace, as the town's Party takes it. */
export function paced(spec: TownSpec, seconds: number): number {
  return secondsAtPace(seconds, paceOf(spec));
}

/**
 * How long the Outing start → the Place → finish takes the Party, the visit
 * included and nothing waited for; `null` when a leg has no path.
 */
export function secondsVia(spec: TownSpec, index: number): number | null {
  const place = spec.places[index];
  const there = travelSeconds(spec, START, placeNode(index));
  const back = travelSeconds(spec, placeNode(index), FINISH);
  if (place === undefined || there === null || back === null) return null;
  return paced(spec, there) + paced(spec, place.visitSeconds) + paced(spec, back);
}

function hoursOf(startAt: number, hours: HoursSpec): Hours {
  if (hours === null) return { confidence: 'unknown' };
  return {
    confidence: 'known',
    intervals: hours.map(({ opensAfter, length }) => {
      const opensAt = Math.max(0, startAt + opensAfter);
      return { opensAt, closesAt: opensAt + Math.max(1, length) };
    }),
  };
}

/** The planning problem of a town, planned with the current configuration. */
export function problemOf(spec: TownSpec): PlanningProblem {
  const places = spec.places.map((place, index): PlaceCandidate => ({
    type: 'place',
    placeId: placeIdAt(spec, index),
    kind: place.kind,
    experience: place.inside ? 'inside' : 'outside',
    status: place.status,
    visitSeconds: place.visitSeconds,
    hours: hoursOf(spec.startAt, place.hours),
    // One attribute, stated twice: the flag follows the experience.
    flags: { ...place.flags, inside: place.inside },
    themeScores: place.themeScores,
    popularity: place.popularity,
    manual: place.manual,
    excludedByDefault: place.kind === KIND_LEFT_OUT,
    // Stated only where a town has them, so that the other problems keep their bytes.
    ...(place.category !== undefined && { category: place.category }),
    ...(place.unknownPopularity === true && { unknownPopularity: true }),
  }));
  const breaks = spec.breaks.map((option, index): BreakCandidate => ({
    type: 'break',
    breakId: breakIdAt(spec, index),
    visitSeconds: option.visitSeconds,
    hours: hoursOf(spec.startAt, option.hours),
  }));
  const members = spec.members.map((member, index): PartyMember => ({
    memberId: `member-${String(index + 1)}`,
    ...member,
  }));
  const nodes = nodesOf(spec);

  return {
    travelMode: 'foot',
    party: { members },
    startAt: spec.startAt,
    timeBudgetSeconds: spec.timeBudgetSeconds,
    bufferSeconds: spec.bufferSeconds,
    allowInside: spec.allowInside,
    unusualPercent: spec.unusualPercent,
    excludeUnknownHours: spec.excludeUnknownHours,
    pinnedPlaceIds: spec.pinned.map((index) => placeIdAt(spec, index)),
    break: {
      required: spec.breakRequired,
      ...(spec.breakWanted === true && { wanted: true }),
    },
    requestedKindIds: spec.requestedKindIds,
    optionNumber: spec.optionNumber,
    versions: {
      cityVersion: { cityId: 'city-1', versionId: 'version-1' },
      scoreVersions: ['scores-1'],
      plannerConfigId: currentPlannerConfig.id,
    },
    candidates: [...places, ...breaks],
    travel: {
      // One fact, stated twice: a member who rules out stairs gets times of paths without them.
      avoidsStairs:
        spec.avoidsStairs || members.some((member) => member.dealbreakers.includes('no-stairs')),
      seconds: nodes.map((_, from) => nodes.map((__, to) => secondsBetween(spec, nodes, from, to))),
    },
  };
}

// ── Drawing a town ──────────────────────────────────────────────────────────

/** True once in `chances`. */
const oneIn = (chances: number): fc.Arbitrary<boolean> =>
  fc.oneof(
    { weight: chances - 1, arbitrary: fc.constant(false) },
    { weight: 1, arbitrary: fc.constant(true) },
  );

const spotArbitrary: fc.Arbitrary<Spot> = fc.record({
  x: fc.nat(GRID - 1),
  y: fc.nat(GRID - 1),
  height: fc.nat(3),
});

/** A value for some of the themes: each theme has one once in `chances`. */
function themeValues(value: fc.Arbitrary<number>, chances: number) {
  const perhaps = fc.oneof(
    { weight: chances - 1, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: value },
  );
  return fc
    .array(perhaps, { minLength: THEME_IDS.length, maxLength: THEME_IDS.length })
    .map((values) =>
      THEME_IDS.flatMap((themeId, index) => {
        const drawn = values[index] ?? null;
        return drawn === null ? [] : [{ themeId, value: drawn }];
      }),
    );
}

/** Unknown hours, or one or two openings around the start of the Outing. */
const hoursArbitrary: fc.Arbitrary<HoursSpec> = fc.oneof(
  { weight: 3, arbitrary: fc.constant(null) },
  {
    weight: 2,
    arbitrary: fc.array(
      fc.record({
        opensAfter: fc.integer({ min: -2 * HOUR, max: 5 * HOUR }),
        length: fc.integer({ min: 15 * MINUTE, max: 6 * HOUR }),
      }),
      { minLength: 1, maxLength: 2 },
    ),
  },
);

const placeArbitrary: fc.Arbitrary<PlaceSpec> = fc.record({
  spot: spotArbitrary,
  detached: oneIn(25),
  kind: fc.oneof(
    { weight: 6, arbitrary: fc.constant(KIND_IDS[0] ?? 'kind-a') },
    { weight: 5, arbitrary: fc.constantFrom(...KIND_IDS) },
    { weight: 1, arbitrary: fc.constant(KIND_LEFT_OUT) },
  ),
  inside: oneIn(4),
  status: fc.oneof(
    { weight: 12, arbitrary: fc.constant<PlaceStatus>('open') },
    { weight: 1, arbitrary: fc.constant<PlaceStatus>('temporarily-closed') },
    { weight: 1, arbitrary: fc.constant<PlaceStatus>('permanently-closed') },
    { weight: 1, arbitrary: fc.constant<PlaceStatus>('unknown') },
  ),
  visitSeconds: fc.oneof(
    { weight: 14, arbitrary: fc.integer({ min: 4 * MINUTE, max: 30 * MINUTE }) },
    { weight: 1, arbitrary: fc.constant(0) },
  ),
  hours: hoursArbitrary,
  flags: fc.record({
    alcohol: oneIn(8),
    stairs: oneIn(8),
    paidEntry: oneIn(8),
    religious: oneIn(8),
    cemeteryOrMemorial: oneIn(8),
  }),
  themeScores: themeValues(fc.integer({ min: 0, max: SCORE_SCALE }), 3),
  popularity: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 100_000 })),
  manual: oneIn(6),
});

const breakArbitrary: fc.Arbitrary<BreakSpec> = fc.record({
  spot: spotArbitrary,
  detached: oneIn(25),
  visitSeconds: fc.integer({ min: 10 * MINUTE, max: 30 * MINUTE }),
  hours: hoursArbitrary,
});

/** A member who likes some themes, dislikes a few, and has `dealbreakerCount` Dealbreakers. */
export function memberArbitrary(
  dealbreakerCount: { readonly min: number; readonly max: number } = { min: 0, max: 1 },
): fc.Arbitrary<MemberSpec> {
  return fc.record({
    themeWeights: themeValues(
      fc.oneof(
        { weight: 3, arbitrary: fc.integer({ min: 200, max: SCORE_SCALE }) },
        { weight: 1, arbitrary: fc.integer({ min: -SCORE_SCALE, max: -200 }) },
      ),
      2,
    ),
    dealbreakers: fc.subarray<Dealbreaker>([...dealbreakers], {
      minLength: dealbreakerCount.min,
      maxLength: dealbreakerCount.max,
    }),
    pacePercent: fc.constantFrom(80, 100, 100, 125, 150),
  });
}

export interface TownKnobs {
  readonly places: { readonly min: number; readonly max: number };
  readonly breaks: { readonly min: number; readonly max: number };
  readonly members: { readonly min: number; readonly max: number };
  readonly budgetSeconds: { readonly min: number; readonly max: number };
  readonly member: fc.Arbitrary<MemberSpec>;
}

const DEFAULT_KNOBS: TownKnobs = {
  places: { min: 1, max: 30 },
  breaks: { min: 0, max: 3 },
  members: { min: 1, max: 3 },
  budgetSeconds: { min: 45 * MINUTE, max: 7 * HOUR },
  member: memberArbitrary(),
};

/** The positions among `count` that these draws pick, each once. */
export function positions(draws: readonly number[], count: number): number[] {
  return count === 0 ? [] : [...new Set(draws.map((draw) => draw % count))];
}

/**
 * A town with everything a plan can stumble on: opening hours in one or two
 * intervals, closures, Places that break a Dealbreaker, pins that may not
 * fit, pairs with no path, a walk that is longer uphill.
 */
export function townArbitrary(knobs: Partial<TownKnobs> = {}): fc.Arbitrary<TownSpec> {
  const { places, breaks, members, budgetSeconds, member } = { ...DEFAULT_KNOBS, ...knobs };

  return fc
    .record({
      startAt: fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
      start: spotArbitrary,
      finish: spotArbitrary,
      secondsPerBlock: fc.integer({ min: 30, max: 150 }),
      climbSeconds: fc.constantFrom(0, 0, 17, 40),
      cutOffBlocks: fc.oneof(
        { weight: 2, arbitrary: fc.constant(null) },
        { weight: 1, arbitrary: fc.integer({ min: 6, max: 16 }) },
      ),
      idOffset: fc.nat(ID_COUNT - 1),
      places: fc.array(placeArbitrary, {
        minLength: places.min,
        maxLength: places.max,
        size: 'max',
      }),
      breaks: fc.array(breakArbitrary, {
        minLength: breaks.min,
        maxLength: breaks.max,
        size: 'max',
      }),
      members: fc.array(member, { minLength: members.min, maxLength: members.max, size: 'max' }),
      timeBudgetSeconds: fc.integer(budgetSeconds),
      bufferPercent: fc.integer({ min: 0, max: 20 }),
      allowInside: oneIn(5).map((no) => !no),
      unusualPercent: fc.integer({ min: 0, max: 100 }),
      excludeUnknownHours: oneIn(5),
      pinDraws: fc.oneof(
        { weight: 4, arbitrary: fc.constant<number[]>([]) },
        { weight: 1, arbitrary: fc.array(fc.nat(ID_COUNT), { minLength: 1, maxLength: 2 }) },
      ),
      breakRequired: oneIn(6),
      requestedKindIds: fc.oneof(
        { weight: 3, arbitrary: fc.constant<string[]>([]) },
        { weight: 1, arbitrary: fc.constantFrom(...KIND_IDS, KIND_LEFT_OUT).map((kind) => [kind]) },
      ),
      optionNumber: fc.integer({ min: 0, max: 5 }),
      avoidsStairs: fc.boolean(),
    })
    .map(({ bufferPercent, pinDraws, ...town }) => ({
      ...town,
      startDetached: false,
      finishDetached: false,
      bufferSeconds: Math.ceil((town.timeBudgetSeconds * bufferPercent) / 100),
      pinned: positions(pinDraws, town.places.length),
    }));
}

// ── Bending a town ──────────────────────────────────────────────────────────

/**
 * The Place made into one nothing stands against: open, seen from outside,
 * with unknown hours, breaking no Dealbreaker, on the paths, of a kind that
 * Routes hold.
 */
export function cleared(place: PlaceSpec): PlaceSpec {
  return {
    ...place,
    detached: false,
    kind: place.kind === KIND_LEFT_OUT ? (KIND_IDS[0] ?? 'kind-a') : place.kind,
    inside: false,
    status: 'open',
    hours: null,
    flags: {
      alcohol: false,
      stairs: false,
      paidEntry: false,
      religious: false,
      cemeteryOrMemorial: false,
    },
  };
}

/** The town with the Place at `index` replaced by what `change` makes of it. */
export function withPlace(
  spec: TownSpec,
  index: number,
  change: (place: PlaceSpec) => PlaceSpec,
): TownSpec {
  return {
    ...spec,
    places: spec.places.map((place, at) => (at === index ? change(place) : place)),
  };
}

/** The openings that two lists of openings share, in the order of their start. */
export function sharedOpenings(
  first: readonly IntervalSpec[],
  second: readonly IntervalSpec[],
): IntervalSpec[] {
  const shared: IntervalSpec[] = [];
  for (const a of first) {
    for (const b of second) {
      const opensAfter = Math.max(a.opensAfter, b.opensAfter);
      const closesAfter = Math.min(a.opensAfter + a.length, b.opensAfter + b.length);
      if (closesAfter > opensAfter) shared.push({ opensAfter, length: closesAfter - opensAfter });
    }
  }
  return shared.sort((a, b) => a.opensAfter - b.opensAfter);
}
