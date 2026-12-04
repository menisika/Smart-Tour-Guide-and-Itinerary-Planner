import { coreOrder } from './core.ts';
import { runExcess } from './monotony.ts';
import type { Generator } from './random.ts';
import {
  earliestVisitStart,
  FINISH_POINT,
  finishAtOf,
  type Ground,
  type GroundStop,
  latestVisitStart,
  NONE,
  START_POINT,
  stopPoint,
  timetableOf,
  travelBetween,
} from './schedule.ts';

/** The numbers one run of the search is held to; all but the last three come from the configuration. */
export interface SearchRules {
  /** The most Places of one run in a row before monotony is counted (`RTE-15`). */
  readonly runLength: number;
  /**
   * What each Place beyond the run length takes from the worth of a Route;
   * `null`: fewer such Places is better before anything else is weighed
   * (`planner-1`). See {@link isBetter}.
   */
  readonly monotonyPenalty: number | null;
  /** How many times the Route is shaken and improved again. */
  readonly iterations: number;
  /** After this many iterations that found nothing better, the search goes back to its best Route. */
  readonly returnAfter: number;
  /** The most stops one shake takes off the Route. */
  readonly maxRemoved: number;
  /** The most moves one improvement of the Route takes. */
  readonly maxMoves: number;
  /** The most steps of the exact search for an order of the pinned Places. */
  readonly coreSteps: number;
  /** True when the Route must hold a Break (`RTE-5`). */
  readonly mustBreak: boolean;
  /**
   * A Place this close to the start or closer, in seconds of walking at
   * normal pace, does not open the Route unless it is pinned; 0: any Place
   * may (`planner-1`).
   */
  readonly firstStopMinWalkSeconds: number;
  /** The most Places the Route holds besides the pinned ones. */
  readonly maxFreePlaces: number;
}

/**
 * What a search ends with: the order of the stops of its best Route, by their
 * positions in the ground, or what could not be put on any Route — the pinned
 * Places named, or the Break.
 */
export type SearchOutcome =
  | { readonly found: true; readonly order: readonly number[] }
  | {
      readonly found: false;
      readonly missing: 'pinned-places';
      readonly stopIndexes: readonly number[];
    }
  | { readonly found: false; readonly missing: 'break' };

/** What two Routes are compared by. */
export interface RouteCounts {
  /** Places in a run beyond the run length. */
  readonly excess: number;
  /** The sum of the scores of the Places for the request. */
  readonly worth: number;
  readonly places: number;
  readonly finishAt: number;
}

/**
 * True when the first Route is better than the second. See {@link searchRoute}.
 *
 * With no `penalty`: less monotony; then a Place over none; then the greater
 * worth; then more Places; then the earlier finish.
 *
 * With a `penalty`: a Place over none; then the greater worth less the
 * penalty for each Place beyond the run length; then less monotony; then
 * more Places; then the earlier finish.
 */
export function isBetter(a: RouteCounts, b: RouteCounts, penalty: number | null = null): boolean {
  if (penalty === null) {
    if (a.excess !== b.excess) return a.excess < b.excess;
    if (a.places > 0 !== b.places > 0) return a.places > 0;
    if (a.worth !== b.worth) return a.worth > b.worth;
  } else {
    if (a.places > 0 !== b.places > 0) return a.places > 0;
    const ahead = a.worth - penalty * a.excess - (b.worth - penalty * b.excess);
    if (ahead !== 0) return ahead > 0;
    if (a.excess !== b.excess) return a.excess < b.excess;
  }
  if (a.places !== b.places) return a.places > b.places;
  return a.finishAt < b.finishAt;
}

