import {
  FINISH_NODE,
  isBetterRanking,
  latestFinishAt,
  partyPacePercent,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
  type RouteStop,
  secondsAtPace,
  START_NODE,
  type StopWarning,
} from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';
import { barredPlaces, differsEnough, freePlaceIds, sharedAllowance } from './difference.ts';
import { leaningProblem, owedMember, partyKey, servableMembers, servesParty } from './party.ts';
import { preselectCandidates, type Preselection } from './preselect.ts';
import { profiledProblem, profileOf } from './profile.ts';
import { seededGenerator } from './random.ts';
import { type Ground, groundOf, type Timetable, timetableOf } from './schedule.ts';
import { searchRoute } from './search.ts';
import { reasonsOf } from './why.ts';

/**
 * Why a plan gave no Route:
 *
 * - `path` — the matrix has no time from the start to the finish;
 * - `walk-time` — the walk from the start to the finish alone takes longer
 *   than the time there is;
 * - `pinned-places` — a pinned Place is forbidden by the request, or the
 *   pinned Places have no order that is a Route;
 * - `break` — the pinned Places fit, the Break the request asks for does not;
 * - `place` — everything that must be on the Route fits, and no Place does: a
 *   walk from the start to the finish alone is not an Outing (`RTE-11`).
 */
export type Failure =
  | { readonly found: false; readonly missing: 'path' | 'walk-time' }
  | {
      readonly found: false;
      readonly missing: 'pinned-places' | 'break' | 'place';
      /** What the plan worked on, for the reason of the answer (`RTE-10`). */
      readonly preselection: Preselection;
    };

/** One option as it was planned. */
export interface PlannedOption {
  readonly found: true;
  readonly route: PlannedRoute;
  /** The Places of the Route that are not pinned: what options are told apart by. */
  readonly free: readonly string[];
}

/**
 * How far a plan goes. A `probe` only finds out whether the problem has a
 * Route with a Place: it seats what must be on the Route and one Place, and
 * leaves the search out. Whether a Route exists never depends on the search,
 * which only makes a Route that exists better.
 */
export type Effort = 'route' | 'probe';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/** What a probe holds the search to: no shaking, and one move — the first Place. */
const PROBE = { iterations: 0, maxMoves: 1 } as const;

/** The warnings a stop at this Place carries (`RTE-13`, §4.3). */
export function warningsOf(place: PlaceCandidate): StopWarning[] {
  const warnings: StopWarning[] = [];
  if (place.experience === 'inside' && place.hours.confidence === 'unknown') {
    warnings.push('unknown-hours');
  }
  if (place.status === 'temporarily-closed') warnings.push('temporarily-closed');
  return warnings;
}

function stopsOf(
  planned: PlanningProblem,
  config: PlannerConfig,
  ground: Ground,
  timetable: Timetable,
): RouteStop[] {
  return timetable.stops.flatMap((timed): RouteStop[] => {
    const source = ground.stops[timed.stopIndex]?.source;
    if (source === undefined) return [];

    const times = {
      arriveAt: timed.arriveAt,
      visitStartAt: timed.visitStartAt,
      departAt: timed.departAt,
    };
    // A Break is reserved time at one of the options: it carries no reason,
    // because nothing is recommended there (specification §3.2).
    if ('option' in source) return [{ type: 'break', breakId: source.option.breakId, ...times }];

    return [
      {
        type: 'place',
        placeId: source.place.placeId,
        ...times,
        warnings: warningsOf(source.place),
        why: reasonsOf(planned, source, config),
      },
    ];
  });
}

function holdsPlace(ground: Ground, timetable: Timetable): boolean {
  return timetable.stops.some((timed) => ground.stops[timed.stopIndex]?.isBreak === false);
}

/**
 * Plans once: one preselection, one search, one Route.
 *
 * `request` is the problem as it was asked; `planned` is the same problem as
 * the option plans it — with the lean and the time of its profile — and
 * `barred` are the Places it may not hold. The Route is stated for the
 * request: its start, its Travel Mode.
 *
 * 1. The walk from the start to the finish has to exist and to fit.
 * 2. The candidates are reduced by the fixed rule of the preselection. A
 *    pinned Place the request itself forbids ends the plan there.
 * 3. The iterated local search builds the Route over what is left. A Place
 *    within the configured walk of the start does not open it unless it is
 *    pinned — where that leaves the Route without a Place, the search runs
 *    again without the rule: a Place at the door is better than none
 *    (`RTE-11`). Where `capped`, the Route holds at most the configured share
 *    of the Places the search works on besides the pinned ones, and one at
 *    least: the first option leaves the others Places of their own.
 * 4. A Route that lasts longer than the configured length gets a Break even
 *    when none was asked for (`RTE-5`): the search runs once more with a Break
 *    that must be on the Route. Where no Break option fits, or the Break
 *    would leave the Route without a single Place, the Route without one
 *    stands — only a Break the request asks for can leave a problem without
 *    a Route.
 * 5. A Route holds a Place. Where none fits, the plan says so and gives none.
 */
