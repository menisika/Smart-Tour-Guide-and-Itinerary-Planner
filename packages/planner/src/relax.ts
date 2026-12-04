import {
  candidateNode,
  dealbreakerFlags,
  dealbreakers,
  FINISH_NODE,
  partyPacePercent,
  type PlanningAnswer,
  type PlanningCandidate,
  type PlanningProblem,
  type Relaxation,
  secondsAtPace,
  START_NODE,
} from '@promenade/contracts';

import { bufferSecondsOf, type PlannerConfig } from './config.ts';
import { coreOrder } from './core.ts';
import { exclusionRule } from './exclude.ts';
import { type Failure, planOption } from './option.ts';
import { compareIds } from './order.ts';
import { preselectCandidates } from './preselect.ts';
import { groundOf } from './schedule.ts';

/** The answer that nothing fits, with its reason and the ways out. */
export type InfeasibleAnswer = Extract<PlanningAnswer, { readonly outcome: 'infeasible' }>;

/** A whole of something stated in per cent. */
const PERCENT = 100;

/**
 * More time than any Outing takes, in seconds: added to a time budget, it
 * leaves a problem in which the time is never what is in the way.
 */
const NO_LIMIT_SECONDS = 0x7fffffff;

/**
 * The problem with one relaxation applied (`RTE-10`): what the person gets
 * by accepting it. The planner itself applies a relaxation this way before it
 * offers it, so whoever applies one otherwise is no longer promised a Route.
 *
 * - `time-budget` adds to the time budget and leaves the buffer as it is
 *   stated; the amount is enough for a buffer stated anew too
 *   ({@link infeasibleAnswer});
 * - `start-time` moves the start, later for a positive shift;
 * - `dealbreaker` lifts the Dealbreaker for every member who has it.
 */
export function applyRelaxation(problem: PlanningProblem, relaxation: Relaxation): PlanningProblem {
  switch (relaxation.relax) {
    case 'time-budget':
      return {
        ...problem,
        timeBudgetSeconds: problem.timeBudgetSeconds + relaxation.addSeconds,
      };
    case 'start-time':
      return { ...problem, startAt: problem.startAt + relaxation.shiftSeconds };
    case 'allow-inside':
      return { ...problem, allowInside: true };
    case 'include-unknown-hours':
      return { ...problem, excludeUnknownHours: false };
    case 'dealbreaker':
      return {
        ...problem,
        party: {
          members: problem.party.members.map((member) => ({
            ...member,
            dealbreakers: member.dealbreakers.filter((own) => own !== relaxation.dealbreaker),
          })),
        },
      };
    case 'pinned-place':
      return {
        ...problem,
        pinnedPlaceIds: problem.pinnedPlaceIds.filter((placeId) => placeId !== relaxation.placeId),
      };
    case 'break':
      // The Break is no longer a must; a Party that would like one still does.
      return { ...problem, break: { ...problem.break, required: false } };
  }
}

/** The times of a problem at the pace of its Party, read from the problem itself. */
function timesOf(problem: PlanningProblem) {
  const pace = partyPacePercent(problem.party);

  const leg = (from: number, to: number): number | null => {
    const seconds = problem.travel.seconds[from]?.[to];
    return seconds === undefined || seconds === null ? null : secondsAtPace(seconds, pace);
  };
  /** Pace changes the time at a Place and not the length of a Break. */
  const visit = (candidate: PlanningCandidate): number =>
    candidate.type === 'place'
      ? secondsAtPace(candidate.visitSeconds, pace)
      : candidate.visitSeconds;

  return { leg, visit };
}

/**
 * The least time from the start to the finish of a Route with one Place on
 * it — and a Break beside it, before or after, when the request asks for one —
 * over every Place the request does not forbid; `null` when there is none.
 * Opening hours are kept: the Party waits where it comes early. The time
 * budget is not looked at.
 */
function leastTimeWithOnePlace(problem: PlanningProblem): number | null {
  const { leg, visit } = timesOf(problem);
  const exclusionsOf = exclusionRule(problem);

  const finishOf = (chain: readonly number[]): number | null => {
    let at = problem.startAt;
    let node = START_NODE;

    for (const index of chain) {
      const candidate = problem.candidates[index];
      const there = leg(node, candidateNode(index));
      if (candidate === undefined || there === null) return null;

      const arriveAt = at + there;
      const stay = visit(candidate);
      let visitStartAt: number | null = null;
      if (candidate.hours.confidence === 'unknown') {
        visitStartAt = arriveAt;
      } else {
        for (const interval of candidate.hours.intervals) {
          const start = Math.max(arriveAt, interval.opensAt);
          if (start + stay > interval.closesAt) continue;
          if (visitStartAt === null || start < visitStartAt) visitStartAt = start;
        }
      }
      if (visitStartAt === null) return null;

      at = visitStartAt + stay;
      node = candidateNode(index);
    }

    const last = leg(node, FINISH_NODE);
    return last === null ? null : at + last;
  };

  const places: number[] = [];
  const breaks: number[] = [];
  problem.candidates.forEach((candidate, index) => {
    if (candidate.type === 'break') breaks.push(index);
    else if (exclusionsOf(candidate).length === 0) places.push(index);
  });

  const chains: number[][] = [];
  for (const place of places) {
    if (!problem.break.required) {
      chains.push([place]);
      continue;
    }
    for (const option of breaks) chains.push([place, option], [option, place]);
  }

  let least: number | null = null;
  for (const chain of chains) {
    const finishAt = finishOf(chain);
    if (finishAt !== null && (least === null || finishAt < least)) least = finishAt;
  }
  return least === null ? null : least - problem.startAt;
}