/**
 * Builds one Route by an iterated local search (ADR-0006, points 1–3).
 *
 * **What is searched.** An order of stops out of the ground. Every order the
 * search holds is a Route: each leg has a path, each visit lies inside one
 * opening interval, the finish is reached by the budget less the buffer, the
 * pinned Places are on it, and so is one Break when one is due.
 *
 * A Place close to the start does not open the Route unless it is pinned,
 * where the rules say how close; and the Route holds no more Places besides
 * the pinned ones than the rules allow.
 *
 * **What is better** ({@link isBetter}). Where the rules put no price on
 * monotony (`planner-1`), of two Routes, in this order and each only when the
 * one before is equal:
 *
 * 1. fewer Places in a run beyond the run length (`RTE-15`);
 * 2. a Route with a Place over the walk alone (`RTE-11`);
 * 3. the greater sum of the worths of its Places for the request;
 * 4. more Places;
 * 5. the earlier finish.
 *
 * So monotony is never bought with a score. Where the rules price it
 * (ADR-0006, point 3), monotony is weighed against worth instead: a Route
 * with a Place over the walk alone, then the greater worth less the penalty
 * for each Place beyond the run length, then less monotony, more Places and
 * the earlier finish — more of the same costs, and a Place that is worth more
 * than that still comes. Either way a Place the Party dislikes on balance is
 * taken only where the Route would otherwise hold no Place, and a Place worth
 * nothing still fills time that is free.
 *
 * **How.** The pinned Places are seated first, each where it adds the least
 * time, and by an exact search over their orders when that fails. Then the
 * Route is improved until no move helps — insert a Place, exchange a stop for
 * one outside the Route, take a Place out of a run, reverse a stretch
 * (two-opt), swap two stops. No move opens the Route at the door or passes
 * the most Places it may hold. Then, as many times as the budget says: a few
 * consecutive stops are taken off (the perturbation), kept out while the
 * others get their chance at the time set free, and the Route is improved
 * again. The search always walks on from the new Route and keeps the best one
 * aside; after a number of iterations without a better one it returns to it.
 *
 * **Reproducible** (`NFR-2`). The budget is counted in iterations, never in
 * time. The only chance is the seeded generator. Stops are tried in the order
 * of the ground — rank, then Place identifier — and a later one replaces an
 * earlier one only when it is strictly better, so every tie is broken the
 * same way everywhere.
 */