export function planOnce(
  request: PlanningProblem,
  planned: PlanningProblem,
  config: PlannerConfig,
  seed: number,
  optionNumber: number,
  barred: ReadonlySet<string>,
  effort: Effort,
  capped: boolean,
  /**
   * The problem whose weights the preselection and the search work with:
   * `planned` with the weights of a member of the Party leaned on
   * (`party.ts`). The Route's reasons are still those of `planned`.
   */
  leaning: PlanningProblem = planned,
): PlannedOption | Failure {
  const direct = planned.travel.seconds[START_NODE]?.[FINISH_NODE] ?? null;
  if (direct === null) return { found: false, missing: 'path' };

  const walkEndsAt = planned.startAt + secondsAtPace(direct, partyPacePercent(planned.party));
  if (walkEndsAt > latestFinishAt(planned)) return { found: false, missing: 'walk-time' };

  const preselection = preselectCandidates(leaning, config, barred);
  if (preselection.blockedPins.length > 0) {
    return { found: false, missing: 'pinned-places', preselection };
  }

  const ground = groundOf(leaning, preselection, config.monotony.countedOver);
  // Worth is summed over the members of the Party, and so is what monotony
  // costs: it weighs the same against worth for one member as for three.
  const monotonyPenalty =
    config.monotony.penalty === null
      ? null
      : config.monotony.penalty * planned.party.members.length;
  const freeCount = preselection.places.filter((entry) => !entry.pinned).length;
  const maxFreePlaces = capped
    ? Math.max(1, Math.trunc((freeCount * config.options.firstMaxSharePercent) / PERCENT))
    : freeCount;
  const search = (mustBreak: boolean, firstStopMinWalkSeconds: number) =>
    searchRoute(
      ground,
      {
        ...config.search,
        ...(effort === 'probe' ? PROBE : {}),
        runLength: config.monotony.runLength,
        monotonyPenalty,
        mustBreak,
        firstStopMinWalkSeconds,
        maxFreePlaces,
      },
      seededGenerator(seed, optionNumber),
    );
  const timed = (order: readonly number[]): Timetable => {
    const table = timetableOf(ground, order);
    if (table === null) throw new Error('The search answered with an order that is no Route.');
    return table;
  };

  let door = config.stops.firstStopMinWalkSeconds;
  let first = search(request.break.required, door);
  if (!first.found) return { found: false, missing: first.missing, preselection };
  if (door > 0 && !holdsPlace(ground, timed(first.order))) {
    door = 0;
    first = search(request.break.required, door);
    if (!first.found) return { found: false, missing: first.missing, preselection };
  }

  let timetable = timed(first.order);
  if (!holdsPlace(ground, timetable)) return { found: false, missing: 'place', preselection };

  // A long Outing gets a Break, and so does one whose Party would like one
  // (`wanted`): it is tried, and kept where the Route still holds a Place.
  const isLong = timetable.finishAt - planned.startAt > config.breaks.afterSeconds;
  const wanted = isLong || request.break.wanted === true;
  if (effort === 'route' && wanted && !request.break.required && preselection.breaks.length > 0) {
    const withBreak = search(true, door);
    const second = withBreak.found ? timetableOf(ground, withBreak.order) : null;
    // A Break may cost the Route a Place or two, never all of them.
    if (second !== null && holdsPlace(ground, second)) timetable = second;
  }

  const route: PlannedRoute = {
    origin: 'planner',
    travelMode: request.travelMode,
    optionNumber,
    character: profileOf(config, optionNumber, request).character,
    startAt: request.startAt,
    stops: stopsOf(planned, config, ground, timetable),
    legs: [
      ...timetable.stops.map((timed) => ({ travelSeconds: timed.travelSeconds })),
      { travelSeconds: timetable.lastLegSeconds },
    ],
    finishAt: timetable.finishAt,
  };
  return { found: true, route, free: freePlaceIds(request, route) };
}

/**
 * Plans once for a Party of several members (`PTY-7`; ADR-0006, points 4 and
 * 5): in rounds, as `party` of the configuration says.
 *
 * The first round is the plan of {@link planOnce}, leaning to nobody — or,
 * for an option after the first, to the member with a stake the options
 * before it served least, so that each member finds an option that leans
 * their way (§4.8, rules). Each round after it leans further to the member
 * some Place could serve that the Route of the round before served least. Of
 * the Routes the rounds found, the best by `partyKey` is kept: for the first
 * option, the satisfaction of the least satisfied member, then of the next,
 * then the total; for an option after it, the satisfaction of the member it
 * leans to first. A tie keeps the earlier round.
 *
 * Every round plans the same problem with other weights, so every Route it
 * gives keeps every member's Dealbreakers (`PTY-7`, step 1): only what the
 * search prefers changes, never what it may do. The reasons of the Route are
 * those of `planned`, with nobody leaned on.
 */
