/**
 * What a run of the acceptance suite covered, counted on the answers.
 *
 * "Every Route is accepted" is also true of a planner that plans no Route, of
 * a set without a pinned Place, of Routes that never wait at a door. The
 * counts are what a test holds against a floor, so that the suite cannot
 * pass by having stopped testing something.
 */
import {
  dealbreakerFlags,
  FIRST_OPTIONS,
  type InfeasibleReason,
  infeasibleReasons,
  partyPacePercent,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningProblem,
} from '@promenade/contracts';

import { type Scenario, scenarios, type SuiteCase } from './scenarios.ts';

export interface Coverage {
  /** Problems checked, and how many of each scenario. */
  cases: number;
  readonly scenarios: Record<Scenario, number>;

  /** Requests answered with a Route for the first option. */
  requestsWithARoute: number;
  /** Requests with two options or more among the first ones (`RTE-7`). */
  requestsWithSeveralOptions: number;
  /** Requests with a Route for "another option" (`RTE-8`). */
  requestsWithAnotherOption: number;
  /** Requests that ran out of options that differ. */
  requestsShortOfOptions: number;
  /** Requests answered with "nothing fits", by the reason given. */
  readonly infeasible: Record<InfeasibleReason, number>;

  /** Routes shown, over all options, and the stops at Places on them. */
  routes: number;
  placeStops: number;
  routesOfOnePlace: number;
  routesOfFivePlacesOrMore: number;
  /** Routes of a request that pins a Place. */
  routesHoldingAPin: number;
  routesWithABreakAskedFor: number;
  routesWithABreakUnasked: number;
  /** Routes of a Party whose Dealbreakers forbid a candidate of the problem. */
  routesUnderADealbreaker: number;
  routesOfSeveralMembers: number;
  /** Routes of a Party that is slower or faster than the normal pace. */
  routesAtAnotherPace: number;
  /** Routes of a request that leaves out Places with unknown hours, where there are such Places. */
  routesWithoutUnknownHours: number;
  /** Routes of a request that does not go inside, where there are Places visited inside. */
  routesThatStayOutside: number;

  /** Stops at a Place with known hours: the visit lies within an opening. */
  stopsWithinKnownHours: number;
  /** Stops where the Party waits for the Place to open. */
  stopsWaitedFor: number;
  /** Stops at a Place that lies in a Territory and has its hours from it. */
  stopsInATerritory: number;
  stopsWarnedOfUnknownHours: number;
  stopsWarnedOfAClosure: number;
}

export function emptyCoverage(): Coverage {
  return {
    cases: 0,
    scenarios: Object.fromEntries(scenarios.map((scenario) => [scenario, 0])) as Record<
      Scenario,
      number
    >,
    requestsWithARoute: 0,
    requestsWithSeveralOptions: 0,
    requestsWithAnotherOption: 0,
    requestsShortOfOptions: 0,
    infeasible: Object.fromEntries(infeasibleReasons.map((reason) => [reason, 0])) as Record<
      InfeasibleReason,
      number
    >,
    routes: 0,
    placeStops: 0,
    routesOfOnePlace: 0,
    routesOfFivePlacesOrMore: 0,
    routesHoldingAPin: 0,
    routesWithABreakAskedFor: 0,
    routesWithABreakUnasked: 0,
    routesUnderADealbreaker: 0,
    routesOfSeveralMembers: 0,
    routesAtAnotherPace: 0,
    routesWithoutUnknownHours: 0,
    routesThatStayOutside: 0,
    stopsWithinKnownHours: 0,
    stopsWaitedFor: 0,
    stopsInATerritory: 0,
    stopsWarnedOfUnknownHours: 0,
    stopsWarnedOfAClosure: 0,
  };
}

/** What of a problem makes a Route of it count towards a constraint. */
interface Binding {
  readonly pins: boolean;
  readonly breakAsked: boolean;
  readonly dealbreaker: boolean;
  readonly severalMembers: boolean;
  readonly anotherPace: boolean;
  readonly unknownHoursLeftOut: boolean;
  readonly insideForbidden: boolean;
}

