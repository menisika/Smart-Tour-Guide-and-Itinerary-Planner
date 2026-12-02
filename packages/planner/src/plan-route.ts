import {
  FINISH_NODE,
  latestFinishAt,
  partyPacePercent,
  type PlaceCandidate,
  type PlanningAnswer,
  type PlanningProblem,
  type Relaxation,
  type RouteStop,
  secondsAtPace,
  START_NODE,
  type StopReason,
  type StopWarning,
} from '@promenade/contracts';

import { type PlannerConfig, plannerConfigById } from './config.ts';
import { preselectCandidates } from './preselect.ts';
import { seededGenerator } from './random.ts';
import { requestHash } from './request-hash.ts';
import { type Ground, groundOf, type Timetable, timetableOf } from './schedule.ts';
import { themeContributions } from './score.ts';
import { type SearchOutcome, searchRoute } from './search.ts';

/**
 * A problem names a planner configuration this build does not hold. Nothing
 * is planned with another one in its place: a Route is a function of the
 * numbers it was planned with (`NFR-2`), so the caller has to name a
 * configuration that exists.
 */
export class UnknownPlannerConfigError extends Error {
  readonly plannerConfigId: string;

  constructor(plannerConfigId: string) {
    super(`No planner configuration is called "${plannerConfigId}".`);
    this.name = 'UnknownPlannerConfigError';
    this.plannerConfigId = plannerConfigId;
  }
}

/** How many themes "why it is here" names. */
const LEADING_THEMES = 2;

function warningsOf(place: PlaceCandidate): StopWarning[] {
  const warnings: StopWarning[] = [];
  if (place.experience === 'inside' && place.hours.confidence === 'unknown') {
    warnings.push('unknown-hours');
  }
  if (place.status === 'temporarily-closed') warnings.push('temporarily-closed');
  return warnings;
}

/** The themes that speak most for the Place, for this Party, by the numbers of its score. */
function reasonsOf(
  problem: PlanningProblem,
  place: PlaceCandidate,
  config: PlannerConfig,
): StopReason[] {
  return themeContributions(problem.party, place, config)
    .filter((reason) => reason.contribution > 0)
    .slice(0, LEADING_THEMES);
}

function stopsOf(
  problem: PlanningProblem,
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
        why: reasonsOf(problem, source.place, config),
      },
    ];
  });
}

function holdsPlace(ground: Ground, timetable: Timetable): boolean {
  return timetable.stops.some((timed) => ground.stops[timed.stopIndex]?.isBreak === false);
}

/** A search that found no Route, as what the person may relax (`RTE-10`). */
function relaxationsOf(
  ground: Ground,
  outcome: Exclude<SearchOutcome, { found: true }>,
): Relaxation[] {
  if (outcome.missing === 'break') return [{ relax: 'break' }];

  return outcome.stopIndexes.flatMap((stopIndex): Relaxation[] => {
    const source = ground.stops[stopIndex]?.source;
    return source !== undefined && 'place' in source
      ? [{ relax: 'pinned-place', placeId: source.place.placeId }]
      : [];
  });
}

/**
 * Plans one Route for a problem (`RTE-3`): the deterministic planner of
 * ADR-0006, the same on the server, on the phone and in the browser.
 *
 * 1. The problem names its configuration; an identifier that names none is
 *    refused with {@link UnknownPlannerConfigError}.
 * 2. The candidates are reduced by the fixed rule of the preselection. A
 *    pinned Place the request itself forbids ends the planning there.
 * 3. The iterated local search builds the Route over what is left, seeded
 *    from the hash of the request and the option number.
 * 4. A Route that lasts longer than the configured length gets a Break even
 *    when none was asked for (`RTE-5`): the search runs once more with a Break
 *    that must be on the Route. Where no Break option fits, or the Break
 *    would leave the Route without a single Place, the Route without one
 *    stands — only a Break the request asks for can make a problem infeasible.
 *
 * The answer is a Route — of many Places, of one (`RTE-11`), or the walk from
 * the start to the finish alone when no Place fits — or the statement that
 * nothing fits, with what is in the way: the time the walk itself lacks, the
 * pinned Places, the Break. The same problem always gives the same answer,
 * however it lists its candidates (`NFR-2`).
 */
export function planRoute(problem: PlanningProblem): PlanningAnswer {
  const config = plannerConfigById(problem.versions.plannerConfigId);
  if (config === undefined) throw new UnknownPlannerConfigError(problem.versions.plannerConfigId);

  const direct = problem.travel.seconds[START_NODE]?.[FINISH_NODE] ?? null;
  if (direct === null) return { outcome: 'infeasible', reason: 'no-path', relaxations: [] };

  const walkEndsAt = problem.startAt + secondsAtPace(direct, partyPacePercent(problem.party));
  const deadline = latestFinishAt(problem);
  if (walkEndsAt > deadline) {
    return {
      outcome: 'infeasible',
      reason: 'budget-below-travel',
      relaxations: [{ relax: 'time-budget', addSeconds: walkEndsAt - deadline }],
    };
  }

  const preselection = preselectCandidates(problem, config);
  if (preselection.blockedPins.length > 0) {
    return {
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: preselection.blockedPins.map((pin) => ({
        relax: 'pinned-place',
        placeId: pin.placeId,
      })),
    };
  }

  const ground = groundOf(problem, preselection);
  const hash = requestHash(problem);
  const search = (mustBreak: boolean): SearchOutcome =>
    searchRoute(
      ground,
      { ...config.search, runLength: config.monotony.runLength, mustBreak },
      seededGenerator(hash, problem.optionNumber),
    );

  const first = search(problem.break.required);
  if (!first.found) {
    return {
      outcome: 'infeasible',
      reason: first.missing === 'break' ? 'nothing-fits' : 'pinned-do-not-fit',
      relaxations: relaxationsOf(ground, first),
    };
  }

  let timetable = timetableOf(ground, first.order);
  if (timetable === null) throw new Error('The search answered with an order that is no Route.');

  const isLong = timetable.finishAt - problem.startAt > config.breaks.afterSeconds;
  if (isLong && !problem.break.required && preselection.breaks.length > 0) {
    const withBreak = search(true);
    const second = withBreak.found ? timetableOf(ground, withBreak.order) : null;
    // A Break may cost the Route a Place or two, never all of them.
    if (second !== null && (holdsPlace(ground, second) || !holdsPlace(ground, timetable))) {
      timetable = second;
    }
  }

  return {
    outcome: 'route',
    route: {
      origin: 'planner',
      travelMode: problem.travelMode,
      optionNumber: problem.optionNumber,
      character: 'classic',
      startAt: problem.startAt,
      stops: stopsOf(problem, config, ground, timetable),
      legs: [
        ...timetable.stops.map((timed) => ({ travelSeconds: timed.travelSeconds })),
        { travelSeconds: timetable.lastLegSeconds },
      ],
      finishAt: timetable.finishAt,
    },
  };
}