export function searchRoute(ground: Ground, rules: SearchRules, random: Generator): SearchOutcome {
  const { stops, placeCount, startAt, deadline } = ground;
  const stopCount = stops.length;

  const stopAt = (stopIndex: number): GroundStop => {
    const stop = stops[stopIndex];
    if (stop === undefined) throw new RangeError(`The ground has no stop ${stopIndex}.`);
    return stop;
  };
  /** A Break on the Route is there because it must be, and a pinned Place likewise. */
  const mustStay = (stop: GroundStop): boolean => stop.pinned || stop.isBreak;
  /** A Place the search chose itself, which the most Places of the rules count. */
  const isFree = (stop: GroundStop): boolean => !stop.pinned && !stop.isBreak;
  const over = (run: number): number => Math.max(0, run - rules.runLength);
  const penalty = rules.monotonyPenalty;
  /** A Place too close to the start to open the Route. */
  const atTheDoor = (stop: GroundStop): boolean =>
    rules.firstStopMinWalkSeconds > 0 &&
    isFree(stop) &&
    stop.walkFromStart !== NONE &&
    stop.walkFromStart <= rules.firstStopMinWalkSeconds;
  /**
   * True when the first Place of the order — the first stop that is not a
   * Break — is at the door: a Break before it does not take it from the door.
   */
  const opensAtTheDoor = (next: readonly number[]): boolean => {
    for (const stopIndex of next) {
      const stop = stopAt(stopIndex);
      if (!stop.isBreak) return atTheDoor(stop);
    }
    return false;
  };

  // ── The Route being worked on ─────────────────────────────────────────────

  let order: number[] = [];
  const onRoute = stops.map(() => false);
  /** When the Party leaves the stop at each position. */
  let depart: number[] = [];
  /**
   * The latest arrival at each position that keeps every later stop and the
   * finish in time; at the position after the last stop, the deadline. With
   * it, whether a stop fits at a position is settled without scheduling the
   * rest of the Route.
   */
  let latest: number[] = [deadline];
  /**
   * The time there is for a stop put before each position: from the leaving
   * of the stop before it to the latest arrival at the one after. A visit
   * longer than that fits there with no leg at all, so most positions of a
   * full Route are passed over at one comparison.
   */
  let room: number[] = [deadline - startAt];
  /** The length of the run that ends just before each position, and of the one that starts at it. */
  let runBefore: number[] = [0];
  let runAfter: number[] = [0];
  let excess = 0;
  let worth = 0;
  let places = 0;
  /** The Places of the Route that are not pinned. */
  let free = 0;
  /** The position of the first Place of the Route; the length of the Route where it holds none. */
  let firstPlace = 0;
  let finishAt = NONE;
  /** True once no reversal and no swap makes this Route better, so that none is tried twice. */
  let reordered = false;

  const pointAt = (position: number): number => {
    if (position < 0) return START_POINT;
    if (position >= order.length) return FINISH_POINT;
    return stopPoint(order[position] ?? 0);
  };
  const kindAt = (position: number): number =>
    position < 0 || position >= order.length ? NONE : stopAt(order[position] ?? 0).runKind;
  const leftAt = (position: number): number =>
    position < 0 ? startAt : (depart[position] ?? startAt);

  /** Makes `next` the Route and counts everything the moves read. `next` is a Route. */
  const settle = (next: readonly number[]): void => {
    for (const stopIndex of order) onRoute[stopIndex] = false;
    order = [...next];
    const length = order.length;

    depart = [];
    worth = 0;
    places = 0;
    free = 0;
    let at = startAt;
    let point = START_POINT;
    for (const stopIndex of order) {
      const stop = stopAt(stopIndex);
      onRoute[stopIndex] = true;
      const arriveAt = at + travelBetween(ground, point, stopPoint(stopIndex));
      at = earliestVisitStart(stop, arriveAt) + stop.visitSeconds;
      point = stopPoint(stopIndex);
      depart.push(at);
      worth += stop.worth;
      if (!stop.isBreak) places += 1;
      if (isFree(stop)) free += 1;
    }
    finishAt = at + travelBetween(ground, point, FINISH_POINT);
    firstPlace = order.findIndex((stopIndex) => !stopAt(stopIndex).isBreak);
    if (firstPlace === NONE) firstPlace = length;

    latest = order.map(() => NONE);
    latest.push(deadline);
    for (let position = length - 1; position >= 0; position -= 1) {
      const stopIndex = order[position] ?? 0;
      const onward = travelBetween(ground, stopPoint(stopIndex), pointAt(position + 1));
      latest[position] = latestVisitStart(
        stopAt(stopIndex),
        (latest[position + 1] ?? NONE) - onward,
      );
    }

    room = latest.map((arriveBy, position) => arriveBy - leftAt(position - 1));
    reordered = false;

    excess = 0;
    runBefore = [0];
    for (let position = 0; position < length; position += 1) {
      const kind = kindAt(position);
      const run =
        kind === NONE ? 0 : kind === kindAt(position - 1) ? (runBefore[position] ?? 0) + 1 : 1;
      runBefore.push(run);
      if (run > rules.runLength) excess += 1;
    }
    runAfter = order.map(() => 0);
    runAfter.push(0);
    for (let position = length - 1; position >= 0; position -= 1) {
      const kind = kindAt(position);
      runAfter[position] =
        kind === NONE ? 0 : kind === kindAt(position + 1) ? (runAfter[position + 1] ?? 0) + 1 : 1;
    }
  };

  const counts = (): RouteCounts => ({ excess, worth, places, finishAt });

  /** True when a Route with these counts is better than the one being worked on. */
  const improves = (
    otherExcess: number,
    otherWorth: number,
    otherPlaces: number,
    otherFinishAt: number,
  ): boolean =>
    isBetter(
      { excess: otherExcess, worth: otherWorth, places: otherPlaces, finishAt: otherFinishAt },
      counts(),
      penalty,
    );

  /**
   * True when putting a Place of this worth on the Route, with this change to
   * the count of monotony, makes the Route better: by {@link isBetter}, with
   * the time it adds left aside.
   */
  const gains = (stopWorth: number, change: number): boolean => {
    if (places === 0) return true;
    if (penalty === null) return change < 0 || (change === 0 && stopWorth >= 0);
    const ahead = stopWorth - penalty * change;
    return ahead > 0 || (ahead === 0 && change <= 0);
  };

  /** What putting a stop of this kind before `position` does to the count of monotony. */
  const excessChange = (position: number, kind: number): number => {
    const kindBefore = kindAt(position - 1);
    const kindAfter = kindAt(position);
    const before = runBefore[position] ?? 0;
    const after = runAfter[position] ?? 0;

    const apart = over(before) + over(after);
    const now = kindBefore !== NONE && kindBefore === kindAfter ? over(before + after) : apart;
    if (kind === NONE) return apart - now;

    const joinsBefore = kindBefore === kind;
    const joinsAfter = kindAfter === kind;
    const joined = 1 + (joinsBefore ? before : 0) + (joinsAfter ? after : 0);
    return over(joined) + (joinsBefore ? 0 : over(before)) + (joinsAfter ? 0 : over(after)) - now;
  };

  // ── Where a stop fits ─────────────────────────────────────────────────────

  /** What {@link seat} found: the position, what it does to monotony, the time it adds. */
  let seatAt = NONE;
  let seatExcess = 0;
  let seatShift = 0;

  /**
   * Finds the position at which the stop adds the least to monotony and then
   * the least time, the earliest of equal ones; says whether there is one.
   *
   * A stop that must be on the Route takes any position it fits at. Any other
   * takes only one that makes the Route better ({@link gains}): without a
   * price on monotony it may not add to monotony, and a Place of negative
   * worth comes only to take away from monotony or to a Route that holds no
   * Place; with one, what it adds to monotony is weighed against its worth.
   * A Place at the door does not come before the first Place of the Route,
   * and none comes once the Route holds the most Places it may.
   */
  const seat = (stopIndex: number, must: boolean): boolean => {
    const stop = stopAt(stopIndex);
    const point = stopPoint(stopIndex);
    seatAt = NONE;
    if (!must && isFree(stop) && free >= rules.maxFreePlaces) return false;

    for (let position = 0; position <= order.length; position += 1) {
      if (stop.visitSeconds > (room[position] ?? NONE)) continue;
      if (position <= firstPlace && atTheDoor(stop)) continue;

      const pointBefore = pointAt(position - 1);
      const pointAfter = pointAt(position);
      const left = leftAt(position - 1);

      const there = travelBetween(ground, pointBefore, point);
      if (there === NONE) continue;
      const visitStartAt = earliestVisitStart(stop, left + there);
      if (visitStartAt === NONE) continue;
      const onward = travelBetween(ground, point, pointAfter);
      if (onward === NONE) continue;
      const arriveAfter = visitStartAt + stop.visitSeconds + onward;
      if (arriveAfter > (latest[position] ?? NONE)) continue;

      const change = excessChange(position, stop.runKind);
      if (!must && !gains(stop.worth, change)) continue;

      const shift = arriveAfter - left - travelBetween(ground, pointBefore, pointAfter);
      if (seatAt === NONE || change < seatExcess || (change === seatExcess && shift < seatShift)) {
        seatAt = position;
        seatExcess = change;
        seatShift = shift;
      }
    }
    return seatAt !== NONE;
  };

  const withStopAt = (stopIndex: number, position: number): number[] => [
    ...order.slice(0, position),
    stopIndex,
    ...order.slice(position),
  ];

  // ── The moves ─────────────────────────────────────────────────────────────

  /**
   * Insert: puts on the Route the Place outside it that helps most — without
   * a price on monotony first by what it does to monotony, then by its worth
   * for each second it adds; with one by its worth less that price for each
   * second it adds —, then by the fewer seconds, at its best position. Says
   * whether it did.
   */
  const insertBest = (barred: readonly boolean[]): boolean => {
    let pick = NONE;
    let pickAt = 0;
    let pickExcess = 0;
    let pickCost = 0;
    let pickValue = 0;

    for (let stopIndex = 0; stopIndex < placeCount; stopIndex += 1) {
      if (onRoute[stopIndex] === true || barred[stopIndex] === true) continue;
      if (!seat(stopIndex, false)) continue;

      // A second more than the time added, so that a stop on the way, which
      // adds none, still has a worth for each second.
      const cost = Math.max(seatShift, 0) + 1;
      const stopWorth = stopAt(stopIndex).worth;
      const value = penalty === null ? stopWorth : stopWorth - penalty * seatExcess;
      // Two values per second are compared by their cross products, which
      // stay whole numbers.
      const ahead = value * pickCost - pickValue * cost;
      const lessMonotony = penalty === null ? pickExcess - seatExcess : 0;
      if (
        pick === NONE ||
        lessMonotony > 0 ||
        (lessMonotony === 0 && (ahead > 0 || (ahead === 0 && cost < pickCost)))
      ) {
        pick = stopIndex;
        pickAt = seatAt;
        pickExcess = seatExcess;
        pickCost = cost;
        pickValue = value;
      }
    }

    if (pick === NONE) return false;
    settle(withStopAt(pick, pickAt));
    return true;
  };

  /**
   * Swap with the outside: exchanges a stop of the Route for one outside it —
   * a Place for a Place, a Break option for another — when the Route is better
   * for it. Pinned Places stay, and a Place at the door does not become the
   * first Place. Says whether it did.
   */
  const exchangeOne = (barred: readonly boolean[]): boolean => {
    for (let position = 0; position < order.length; position += 1) {
      const leaving = order[position] ?? 0;
      const leavingStop = stopAt(leaving);
      if (leavingStop.pinned) continue;

      const pointBefore = pointAt(position - 1);
      const pointAfter = pointAt(position + 1);
      const left = leftAt(position - 1);
      const arrivedAfter = leftAt(position) + travelBetween(ground, stopPoint(leaving), pointAfter);
      const roomHere = (latest[position + 1] ?? NONE) - left;
      const from = leavingStop.isBreak ? placeCount : 0;
      const until = leavingStop.isBreak ? stopCount : placeCount;

      for (let stopIndex = from; stopIndex < until; stopIndex += 1) {
        const stop = stopAt(stopIndex);
        // With no monotony to take away, a lesser worth cannot help — and the
        // Places stand in the order of their worth, so none after this one can.
        if (excess === 0 && stop.worth < leavingStop.worth) break;
        if (onRoute[stopIndex] === true || barred[stopIndex] === true) continue;
        if (stop.visitSeconds > roomHere) continue;
        if (position === firstPlace && atTheDoor(stop)) continue;

        const point = stopPoint(stopIndex);
        const there = travelBetween(ground, pointBefore, point);
        if (there === NONE) continue;
        const visitStartAt = earliestVisitStart(stop, left + there);
        if (visitStartAt === NONE) continue;
        const onward = travelBetween(ground, point, pointAfter);
        if (onward === NONE) continue;
        const arriveAfter = visitStartAt + stop.visitSeconds + onward;
        if (arriveAfter > (latest[position + 1] ?? NONE)) continue;
        // Nor can an equal worth that brings the Party on no earlier.
        if (excess === 0 && stop.worth === leavingStop.worth && arriveAfter >= arrivedAfter) {
          continue;
        }

        const trial = [...order];
        trial[position] = stopIndex;
        const trialFinishAt = finishAtOf(ground, trial);
        if (trialFinishAt === NONE) continue;
        const trialWorth = worth - leavingStop.worth + stop.worth;
        if (
          improves(runExcess(ground, trial, rules.runLength), trialWorth, places, trialFinishAt)
        ) {
          settle(trial);
          return true;
        }
      }
    }
    return false;
  };

  /**
   * Remove: takes off the first Place whose leaving lessens monotony — and,
   * with a price on it, makes the Route better for that. Says whether it did.
   */
  const removeOne = (): boolean => {
    for (let position = 0; position < order.length; position += 1) {
      const leaving = stopAt(order[position] ?? 0);
      if (mustStay(leaving)) continue;

      const trial = order.filter((_, index) => index !== position);
      if (opensAtTheDoor(trial)) continue;
      const trialFinishAt = finishAtOf(ground, trial);
      if (trialFinishAt === NONE) continue;
      const trialExcess = runExcess(ground, trial, rules.runLength);
      if (
        penalty === null
          ? trialExcess < excess
          : trialExcess < excess &&
            improves(trialExcess, worth - leaving.worth, places - 1, trialFinishAt)
      ) {
        settle(trial);
        return true;
      }
    }
    return false;
  };

  /**
   * Two-opt and swap: reverses a stretch of the Route, or lets two of its
   * stops change places, when the same stops then make a better Route — less
   * monotony, or as much and an earlier finish. Says whether it did.
   */
  const reorderOne = (): boolean => {
    if (reordered) return false;

    const accept = (trial: readonly number[]): boolean => {
      if (opensAtTheDoor(trial)) return false;
      const trialFinishAt = finishAtOf(ground, trial);
      if (trialFinishAt === NONE) return false;
      if (!improves(runExcess(ground, trial, rules.runLength), worth, places, trialFinishAt)) {
        return false;
      }
      settle(trial);
      return true;
    };

    for (let first = 0; first < order.length - 1; first += 1) {
      for (let last = first + 1; last < order.length; last += 1) {
        const reversed = [
          ...order.slice(0, first),
          ...order.slice(first, last + 1).reverse(),
          ...order.slice(last + 1),
        ];
        if (accept(reversed)) return true;

        // Two neighbours changing places is the reversal just tried.
        if (last === first + 1) continue;
        const swapped = [...order];
        swapped[first] = order[last] ?? 0;
        swapped[last] = order[first] ?? 0;
        if (accept(swapped)) return true;
      }
    }
    reordered = true;
    return false;
  };

  /**
   * Improves the Route until no move makes it better. Every move taken makes
   * it strictly better by the order of {@link isBetter}, so this ends by
   * itself; the count of moves is bounded all the same, so that the work of a
   * search never rests on that argument alone.
   */
  const improve = (barred: readonly boolean[]): void => {
    for (let moves = 0; moves < rules.maxMoves; moves += 1) {
      const moved =
        insertBest(barred) || exchangeOne(barred) || (excess > 0 && removeOne()) || reorderOne();
      if (!moved) return;
    }
  };

  /**
   * The perturbation: takes a few consecutive stops off the Route — how many
   * and from where, the generator says — and bars them, so that the next
   * improvement gives their time to others first. Pinned Places and the Break
   * stay. False when the Route has nothing that may leave.
   */
  const shake = (barred: boolean[]): boolean => {
    const loose: number[] = [];
    order.forEach((stopIndex, position) => {
      if (!mustStay(stopAt(stopIndex))) loose.push(position);
    });
    if (loose.length === 0) return false;

    const taken = 1 + random.below(Math.min(rules.maxRemoved, loose.length));
    const first = random.below(loose.length);
    const leaving = new Set<number>();
    for (let step = 0; step < taken; step += 1) {
      leaving.add(loose[(first + step) % loose.length] ?? 0);
    }

    const trial = order.filter((_, position) => !leaving.has(position));
    // Without a stop between them two others may have no path, and a Place at
    // the door may come first: the Route stays.
    if (opensAtTheDoor(trial) || finishAtOf(ground, trial) === NONE) return true;

    for (const position of leaving) barred[order[position] ?? 0] = true;
    settle(trial);
    return true;
  };

  // ── The stops that must be on the Route ───────────────────────────────────

  /**
   * Starts the Route with what must be on it: the pinned Places in their
   * rank, each where it adds the least time, then the Break option that adds
   * the least. Where that leaves one out, the exact search decides. Answers
   * with what cannot be on any Route, or `null` when all of it is seated.
   */
  const seatCore = (): SearchOutcome | null => {
    const pins: number[] = [];
    const options: number[] = [];
    stops.forEach((stop, stopIndex) => {
      if (stop.pinned) pins.push(stopIndex);
      if (stop.isBreak) options.push(stopIndex);
    });

    let seated = true;
    for (const stopIndex of pins) {
      if (!seat(stopIndex, true)) {
        seated = false;
        break;
      }
      settle(withStopAt(stopIndex, seatAt));
    }
    if (seated && rules.mustBreak) {
      let pick = NONE;
      let pickAt = 0;
      let pickExcess = 0;
      let pickShift = 0;
      for (const stopIndex of options) {
        if (!seat(stopIndex, true)) continue;
        if (
          pick === NONE ||
          seatExcess < pickExcess ||
          (seatExcess === pickExcess && seatShift < pickShift)
        ) {
          pick = stopIndex;
          pickAt = seatAt;
          pickExcess = seatExcess;
          pickShift = seatShift;
        }
      }
      if (pick === NONE) seated = false;
      else settle(withStopAt(pick, pickAt));
    }
    if (seated) return null;

    // The exact search over their orders, with one of the Break options among
    // them when a Break is due.
    const exact = coreOrder(ground, pins, options, rules.mustBreak, rules.coreSteps);
    if (exact !== null) {
      settle(exact.order);
      return null;
    }
    if (rules.mustBreak && coreOrder(ground, pins, options, false, rules.coreSteps) !== null) {
      return { found: false, missing: 'break' };
    }

    // The pinned Places that are not a Route even alone; where each is, they
    // do not fit together, and any of them may be the one to give up.
    const alone = pins.filter((stopIndex) => finishAtOf(ground, [stopIndex]) === NONE);
    return {
      found: false,
      missing: 'pinned-places',
      stopIndexes: alone.length > 0 ? alone : pins,
    };
  };

  /** The Place a stop is, or the Place a Break option is taken at when it is one. */
  const placeIdOf = (stop: GroundStop): string | undefined =>
    'place' in stop.source ? stop.source.place.placeId : stop.source.option.placeId;

  /**
   * Moves the Break to where it lies nearest the middle of the Outing, by any
   * of its options: the search seats it wherever it costs least, which may be
   * the first minutes of the Route. The Places and their order stay, and
   * monotony may not grow.
   *
   * Before the middle comes the meal: the Break is taken neither at a Place
   * the Route already visits nor beside a Place a Break could be taken at —
   * a Break right after a café is a second café. Where every way of seating
   * it does one of the two, the one nearest the middle is taken all the same.
   */
  const centreBreak = (): void => {
    const others = order.filter((stopIndex) => !stopAt(stopIndex).isBreak);
    const breakPlaces = new Set<string>();
    for (let stopIndex = placeCount; stopIndex < stopCount; stopIndex += 1) {
      const placeId = placeIdOf(stopAt(stopIndex));
      if (placeId !== undefined) breakPlaces.add(placeId);
    }
    const visited = new Set(others.map((stopIndex) => placeIdOf(stopAt(stopIndex))));
    const eatsAt = (stopIndex: number | undefined): boolean => {
      if (stopIndex === undefined) return false;
      const placeId = placeIdOf(stopAt(stopIndex));
      return placeId !== undefined && breakPlaces.has(placeId);
    };

    let pick: number[] | null = null;
    let pickClash = false;
    let pickOffCentre = 0;
    let pickFinishAt = 0;

    for (let stopIndex = placeCount; stopIndex < stopCount; stopIndex += 1) {
      const at = placeIdOf(stopAt(stopIndex));
      const again = at !== undefined && visited.has(at);
      for (let position = 0; position <= others.length; position += 1) {
        const trial = [...others.slice(0, position), stopIndex, ...others.slice(position)];
        if (opensAtTheDoor(trial)) continue;
        const timetable = timetableOf(ground, trial);
        const taken = timetable?.stops[position];
        if (timetable === null || taken === undefined) continue;
        if (runExcess(ground, trial, rules.runLength) > excess) continue;

        const clash = again || eatsAt(others[position - 1]) || eatsAt(others[position]);
        // Twice the distance between the middle of the Break and the middle of the Outing.
        const offCentre = Math.abs(
          taken.visitStartAt + taken.departAt - startAt - timetable.finishAt,
        );
        const better =
          pick === null ||
          (clash !== pickClash
            ? !clash
            : offCentre < pickOffCentre ||
              (offCentre === pickOffCentre && timetable.finishAt < pickFinishAt));
        if (better) {
          pick = trial;
          pickClash = clash;
          pickOffCentre = offCentre;
          pickFinishAt = timetable.finishAt;
        }
      }
    }
    if (pick !== null) settle(pick);
  };

  // ── The search ────────────────────────────────────────────────────────────

  settle([]);
  const unseated = seatCore();
  if (unseated !== null) return unseated;

  const barred = stops.map(() => false);
  improve(barred);

  let best = [...order];
  let bestCounts = counts();
  let sinceBest = 0;
  for (let iteration = 0; iteration < rules.iterations; iteration += 1) {
    if (!shake(barred)) break;

    // First with the stops taken off kept out, then with them let back in.
    improve(barred);
    barred.fill(false);
    improve(barred);

    if (isBetter(counts(), bestCounts, penalty)) {
      best = [...order];
      bestCounts = counts();
      sinceBest = 0;
      continue;
    }
    sinceBest += 1;
    if (sinceBest >= rules.returnAfter) {
      settle(best);
      sinceBest = 0;
    }
  }

  settle(best);
  if (rules.mustBreak) centreBreak();
  return { found: true, order: [...order] };
}
