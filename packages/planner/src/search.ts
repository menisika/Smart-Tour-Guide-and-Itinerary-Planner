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

/** The numbers one run of the search is held to; all but the last come from the configuration. */
export interface SearchRules {
  /** The most Places of one kind in a row before monotony is counted (`RTE-15`). */
  readonly runLength: number;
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
  /** Places in a run of one kind beyond the run length. */
  readonly excess: number;
  /** The sum of the scores of the Places for the request. */
  readonly worth: number;
  readonly places: number;
  readonly finishAt: number;
}

/**
 * True when the first Route is better than the second: less monotony; then a
 * Place over none; then the greater worth; then more Places; then the earlier
 * finish. See {@link searchRoute}.
 */
export function isBetter(a: RouteCounts, b: RouteCounts): boolean {
  if (a.excess !== b.excess) return a.excess < b.excess;
  if (a.places > 0 !== b.places > 0) return a.places > 0;
  if (a.worth !== b.worth) return a.worth > b.worth;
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
 * **What is better.** Of two Routes, in this order and each only when the one
 * before is equal:
 *
 * 1. fewer Places in a run of one kind beyond the run length (`RTE-15`);
 * 2. a Route with a Place over the walk alone (`RTE-11`);
 * 3. the greater sum of the scores of its Places for the request;
 * 4. more Places;
 * 5. the earlier finish.
 *
 * So monotony is never bought with a score, a Place the Party dislikes on
 * balance is taken only where the Route would otherwise hold no Place, and a
 * Place that scores nothing still fills time that is free.
 *
 * **How.** The pinned Places are seated first, each where it adds the least
 * time, and by an exact search over their orders when that fails. Then the
 * Route is improved until no move helps — insert a Place, exchange a stop for
 * one outside the Route, take a Place out of a run, reverse a stretch
 * (two-opt), swap two stops. Then, as many times as the budget says: a few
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
  const over = (run: number): number => Math.max(0, run - rules.runLength);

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
    }
    finishAt = at + travelBetween(ground, point, FINISH_POINT);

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
    );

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
   * takes only one that makes the Route better: it may not add to monotony,
   * and a Place of negative worth comes only to take away from monotony or to
   * a Route that holds no Place.
   */
  const seat = (stopIndex: number, must: boolean): boolean => {
    const stop = stopAt(stopIndex);
    const point = stopPoint(stopIndex);
    seatAt = NONE;

    for (let position = 0; position <= order.length; position += 1) {
      if (stop.visitSeconds > (room[position] ?? NONE)) continue;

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
      if (!must && (change > 0 || (change === 0 && stop.worth < 0 && places > 0))) continue;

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
   * Insert: puts on the Route the Place outside it that helps most — first by
   * what it does to monotony, then by its worth for each second it adds, then
   * by the fewer seconds — at its best position. Says whether it did.
   */
  const insertBest = (barred: readonly boolean[]): boolean => {
    let pick = NONE;
    let pickAt = 0;
    let pickExcess = 0;
    let pickCost = 0;
    let pickWorth = 0;

    for (let stopIndex = 0; stopIndex < placeCount; stopIndex += 1) {
      if (onRoute[stopIndex] === true || barred[stopIndex] === true) continue;
      if (!seat(stopIndex, false)) continue;

      // A second more than the time added, so that a stop on the way, which
      // adds none, still has a worth for each second.
      const cost = Math.max(seatShift, 0) + 1;
      const stopWorth = stopAt(stopIndex).worth;
      // Two worths per second are compared by their cross products, which
      // stay whole numbers.
      const ahead = stopWorth * pickCost - pickWorth * cost;
      if (
        pick === NONE ||
        seatExcess < pickExcess ||
        (seatExcess === pickExcess && (ahead > 0 || (ahead === 0 && cost < pickCost)))
      ) {
        pick = stopIndex;
        pickAt = seatAt;
        pickExcess = seatExcess;
        pickCost = cost;
        pickWorth = stopWorth;
      }
    }

    if (pick === NONE) return false;
    settle(withStopAt(pick, pickAt));
    return true;
  };

  /**
   * Swap with the outside: exchanges a stop of the Route for one outside it —
   * a Place for a Place, a Break option for another — when the Route is better
   * for it. Pinned Places stay. Says whether it did.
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

  /** Remove: takes off the first Place whose leaving lessens monotony. Says whether it did. */
  const removeOne = (): boolean => {
    for (let position = 0; position < order.length; position += 1) {
      if (mustStay(stopAt(order[position] ?? 0))) continue;

      const trial = order.filter((_, index) => index !== position);
      if (finishAtOf(ground, trial) === NONE) continue;
      if (runExcess(ground, trial, rules.runLength) < excess) {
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
    // Without a stop between them two others may have no path: the Route stays.
    if (finishAtOf(ground, trial) === NONE) return true;

    for (const position of leaving) barred[order[position] ?? 0] = true;
    settle(trial);
    return true;
  };

  // ── The stops that must be on the Route ───────────────────────────────────

  /**
   * The exact search over the orders of the pinned Places, with one of the
   * Break options among them when a Break is due: the order that reaches the
   * finish first, or `null` when no order is a Route. It is cut off after the
   * configured number of steps and then answers from what it has seen.
   */
  const coreOrder = (
    pins: readonly number[],
    options: readonly number[],
    withBreak: boolean,
  ): number[] | null => {
    const found: { order: number[] | null; finishAt: number } = { order: null, finishAt: NONE };
    const used = pins.map(() => false);
    const path: number[] = [];
    let steps = 0;

    const extend = (point: number, at: number, seated: number, breakSeated: boolean): void => {
      if (steps >= rules.coreSteps) return;
      steps += 1;

      if (seated === pins.length && breakSeated === withBreak) {
        const lastLeg = travelBetween(ground, point, FINISH_POINT);
        if (lastLeg === NONE || at + lastLeg > deadline) return;
        if (found.order === null || at + lastLeg < found.finishAt) {
          found.order = [...path];
          found.finishAt = at + lastLeg;
        }
        return;
      }

      const step = (stopIndex: number, isBreak: boolean): void => {
        const stop = stopAt(stopIndex);
        const there = travelBetween(ground, point, stopPoint(stopIndex));
        if (there === NONE) return;
        const visitStartAt = earliestVisitStart(stop, at + there);
        if (visitStartAt === NONE) return;
        const departAt = visitStartAt + stop.visitSeconds;
        if (departAt > deadline) return;

        path.push(stopIndex);
        extend(stopPoint(stopIndex), departAt, seated + (isBreak ? 0 : 1), breakSeated || isBreak);
        path.pop();
      };

      pins.forEach((stopIndex, index) => {
        if (used[index] === true) return;
        used[index] = true;
        step(stopIndex, false);
        used[index] = false;
      });
      if (withBreak && !breakSeated) for (const stopIndex of options) step(stopIndex, true);
    };

    extend(START_POINT, startAt, 0, false);
    return found.order;
  };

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

    const exact = coreOrder(pins, options, rules.mustBreak);
    if (exact !== null) {
      settle(exact);
      return null;
    }
    if (rules.mustBreak && coreOrder(pins, options, false) !== null) {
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

  /**
   * Moves the Break to where it lies nearest the middle of the Outing, by any
   * of its options: the search seats it wherever it costs least, which may be
   * the first minutes of the Route. The Places and their order stay, and
   * monotony may not grow.
   */
  const centreBreak = (): void => {
    const others = order.filter((stopIndex) => !stopAt(stopIndex).isBreak);
    let pick: number[] | null = null;
    let pickOffCentre = 0;
    let pickFinishAt = 0;

    for (let stopIndex = placeCount; stopIndex < stopCount; stopIndex += 1) {
      for (let position = 0; position <= others.length; position += 1) {
        const trial = [...others.slice(0, position), stopIndex, ...others.slice(position)];
        const timetable = timetableOf(ground, trial);
        const taken = timetable?.stops[position];
        if (timetable === null || taken === undefined) continue;
        if (runExcess(ground, trial, rules.runLength) > excess) continue;

        // Twice the distance between the middle of the Break and the middle of the Outing.
        const offCentre = Math.abs(
          taken.visitStartAt + taken.departAt - startAt - timetable.finishAt,
        );
        if (
          pick === null ||
          offCentre < pickOffCentre ||
          (offCentre === pickOffCentre && timetable.finishAt < pickFinishAt)
        ) {
          pick = trial;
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

    if (isBetter(counts(), bestCounts)) {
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
