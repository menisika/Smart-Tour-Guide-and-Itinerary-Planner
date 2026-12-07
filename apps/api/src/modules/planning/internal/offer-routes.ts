import {
  type OfferedRoute,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningOptions,
  type PlanningProblem,
  type RoutePlace,
  type RouteRequestAnswer,
  type RouteResponse,
  type RouteViolation,
  stopCandidateId,
  type WalkingLine,
} from '@promenade/contracts';
import { walkingLineOf } from '@promenade/geo';

import { groundOfPrepared } from './editing/route-ground.ts';
import { placeOfBreak, type PreparedRequest } from './prepare-request.ts';
import { requestedHours } from './requested-hours.ts';

/**
 * Plans a problem and checks the planned Route with the verifier:
 * `PlannerPool.plan`. `spares` are the spare Places chosen for the Route
 * (ADR-0009, point 5, as amended); none where the planner was not asked.
 */
export type Plan = (problem: PlanningProblem) => Promise<{
  readonly answer: PlanningAnswer;
  readonly violations: readonly RouteViolation[];
  readonly spares?: readonly string[];
}>;

/**
 * Plans the first options of a request in one run and checks each of their
 * Routes with the verifier: `PlannerPool.planFirstOptions`. The violations
 * are those of each Route of the answer, in its order.
 */
export type PlanFirstOptions = (problem: PlanningProblem) => Promise<{
  readonly answer: PlanningOptions;
  readonly violations: readonly (readonly RouteViolation[])[];
  readonly spares?: readonly (readonly string[])[];
}>;

/** How a prepared request reaches the planner: one option, or the first options at once. */
export interface Planner {
  readonly plan: Plan;
  readonly planFirstOptions: PlanFirstOptions;
}

/**
 * Why a planned Route was not offered, as codes — never a coordinate or an
 * identifier of a Place:
 *
 * - a violation code of the verifier (`RTE-6`);
 * - `walking-line-missing` — a leg has no path over the graph, so the Route
 *   cannot carry its line (`RTE-19`);
 * - `stop-closed-at-check` — the status or the hours of a chosen Place do not
 *   allow the visit when they are read again (`RTE-12`).
 */
export type RejectionReason =
  RouteViolation['code'] | 'walking-line-missing' | 'stop-closed-at-check';

/** A Route the planner returned that is not answered: an incident, to be logged. */
export interface RejectedOption {
  readonly optionNumber: number;
  readonly reasons: readonly RejectionReason[];
}

export type OptionOutcome =
  | { readonly kind: 'offered'; readonly offered: OfferedRoute }
  | ({ readonly kind: 'rejected' } & RejectedOption)
  | { readonly kind: 'none'; readonly answer: Exclude<PlanningAnswer, { outcome: 'route' }> };

/**
 * The walking line of every leg of a Route (`RTE-19`): the path between the
 * nodes its two ends stand at, by the paths port of `routing` — the search
 * the travel times come from — turned into positions by `geo`. `null` when a
 * stop is no candidate of the problem or a leg has no path.
 */
export function legLinesOf(prepared: PreparedRequest, route: PlannedRoute): WalkingLine[] | null {
  const { city, avoidStairs } = prepared;
  const nodes = [prepared.startNode];
  for (const stop of route.stops) {
    const node = prepared.nodeOfCandidate.get(stopCandidateId(stop));
    if (node === undefined) return null;
    nodes.push(node);
  }
  nodes.push(prepared.finishNode);

  const lines: WalkingLine[] = [];
  for (let leg = 0; leg + 1 < nodes.length; leg += 1) {
    const [from, to] = [nodes[leg] ?? 0, nodes[leg + 1] ?? 0];
    if (from === to) {
      // A leg that goes nowhere: its one position twice.
      lines.push(walkingLineOf(city.nodes, [from]));
      continue;
    }
    const path = city.routing.paths.path({
      travelMode: route.travelMode,
      avoidStairs,
      from: { type: 'node', node: from },
      to: { type: 'node', node: to },
      farthestSeconds: prepared.limitSeconds,
    });
    if (path.outcome !== 'path') return null;
    lines.push(walkingLineOf(city.nodes, path.nodes));
  }
  return lines;
}

