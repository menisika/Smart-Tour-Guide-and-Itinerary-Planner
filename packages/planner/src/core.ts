import {
  earliestVisitStart,
  FINISH_POINT,
  type Ground,
  NONE,
  START_POINT,
  stopPoint,
  travelBetween,
} from './schedule.ts';

/** What the exact search found: the order of the stops, and when it reaches the finish. */
export interface CoreOrder {
  readonly order: readonly number[];
  readonly finishAt: number;
}

/**
 * The exact search over the mandatory core of a problem (ADR-0006, point 6):
 * the start, the pinned Places, one of the Break options when a Break is due,
 * and the finish. It tries every order of them and answers with the one that
 * reaches the finish first, or with `null` when no order is a Route.
 *
 * `pins` and `options` are positions in the stops of the ground. Every visit
 * starts as early as its opening hours let it. An order counts when it
 * reaches the finish by `deadline` — the deadline of the ground unless another
 * is given: asked with one that never comes, the search tells the least time
 * the core takes, which is how much a budget has to grow (`RTE-10`).
 *
 * The search is cut off after `maxSteps` steps and then answers from what it
 * has seen, so that its work is bounded by count like everything else in the
 * planner. A handful of pinned Places is searched in full.
 */
export function coreOrder(
  ground: Ground,
  pins: readonly number[],
  options: readonly number[],
  withBreak: boolean,
  maxSteps: number,
  deadline: number = ground.deadline,
): CoreOrder | null {
  const best: { found: CoreOrder | null } = { found: null };
  const used = pins.map(() => false);
  const path: number[] = [];
  let steps = 0;

  const extend = (point: number, at: number, seated: number, breakSeated: boolean): void => {
    if (steps >= maxSteps) return;
    steps += 1;

    if (seated === pins.length && breakSeated === withBreak) {
      const lastLeg = travelBetween(ground, point, FINISH_POINT);
      if (lastLeg === NONE || at + lastLeg > deadline) return;
      if (best.found === null || at + lastLeg < best.found.finishAt) {
        best.found = { order: [...path], finishAt: at + lastLeg };
      }
      return;
    }

    const step = (stopIndex: number, isBreak: boolean): void => {
      const stop = ground.stops[stopIndex];
      if (stop === undefined) throw new RangeError(`The ground has no stop ${stopIndex}.`);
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

  extend(START_POINT, ground.startAt, 0, false);
  return best.found;
}