/**
 * The least time from the start to the finish over the pinned Places — and
 * the Break, when the request asks for one — by the exact search over the
 * mandatory core (ADR-0006, point 6); `null` when no time is enough.
 */
function leastTimeOfTheCore(problem: PlanningProblem, config: PlannerConfig): number | null {
  const unhurried = {
    ...problem,
    timeBudgetSeconds: problem.timeBudgetSeconds + NO_LIMIT_SECONDS,
  };
  const preselection = preselectCandidates(unhurried, config);
  if (preselection.blockedPins.length > 0) return null;

  const ground = groundOf(unhurried, preselection);
  const pins: number[] = [];
  const options: number[] = [];
  ground.stops.forEach((stop, stopIndex) => {
    if (stop.pinned) pins.push(stopIndex);
    if (stop.isBreak) options.push(stopIndex);
  });

  const core = coreOrder(ground, pins, options, problem.break.required, config.search.coreSteps);
  return core === null ? null : core.finishAt - problem.startAt;
}

/**
 * "Add N seconds": by how much the time budget has to grow for the least
 * Route there is — the pinned Places where the request has any, one Place
 * where it has none, the Break where one is asked for. `null` when time is
 * not what the request lacks, or when no time is enough.
 *
 * Whoever writes a planning problem states its buffer as a share of the time
 * budget (`bufferSecondsOf`), so a longer budget comes back with a longer
 * buffer. The amount is therefore enough both ways: with the buffer left as
 * the problem states it, and with the buffer stated anew for the longer
 * budget.
 */
function moreTime(problem: PlanningProblem, config: PlannerConfig): Relaxation | null {
  const direct = timesOf(problem).leg(START_NODE, FINISH_NODE);
  const core =
    problem.pinnedPlaceIds.length > 0
      ? leastTimeOfTheCore(problem, config)
      : leastTimeWithOnePlace(problem);
  if (direct === null || core === null) return null;

  // The walk from the start to the finish has to fit by itself as well.
  const least = Math.max(core, direct);
  const withBufferKept = least - (problem.timeBudgetSeconds - problem.bufferSeconds);
  if (withBufferKept <= 0) return null;

  const usablePercent = PERCENT - config.bufferPercent;
  const withBufferAnew =
    usablePercent > 0
      ? Math.ceil((least * PERCENT) / usablePercent) - problem.timeBudgetSeconds
      : withBufferKept;

  return { relax: 'time-budget', addSeconds: Math.max(withBufferKept, withBufferAnew) };
}

/**
 * The shifts of the start worth trying, the nearest first, and of two equally
 * near the later one: for each stop the Route has to hold or could hold, and
 * each of its opening intervals, the shift that brings the Party there as it
 * opens, and the one that ends the visit as it closes. The stops are the
 * pinned Places where the request has any and otherwise every Place it does
 * not forbid, with the Break options when a Break is asked for.
 */
function startShifts(problem: PlanningProblem): number[] {
  const { leg, visit } = timesOf(problem);
  const exclusionsOf = exclusionRule(problem);
  const pinned = new Set(problem.pinnedPlaceIds);
  const shifts = new Set<number>();

  problem.candidates.forEach((candidate, index) => {
    const concerned =
      candidate.type === 'break'
        ? problem.break.required
        : pinned.size > 0
          ? pinned.has(candidate.placeId)
          : exclusionsOf(candidate).length === 0;
    const there = leg(START_NODE, candidateNode(index));
    if (!concerned || there === null || candidate.hours.confidence === 'unknown') return;

    for (const interval of candidate.hours.intervals) {
      const later = interval.opensAt - there - problem.startAt;
      if (later > 0) shifts.add(later);

      const earlier = interval.closesAt - visit(candidate) - there - problem.startAt;
      if (earlier < 0 && problem.startAt + earlier >= 0) shifts.add(earlier);
    }
  });

  return [...shifts].sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
}