function planForParty(
  request: PlanningProblem,
  planned: PlanningProblem,
  config: PlannerConfig,
  seed: number,
  optionNumber: number,
  barred: ReadonlySet<string>,
  capped: boolean,
  earlier: readonly PlannedOption[],
): PlannedOption | Failure {
  const rounds = config.party?.rounds ?? 0;
  const lean = config.party?.leanPercent ?? 0;
  const servable = servableMembers(request);
  const owed = earlier.length === 0 ? null : owedMember(request, earlier);
  const boosts = new Map<string, number>();
  if (owed !== null) boosts.set(owed, lean);

  let best: { readonly option: PlannedOption; readonly key: readonly number[] } | null = null;
  for (let round = 0; round <= rounds; round += 1) {
    const option = planOnce(
      request,
      planned,
      config,
      seed,
      optionNumber,
      barred,
      'route',
      capped,
      leaningProblem(planned, boosts),
    );
    if (!option.found) {
      // Whether a Route exists does not depend on the weights; a later round
      // that found none has nothing to add.
      if (best === null) return option;
      break;
    }
    const { key, least } = partyKey(request, option.route, owed, servable);
    if (best === null || isBetterRanking(key, best.key)) best = { option, key };
    if (least === null) break;
    boosts.set(least, (boosts.get(least) ?? 0) + lean);
  }
  if (best === null) throw new Error('A Party was planned in no round.');
  return best.option;
}

/**
 * True when an option after the first is a stub of it (ADR-0006, point 5):
 * it takes less time from the start to the finish than the configured share
 * of the first's. The Places are not counted: an hour in one museum is an
 * outing of its own beside six short stops.
 */
export function isStubOf(config: PlannerConfig, route: PlannedRoute, first: PlannedRoute): boolean {
  const share = config.options.minPercentOfFirst;
  return (route.finishAt - route.startAt) * PERCENT < share * (first.finishAt - first.startAt);
}

/**
 * Plans the option of a request with this number, given the options before
 * it, in the order of their numbers (`RTE-7`, `RTE-8`; ADR-0006, point 5).
 *
 * The first option holds at most the configured share of the Places the
 * search works on, so that the options after it have Places of their own.
 *
 * Every other option is the request planned by its profile and seeded by its
 * number, and it has to differ enough from every option before it
 * ({@link differsEnough}) without being a stub of the first ({@link isStubOf}).
 * It is searched for in at most as many plans as the
 * configuration says, each of which leaves it fewer Places of the options
 * before:
 *
 * 1. of each of them, the part two options may share — the Places its own
 *    profile likes best;
 * 2. no more than the Route just found shows is allowed: the same part of
 *    its own free Places, and fewer than before in any case;
 * 3. the last plan shares nothing.
 *
 * A profile that takes less than the whole time is planned in that share
 * first, and in the whole time where that gave nothing, or a stub: what must
 * be on the Route may not fit into less. A stub is never made bigger by
 * leaving the option fewer Places, so it ends the plans in that time.
 *
 * The answer is the option; or, for the first option, why the request has no
 * Route; or `null` when Routes exist and none of them is different enough.
 * Nothing here is drawn from anywhere but the seed and the option number, so
 * the same number always gives the same Route.
 */
export function planOption(
  request: PlanningProblem,
  config: PlannerConfig,
  seed: number,
  optionNumber: number,
  earlier: readonly PlannedOption[],
  effort: Effort = 'route',
): PlannedOption | Failure | null {
  const profile = profileOf(config, optionNumber, request);
  const earlierFree = earlier.map((option) => option.free);
  const first = earlier[0]?.route ?? null;
  let failure: Failure | null = null;

  for (const tight of profile.timeSharePercent < 100 ? [true, false] : [false]) {
    const planned = profiledProblem(request, profile, tight);
    let cap = Number.MAX_SAFE_INTEGER;

    for (let attempt = 1; attempt <= config.options.attempts; attempt += 1) {
      if (attempt === config.options.attempts) cap = 0;

      const barred = barredPlaces(planned, config, earlierFree, cap);
      const option =
        effort === 'route' && servesParty(config, request)
          ? planForParty(
              request,
              planned,
              config,
              seed,
              optionNumber,
              barred,
              first === null,
              earlier,
            )
          : planOnce(request, planned, config, seed, optionNumber, barred, effort, first === null);
      if (!option.found) {
        failure = option;
        break;
      }
      if (differsEnough(config, option.free, earlierFree)) {
        if (first === null || !isStubOf(config, option.route, first)) return option;
        break;
      }
      if (cap === 0) break;

      // What the options before it left this one at most. Where that was
      // nothing, the next plan would be this one again.
      const left = earlierFree.reduce(
        (most, free) => Math.max(most, Math.min(cap, sharedAllowance(config, free.length))),
        0,
      );
      if (left === 0) break;
      // Less than that from now on, and no more than a Route of this length may share.
      cap = Math.min(left - 1, sharedAllowance(config, option.free.length));
    }
  }

  return earlier.length === 0 ? failure : null;
}