/**
 * The check of `RTE-12`: the status and the hours of every Place a Route
 * stops at, read again from the version of the city and held against the
 * times of the Route — by code that is neither the planner's nor the
 * verifier's. True when every visit is allowed.
 *
 * - a Place the version does not hold, or one closed for good, allows none;
 * - a Place visited inside allows none while it is temporarily closed;
 * - known hours allow a visit that lies in one opening interval, from its
 *   start to the departure.
 */
export function stopsAreOpen(prepared: PreparedRequest, route: PlannedRoute): boolean {
  const { city, hoursShiftSeconds } = prepared;

  return route.stops.every((stop) => {
    if (stop.type !== 'place') return true;

    const index = city.placeIndex.get(stop.placeId);
    const place = index === undefined ? undefined : city.places[index];
    if (place === undefined || place.status === 'permanently-closed') return false;
    if (place.experience === 'inside' && place.status === 'temporarily-closed') return false;

    const hours = requestedHours(place, hoursShiftSeconds);
    return (
      hours.confidence === 'unknown' ||
      hours.intervals.some(
        (interval) => interval.opensAt <= stop.visitStartAt && stop.departAt <= interval.closesAt,
      )
    );
  });
}

/**
 * Makes an offered Route of a planned one: the Route as the planner returned
 * it, accepted by the verifier, with the walking line of each leg, its Places
 * checked again, and what its edits are computed with — the problem reduced
 * to its stops and its spare Places, its travel times made complete
 * (ADR-0009, point 5, as amended).
 *
 * A Route the verifier rejects is never offered (`RTE-6`): it comes back as
 * `rejected`, with the codes, for the caller to log.
 */
export function offerRoute(
  prepared: PreparedRequest,
  route: PlannedRoute,
  violations: readonly RouteViolation[],
  spares: readonly string[] = [],
): OptionOutcome {
  const { optionNumber } = route;
  if (violations.length > 0) {
    const reasons = [...new Set(violations.map((violation) => violation.code))];
    return { kind: 'rejected', optionNumber, reasons };
  }
  const legLines = legLinesOf(prepared, route);
  if (legLines === null) {
    return { kind: 'rejected', optionNumber, reasons: ['walking-line-missing'] };
  }
  if (!stopsAreOpen(prepared, route)) {
    return { kind: 'rejected', optionNumber, reasons: ['stop-closed-at-check'] };
  }
  return {
    kind: 'offered',
    offered: { route, legLines, travel: groundOfPrepared(prepared, route, spares) },
  };
}

/** Plans one option of a prepared request and makes an offered Route of it ({@link offerRoute}). */
export async function planOption(
  prepared: PreparedRequest,
  optionNumber: number,
  plan: Plan,
): Promise<OptionOutcome> {
  const { answer, violations, spares } = await plan({ ...prepared.problem, optionNumber });
  if (answer.outcome !== 'route') return { kind: 'none', answer };
  return offerRoute(prepared, answer.route, violations, spares);
}

/** The planner's answer that holds no Route, as the wire answer states it. */
function answerWithoutRoute(
  answer: Exclude<PlanningAnswer, { outcome: 'route' }>,
): RouteRequestAnswer {
  return answer.outcome === 'infeasible'
    ? { outcome: 'infeasible', reason: answer.reason, relaxations: [...answer.relaxations] }
    : { outcome: 'no-further-option' };
}

/** How a prepared request is answered, and which planned Routes were held back. */
export interface PlannedRequest {
  readonly answer: RouteRequestAnswer;
  /** Empty unless something went wrong; every entry is an incident. */
  readonly rejected: readonly RejectedOption[];
}