function bindingOf(problem: PlanningProblem): Binding {
  const places = problem.candidates.filter((candidate) => candidate.type === 'place');
  const forbidden = problem.party.members.flatMap((member) => member.dealbreakers);

  return {
    pins: problem.pinnedPlaceIds.length > 0,
    breakAsked: problem.break.required,
    dealbreaker: places.some((place) =>
      forbidden.some((dealbreaker) => place.flags[dealbreakerFlags[dealbreaker]]),
    ),
    severalMembers: problem.party.members.length > 1,
    anotherPace: partyPacePercent(problem.party) !== 100,
    unknownHoursLeftOut:
      problem.excludeUnknownHours &&
      places.some((place) => place.experience === 'inside' && place.hours.confidence === 'unknown'),
    insideForbidden: !problem.allowInside && places.some((place) => place.experience === 'inside'),
  };
}

function tallyRoute(
  coverage: Coverage,
  suiteCase: SuiteCase,
  binding: Binding,
  route: PlannedRoute,
): void {
  const knownHours = new Set(
    suiteCase.problem.candidates.flatMap((candidate) =>
      candidate.type === 'place' && candidate.hours.confidence === 'known'
        ? [candidate.placeId]
        : [],
    ),
  );
  let places = 0;
  let hasBreak = false;

  for (const stop of route.stops) {
    if (stop.type === 'break') {
      hasBreak = true;
      continue;
    }
    places += 1;
    if (stop.visitStartAt > stop.arriveAt) coverage.stopsWaitedFor += 1;
    if (knownHours.has(stop.placeId)) {
      coverage.stopsWithinKnownHours += 1;
      if (suiteCase.nestedPlaceIds.includes(stop.placeId)) coverage.stopsInATerritory += 1;
    }
    if (stop.warnings.includes('unknown-hours')) coverage.stopsWarnedOfUnknownHours += 1;
    if (stop.warnings.includes('temporarily-closed')) coverage.stopsWarnedOfAClosure += 1;
  }

  coverage.routes += 1;
  coverage.placeStops += places;
  if (places === 1) coverage.routesOfOnePlace += 1;
  if (places >= 5) coverage.routesOfFivePlacesOrMore += 1;
  if (binding.pins) coverage.routesHoldingAPin += 1;
  if (hasBreak && binding.breakAsked) coverage.routesWithABreakAskedFor += 1;
  if (hasBreak && !binding.breakAsked) coverage.routesWithABreakUnasked += 1;
  if (binding.dealbreaker) coverage.routesUnderADealbreaker += 1;
  if (binding.severalMembers) coverage.routesOfSeveralMembers += 1;
  if (binding.anotherPace) coverage.routesAtAnotherPace += 1;
  if (binding.unknownHoursLeftOut) coverage.routesWithoutUnknownHours += 1;
  if (binding.insideForbidden) coverage.routesThatStayOutside += 1;
}

/** Adds one request and the answers to its options to the counts. */
export function tally(
  coverage: Coverage,
  suiteCase: SuiteCase,
  answers: readonly (PlanningAnswer | null)[],
): void {
  coverage.cases += 1;
  coverage.scenarios[suiteCase.scenario] += 1;

  const first = answers[0] ?? null;
  if (first?.outcome === 'route') coverage.requestsWithARoute += 1;
  if (first?.outcome === 'infeasible') coverage.infeasible[first.reason] += 1;

  const isRoute = (answer: PlanningAnswer | null): boolean => answer?.outcome === 'route';
  if (answers.slice(0, FIRST_OPTIONS).filter(isRoute).length > 1) {
    coverage.requestsWithSeveralOptions += 1;
  }
  if (answers.slice(FIRST_OPTIONS).some(isRoute)) coverage.requestsWithAnotherOption += 1;
  if (answers.some((answer) => answer?.outcome === 'no-further-option')) {
    coverage.requestsShortOfOptions += 1;
  }

  const binding = bindingOf(suiteCase.problem);
  for (const answer of answers) {
    if (answer?.outcome === 'route') tallyRoute(coverage, suiteCase, binding, answer.route);
  }
}
