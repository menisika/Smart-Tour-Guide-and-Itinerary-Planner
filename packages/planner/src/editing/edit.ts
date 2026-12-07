import {
  type LocalEdit,
  type PlannedRoute,
  type PlanningProblem,
  type RouteViolation,
  type StopRef,
  stopKey,
  stopRefOf,
} from '@promenade/contracts';

import { candidatesByKey, retimedRoute, type Verify } from './retime.ts';

/**
 * A Route as an edit leaves it, with the problem it is now checked against —
 * the same candidates and travel times, the pins as the edit left them — and
 * every violation the verifier found, each with its size (`EDT-1`).
 */
export interface EditedRoute {
  readonly route: PlannedRoute;
  readonly problem: PlanningProblem;
  readonly violations: readonly RouteViolation[];
}

/**
 * Why an edit does not apply to a Route:
 *
 * - `stop-not-on-route` — the stop to remove or move, or the Place to replace,
 *   pin or unpin, is not a stop of the Route;
 * - `index-out-of-range` — the place to move or add a stop to is beyond the
 *   stops;
 * - `no-change` — the stop is already where it is moved to;
 * - `last-place` — the Place to remove is the only one: a Route holds a
 *   Place (`RTE-11`);
 * - `not-a-spare` — the Place to replace with, or to add, is not a candidate
 *   of the problem, or is already on the Route;
 * - `already-pinned`, `not-pinned` — the pin is already as asked.
 */
export type EditRefusal =
  | 'stop-not-on-route'
  | 'index-out-of-range'
  | 'no-change'
  | 'last-place'
  | 'not-a-spare'
  | 'already-pinned'
  | 'not-pinned';

export type EditOutcome =
  | ({ readonly applied: true } & EditedRoute)
  | { readonly applied: false; readonly refusal: EditRefusal };

function refused(refusal: EditRefusal): EditOutcome {
  return { applied: false, refusal };
}

/**
 * Times the stops over the problem and checks them. The Route is "edited by
 * hand" where the stops are not those of `base` in its order, or where it
 * breaks a constraint (`EDT-1`); a change of pins alone leaves who made it as
 * it was.
 */
function settle(
  problem: PlanningProblem,
  base: PlannedRoute,
  stops: readonly StopRef[],
  verify: Verify,
): EditOutcome {
  const before = base.stops.map((stop) => stopKey(stopRefOf(stop)));
  const sameStops =
    before.length === stops.length && stops.every((stop, index) => stopKey(stop) === before[index]);
  const planned = retimedRoute(problem, stops, base, sameStops ? base.origin : 'edited');
  const violations = verify(problem, planned);
  const route =
    violations.length > 0 && planned.origin !== 'edited'
      ? { ...planned, origin: 'edited' as const }
      : planned;
  return { applied: true, route, problem, violations };
}

function withPins(problem: PlanningProblem, pinnedPlaceIds: readonly string[]): PlanningProblem {
  return { ...problem, pinnedPlaceIds };
}

/**
 * Applies an edit that needs nothing beyond what the Route carries (EDT-1–4;
 * ADR-0009, point 5, as amended): the same code on the phone, in the browser
 * and on the server, which replays it from the journal and reaches the same
 * Route.
 *
 * `problem` is what the Route was planned or last edited against — the
 * ground of its version — and `route` is the Route as it is.
 *
 * - `remove` takes a stop off the Route, and the pin off a pinned Place;
 * - `move` puts a stop at `toIndex` of the stops as they will be;
 * - `pin`, `unpin` change what a rebuild keeps (`EDT-3`);
 * - `replace` gives the place of a Place to a spare Place; a pin of the Place
 *   replaced goes with it.
 *
 * The Route is re-timed and checked; what it breaks is listed with sizes, and
 * nothing is refused for breaking a constraint (`EDT-1`).
 */
export function applyLocalEdit(
  problem: PlanningProblem,
  route: PlannedRoute,
  edit: LocalEdit,
  verify: Verify,
): EditOutcome {
  const stops = route.stops.map(stopRefOf);
  const keys = stops.map(stopKey);
  const pins = problem.pinnedPlaceIds;
  const placeIndex = (placeId: string): number => keys.indexOf(`place:${placeId}`);

  switch (edit.op) {
    case 'remove': {
      const at = keys.indexOf(stopKey(edit.stop));
      if (at < 0) return refused('stop-not-on-route');
      const placesLeft = stops.filter((stop, index) => index !== at && stop.type === 'place');
      if (edit.stop.type === 'place' && placesLeft.length === 0) return refused('last-place');
      const kept = stops.filter((_, index) => index !== at);
      const placeId = edit.stop.type === 'place' ? edit.stop.placeId : null;
      return settle(
        withPins(
          problem,
          pins.filter((pinned) => pinned !== placeId),
        ),
        route,
        kept,
        verify,
      );
    }
    case 'move': {
      const from = keys.indexOf(stopKey(edit.stop));
      if (from < 0) return refused('stop-not-on-route');
      if (edit.toIndex >= stops.length) return refused('index-out-of-range');
      if (edit.toIndex === from) return refused('no-change');
      const moved = stops.filter((_, index) => index !== from);
      moved.splice(edit.toIndex, 0, edit.stop);
      return settle(problem, route, moved, verify);
    }
    case 'pin': {
      if (placeIndex(edit.placeId) < 0) return refused('stop-not-on-route');
      if (pins.includes(edit.placeId)) return refused('already-pinned');
      return settle(withPins(problem, [...pins, edit.placeId]), route, stops, verify);
    }
    case 'unpin': {
      if (placeIndex(edit.placeId) < 0) return refused('stop-not-on-route');
      if (!pins.includes(edit.placeId)) return refused('not-pinned');
      return settle(
        withPins(
          problem,
          pins.filter((pinned) => pinned !== edit.placeId),
        ),
        route,
        stops,
        verify,
      );
    }
    case 'replace': {
      const at = placeIndex(edit.placeId);
      if (at < 0) return refused('stop-not-on-route');
      const replacement: StopRef = { type: 'place', placeId: edit.withPlaceId };
      if (!isSpare(problem, keys, replacement)) return refused('not-a-spare');
      const replaced = stops.map((stop, index) => (index === at ? replacement : stop));
      return settle(
        withPins(
          problem,
          pins.filter((pinned) => pinned !== edit.placeId),
        ),
        route,
        replaced,
        verify,
      );
    }
  }
}

function isSpare(problem: PlanningProblem, keys: readonly string[], stop: StopRef): boolean {
  const key = stopKey(stop);
  return candidatesByKey(problem).has(key) && !keys.includes(key);
}

/**
 * Puts a candidate of the problem that is not on the Route at `atIndex` of
 * its stops, and re-times and checks the Route: how a Place of the city chosen
 * on the map and a Custom Place are added (`EDT-1`, `EDT-2`, `EDT-5`). The
 * server makes them candidates first, which needs the data of the city.
 */
export function insertStop(
  problem: PlanningProblem,
  route: PlannedRoute,
  stop: StopRef,
  atIndex: number,
  verify: Verify,
): EditOutcome {
  const stops = route.stops.map(stopRefOf);
  if (atIndex > stops.length) return refused('index-out-of-range');
  if (!isSpare(problem, stops.map(stopKey), stop)) return refused('not-a-spare');
  const added = [...stops];
  added.splice(atIndex, 0, stop);
  return settle(problem, route, added, verify);
}