/**
 * Answers a prepared request (`RTE-7`, `RTE-8`).
 *
 * Option number 0 asks for the first options: they are planned in one run,
 * one after another, each of them once, up to the first that does not exist
 * (`planFirstOptions`). Any other number asks for that one option.
 *
 * A rejected Route is left out and nothing is renumbered. The answer lists
 * options in ascending order with no gap, so what is answered is the first
 * unbroken run of accepted options: with option 1 rejected the answer is
 * option 0 alone, with option 0 rejected it is the options 1 and 2. Where
 * none is left the request is answered as one with no Route — `infeasible`
 * for the first options, `no-further-option` for a single further one.
 */
export async function planRequest(
  prepared: PreparedRequest,
  planner: Planner,
): Promise<PlannedRequest> {
  const asked = prepared.problem.optionNumber;
  const rejected: RejectedOption[] = [];

  if (asked !== 0) {
    const outcome = await planOption(prepared, asked, planner.plan);
    if (outcome.kind === 'offered') {
      return { answer: { outcome: 'options', routes: [outcome.offered] }, rejected };
    }
    if (outcome.kind === 'none') return { answer: answerWithoutRoute(outcome.answer), rejected };

    rejected.push({ optionNumber: outcome.optionNumber, reasons: outcome.reasons });
    return { answer: { outcome: 'no-further-option' }, rejected };
  }

  const first = await planner.planFirstOptions(prepared.problem);
  if (first.answer.outcome === 'infeasible') {
    return { answer: answerWithoutRoute(first.answer), rejected };
  }

  const routes: OfferedRoute[] = [];
  for (const [index, route] of first.answer.routes.entries()) {
    const outcome = offerRoute(
      prepared,
      route,
      first.violations[index] ?? [],
      first.spares?.[index] ?? [],
    );

    if (outcome.kind === 'offered') {
      routes.push(outcome.offered);
    } else if (outcome.kind === 'rejected') {
      rejected.push({ optionNumber: outcome.optionNumber, reasons: outcome.reasons });
      // An option after a gap cannot be answered: the run that is there stands.
      if (routes.length > 0) break;
    }
  }

  if (routes.length > 0) return { answer: { outcome: 'options', routes }, rejected };
  return { answer: { outcome: 'infeasible', reason: 'nothing-fits', relaxations: [] }, rejected };
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/**
 * The Places the offered Routes name — the Place of every stop, and the Place
 * every Break is taken at — as a map and a list show them, in ascending order
 * of identifier — by UTF-16 code units, so that the
 * order is the same on every engine.
 */
export function placesOfAnswer(
  prepared: Pick<PreparedRequest, 'city'>,
  answer: RouteRequestAnswer,
): RoutePlace[] {
  if (answer.outcome !== 'options') return [];

  const { city } = prepared;
  const named = new Set<string>();
  for (const { route } of answer.routes) {
    for (const stop of route.stops) {
      const placeId = stop.type === 'place' ? stop.placeId : placeOfBreak(stop.breakId);
      if (placeId !== null) named.add(placeId);
    }
  }

  return [...named].sort(compareIds).flatMap((placeId) => {
    const index = city.placeIndex.get(placeId);
    const place = index === undefined ? undefined : city.places[index];
    if (place === undefined) return [];
    return [
      {
        placeId: place.placeId,
        kindId: place.kindId,
        role: place.role,
        experience: place.experience,
        status: place.status,
        location: place.location,
        names: place.names.map(({ locale, name }) => ({ locale, name })),
      },
    ];
  });
}

/**
 * Where each Break of the Routes answered is taken, in ascending order of the
 * identifier of the Break option: a map shows a Break at its Place.
 */
export function breaksOfAnswer(answer: RouteRequestAnswer): RouteResponse['breaks'] {
  if (answer.outcome !== 'options') return [];

  const taken = new Map<string, string>();
  for (const { route } of answer.routes) {
    for (const stop of route.stops) {
      const placeId = stop.type === 'break' ? placeOfBreak(stop.breakId) : null;
      if (stop.type === 'break' && placeId !== null) taken.set(stop.breakId, placeId);
    }
  }
  return [...taken.keys()]
    .sort(compareIds)
    .map((breakId) => ({ breakId, placeId: taken.get(breakId) ?? '' }));
}