/**
 * Says that nothing fits, why, and what to relax (`RTE-10`; ADR-0006,
 * point 6). `failure` is what the plan of the first option ended with.
 *
 * **The ways out.** Every relaxation listed gives a Route when it is applied
 * alone, by {@link applyRelaxation}: each is tried on the problem before it is
 * offered, with a plan that stops as soon as it knows a Route exists — more
 * time twice, with the buffer kept and with the buffer stated anew. Where
 * no single change gives a Route the list is empty, and the next answer,
 * after the person has changed something, says what is left. In the order of
 * the list:
 *
 * 1. "add N seconds" — the least time the pinned Places take, by the exact
 *    search over the mandatory core, or the least for one Place where nothing
 *    is pinned;
 * 2. "start later or earlier" — the nearest shift that meets an opening
 *    interval, out of as many as the configuration lets be tried. It comes
 *    first where every Place is closed: more time would only be spent waiting;
 * 3. "do without the Break";
 * 4. "allow going inside";
 * 5. "include Places with unknown hours";
 * 6. "unpin this Place", for each pinned Place whose leaving is enough, by
 *    identifier;
 * 7. "lift this Dealbreaker" — offered only to a Party of one, whose only
 *    member owns every Dealbreaker of the request. Nobody but its owner is
 *    ever offered to lift a Dealbreaker (specification §4.5), and a planning
 *    problem does not say who is asking.
 *
 * **The reason** names what stands in the way, by what the plan lacked:
 *
 * - `no-path` — no path from the start to the finish; nothing relaxes that;
 * - `budget-below-travel` — the walk from the start to the finish does not
 *   fit, and more time alone gives a Route: the first relaxation says how much;
 * - `pinned-do-not-fit` — a pinned Place is forbidden by the request, or the
 *   pinned Places have no order that is a Route;
 * - `all-closed` — there are Places within reach, and every one of them is
 *   closed while the Party could be there;
 * - `nothing-fits` — anything else: the Break that was asked for, Places too
 *   far for the time, or more than one thing at once.
 */
export function infeasibleAnswer(
  problem: PlanningProblem,
  config: PlannerConfig,
  failure: Failure,
): InfeasibleAnswer {
  if (failure.missing === 'path') {
    return { outcome: 'infeasible', reason: 'no-path', relaxations: [] };
  }

  const hasRoute = (relaxed: PlanningProblem): boolean =>
    planOption(relaxed, config, 0, 0, [], 'probe')?.found === true;
  const helps = (relaxation: Relaxation): boolean => {
    const relaxed = applyRelaxation(problem, relaxation);
    if (!hasRoute(relaxed)) return false;
    // More time is to help whoever states the buffer anew as well.
    return (
      relaxation.relax !== 'time-budget' ||
      hasRoute({
        ...relaxed,
        bufferSeconds: bufferSecondsOf(config, relaxed.timeBudgetSeconds),
      })
    );
  };
  const relaxations: Relaxation[] = [];
  const offer = (relaxation: Relaxation | null): void => {
    if (relaxation !== null && helps(relaxation)) relaxations.push(relaxation);
  };

  if (failure.missing === 'walk-time') {
    // Without more time there is no Route whatever else is changed.
    offer(moreTime(problem, config));
    return {
      outcome: 'infeasible',
      reason: relaxations.length > 0 ? 'budget-below-travel' : 'nothing-fits',
      relaxations,
    };
  }

  const allClosed =
    failure.missing === 'place' &&
    failure.preselection.places.length === 0 &&
    failure.preselection.left.closed > 0;

  const offerShift = (): void => {
    for (const shiftSeconds of startShifts(problem).slice(0, config.relaxations.startShiftTries)) {
      const relaxation: Relaxation = { relax: 'start-time', shiftSeconds };
      if (!helps(relaxation)) continue;
      relaxations.push(relaxation);
      return;
    }
  };

  if (allClosed) {
    offerShift();
    offer(moreTime(problem, config));
  } else {
    offer(moreTime(problem, config));
    offerShift();
  }

  if (problem.break.required) offer({ relax: 'break' });

  const places = problem.candidates.filter((candidate) => candidate.type === 'place');
  if (!problem.allowInside && places.some((place) => place.experience === 'inside')) {
    offer({ relax: 'allow-inside' });
  }
  if (
    problem.excludeUnknownHours &&
    places.some((place) => place.experience === 'inside' && place.hours.confidence === 'unknown')
  ) {
    offer({ relax: 'include-unknown-hours' });
  }

  for (const placeId of [...problem.pinnedPlaceIds].sort(compareIds)) {
    offer({ relax: 'pinned-place', placeId });
  }

  const [only, ...others] = problem.party.members;
  if (only !== undefined && others.length === 0) {
    for (const dealbreaker of dealbreakers) {
      if (
        only.dealbreakers.includes(dealbreaker) &&
        places.some((place) => place.flags[dealbreakerFlags[dealbreaker]])
      ) {
        offer({ relax: 'dealbreaker', dealbreaker });
      }
    }
  }

  return {
    outcome: 'infeasible',
    reason:
      failure.missing === 'pinned-places'
        ? 'pinned-do-not-fit'
        : allClosed
          ? 'all-closed'
          : 'nothing-fits',
    relaxations,
  };
}
