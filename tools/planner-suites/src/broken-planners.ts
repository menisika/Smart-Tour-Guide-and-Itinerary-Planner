/**
 * Deliberately broken planners, each with one defect, which the verifier must
 * catch on the generated set (ADR-0006, point 9; ADR-0027, point 1). They are
 * what proves that the acceptance suite can fail, and that the verifier still
 * sees each thing it is there to see: a verifier gone blind to opening hours
 * lets the planner that ignores them through, and the test of this file fails.
 *
 * A broken planner is the real one with one thing wrong around it, since the
 * suites reach the planner through `planRoute` alone:
 *
 * - it plans another problem than the one asked — every door a second wider,
 *   no buffer, a Dealbreaker forgotten — and answers with that Route, exactly
 *   as a planner with that mistake inside would; or
 * - it plans the problem asked and spoils the Route — a leg counted twice, a
 *   warning dropped.
 *
 * Every code the verifier can report is the defect of one of them at least,
 * which a test holds: a new code needs a new broken planner.
 */
import {
  candidateNode,
  type Dealbreaker,
  dealbreakers,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningCandidate,
  type PlanningProblem,
  type RouteStop,
  type RouteViolation,
  type RouteViolationCode,
} from '@promenade/contracts';
import { planRoute } from '@promenade/planner';

import { checkCase, type Finding, type Planner } from './acceptance.ts';
import type { SuiteCase } from './scenarios.ts';

export interface BrokenPlanner {
  /** What the planner does wrong, as the end of "a planner that …". */
  readonly name: string;
  readonly plan: Planner;
  /** The code by which the verifier names the defect. */
  readonly caughtAs: RouteViolationCode;
  /** The Dealbreaker the violation names, where the defect is about one. */
  readonly dealbreaker: Dealbreaker | null;
}

/** True when the violation is the one this planner's defect shows as. */
export function namesTheDefect(broken: BrokenPlanner, violation: RouteViolation): boolean {
  return (
    violation.code === broken.caughtAs &&
    (broken.dealbreaker === null || violation.dealbreaker === broken.dealbreaker)
  );
}

/** Where the suite rejected a Route of a broken planner for the defect it has. */
export interface Catch {
  /** How many problems the suite had checked when it did. */
  readonly after: number;
  readonly suiteCase: SuiteCase;
  readonly finding: Finding;
}

/**
 * Runs the acceptance check on the cases, in their order, until the verifier
 * rejects a Route of the broken planner with the violation that names its
 * defect; `null` when it never does — the defect went through.
 */
export function firstCatch(broken: BrokenPlanner, cases: readonly SuiteCase[]): Catch | null {
  for (const [index, suiteCase] of cases.entries()) {
    const finding = checkCase(broken.plan, suiteCase).findings.find((found) =>
      found.violations.some((violation) => namesTheDefect(broken, violation)),
    );
    if (finding !== undefined) return { after: index + 1, suiteCase, finding };
  }
  return null;
}

// ── Planning another problem than the one asked ─────────────────────────────

type Change = (problem: PlanningProblem) => PlanningProblem;

function eachCandidate(change: (candidate: PlanningCandidate) => PlanningCandidate): Change {
  return (problem) => ({ ...problem, candidates: problem.candidates.map(change) });
}

function eachPlace(change: (place: PlaceCandidate) => PlaceCandidate): Change {
  return eachCandidate((candidate) => (candidate.type === 'place' ? change(candidate) : candidate));
}

/** Every opening moved at its two ends by these seconds. */
function doorsMoved(opensBy: number, closesBy: number): Change {
  return eachCandidate((candidate) =>
    candidate.hours.confidence === 'unknown'
      ? candidate
      : {
          ...candidate,
          hours: {
            confidence: 'known',
            intervals: candidate.hours.intervals.map((interval) => ({
              opensAt: Math.max(0, interval.opensAt + opensBy),
              closesAt: interval.closesAt + closesBy,
            })),
          },
        },
  );
}

function withoutDealbreaker(dealbreaker: Dealbreaker): Change {
  return (problem) => ({
    ...problem,
    party: {
      members: problem.party.members.map((member) => ({
        ...member,
        dealbreakers: member.dealbreakers.filter((own) => own !== dealbreaker),
      })),
    },
  });
}

/** The problem without its first pinned Place: not pinned, and not a candidate either. */
const withoutFirstPin: Change = (problem) => {
  const [skipped] = problem.pinnedPlaceIds;
  const index = problem.candidates.findIndex(
    (candidate) => candidate.type === 'place' && candidate.placeId === skipped,
  );
  if (skipped === undefined || index < 0) return problem;

  const node = candidateNode(index);
  return {
    ...problem,
    pinnedPlaceIds: problem.pinnedPlaceIds.filter((placeId) => placeId !== skipped),
    candidates: problem.candidates.filter((_, at) => at !== index),
    travel: {
      ...problem.travel,
      seconds: problem.travel.seconds
        .filter((_, from) => from !== node)
        .map((row) => row.filter((_, to) => to !== node)),
    },
  };
};

/** Five minutes, wherever the problem says there is no path. */
const GUESSED_SECONDS = 300;

const withGuessedPaths: Change = (problem) => ({
  ...problem,
  travel: {
    ...problem.travel,
    seconds: problem.travel.seconds.map((row) => row.map((seconds) => seconds ?? GUESSED_SECONDS)),
  },
});

/** The time from A to B read where the time from B to A is. */
const withWalksReversed: Change = (problem) => ({
  ...problem,
  travel: {
    ...problem.travel,
    seconds: problem.travel.seconds.map((row, from) =>
      row.map((_, to) => problem.travel.seconds[to]?.[from] ?? null),
    ),
  },
});

const atNormalPace: Change = (problem) => ({
  ...problem,
  party: {
    members: problem.party.members.map((member) => ({ ...member, pacePercent: 100 })),
  },
});

// ── Spoiling the Route of the problem asked ─────────────────────────────────

type Spoil = (route: PlannedRoute) => PlannedRoute;

function later(stop: RouteStop, seconds: number): RouteStop {
  return {
    ...stop,
    arriveAt: stop.arriveAt + seconds,
    visitStartAt: stop.visitStartAt + seconds,
    departAt: stop.departAt + seconds,
  };
}

/**
 * The first leg that takes any time, counted twice: everything after it is
 * that much later. With `stated` the Route also says the leg is twice as
 * long, so that it agrees with itself and only the problem's own times tell.
 */
function firstLegTwice(stated: boolean): Spoil {
  return (route) => {
    const index = route.legs.findIndex((leg) => leg.travelSeconds > 0);
    const seconds = route.legs[index]?.travelSeconds;
    if (seconds === undefined) return route;

    return {
      ...route,
      stops: route.stops.map((stop, at) => (at >= index ? later(stop, seconds) : stop)),
      legs: stated
        ? route.legs.map((leg, at) => (at === index ? { travelSeconds: seconds * 2 } : leg))
        : route.legs,
      finishAt: route.finishAt + seconds,
    };
  };
}

const withoutWarnings: Spoil = (route) => ({
  ...route,
  stops: route.stops.map((stop) => (stop.type === 'place' ? { ...stop, warnings: [] } : stop)),
});

/** The last stop once more, straight after itself. */
const lastStopTwice: Spoil = (route) => {
  const last = route.stops.at(-1);
  if (last === undefined) return route;

  const visit = last.departAt - last.visitStartAt;
  return {
    ...route,
    stops: [
      ...route.stops,
      {
        ...last,
        arriveAt: last.departAt,
        visitStartAt: last.departAt,
        departAt: last.departAt + visit,
      },
    ],
    legs: [...route.legs.slice(0, -1), { travelSeconds: 0 }, ...route.legs.slice(-1)],
    finishAt: route.finishAt + visit,
  };
};

/** The first stop at a Place, under an identifier the problem does not hold. */
const firstPlaceRenamed: Spoil = (route) => {
  const index = route.stops.findIndex((stop) => stop.type === 'place');
  return {
    ...route,
    stops: route.stops.map((stop, at) =>
      at === index && stop.type === 'place' ? { ...stop, placeId: `${stop.placeId}-moved` } : stop,
    ),
  };
};

/**
 * The broken planners, built around a planner that works — the real one
 * unless a test says otherwise.
 */
export function brokenPlanners(honest: Planner = planRoute): BrokenPlanner[] {
  const plans = (
    name: string,
    caughtAs: RouteViolationCode,
    change: Change,
    dealbreaker: Dealbreaker | null = null,
  ): BrokenPlanner => ({
    name,
    caughtAs,
    dealbreaker,
    plan: (problem) => honest(change(problem)),
  });
  const spoils = (name: string, caughtAs: RouteViolationCode, spoil: Spoil): BrokenPlanner => ({
    name,
    caughtAs,
    dealbreaker: null,
    plan: (problem) => {
      const answer = honest(problem);
      return answer.outcome === 'route' ? { ...answer, route: spoil(answer.route) } : answer;
    },
  });

  return [
    // The five of the work plan.
    plans(
      'ignores a window by one second: starts a visit a second before the door opens',
      'outside-opening-hours',
      doorsMoved(-1, 0),
    ),
    plans(
      'ignores a window by one second: ends a visit a second after the door closes',
      'outside-opening-hours',
      doorsMoved(0, 1),
    ),
    plans('drops the buffer', 'over-time-budget', (problem) => ({ ...problem, bufferSeconds: 0 })),
    ...dealbreakers.map((dealbreaker) =>
      plans(
        `ignores the Dealbreaker ${dealbreaker}`,
        'dealbreaker',
        withoutDealbreaker(dealbreaker),
        dealbreaker,
      ),
    ),
    spoils('double-counts a leg on its clock', 'schedule-mismatch', firstLegTwice(false)),
    spoils(
      'double-counts a leg and states it twice as long',
      'leg-time-mismatch',
      firstLegTwice(true),
    ),
    plans('skips a pin', 'pinned-place-missing', withoutFirstPin),

    // One for every other thing the verifier is there to see.
    plans('forgets the Break that was asked for', 'break-missing', (problem) => ({
      ...problem,
      break: { required: false },
    })),
    plans('goes inside when the request says not to', 'inside-not-allowed', (problem) => ({
      ...problem,
      allowInside: true,
    })),
    plans(
      'visits a Place that has closed for good',
      'permanently-closed',
      eachPlace((place) =>
        place.status === 'permanently-closed' ? { ...place, status: 'open' } : place,
      ),
    ),
    plans(
      'goes inside a Place that is closed for a time',
      'temporarily-closed-inside',
      eachPlace((place) =>
        place.status === 'temporarily-closed' ? { ...place, status: 'open' } : place,
      ),
    ),
    plans(
      'keeps the Places with unknown hours that the request leaves out',
      'unknown-hours-excluded',
      (problem) => ({ ...problem, excludeUnknownHours: false }),
    ),
    spoils('gives no warning', 'warning-missing', withoutWarnings),
    plans('walks where there is no path', 'no-path', withGuessedPaths),
    plans('reads the walk back for the walk there', 'leg-time-mismatch', withWalksReversed),
    plans('walks at the normal pace whoever is in the Party', 'leg-time-mismatch', atNormalPace),
    plans(
      'cuts every visit short by a minute',
      'visit-time-mismatch',
      eachPlace((place) => ({ ...place, visitSeconds: Math.max(0, place.visitSeconds - 60) })),
    ),
    spoils('answers for another Travel Mode', 'travel-mode-mismatch', (route) => ({
      ...route,
      travelMode: 'bicycle',
    })),
    spoils('visits a Place twice', 'duplicate-stop', lastStopTwice),
    spoils('stops at a Place the problem does not hold', 'unknown-stop', firstPlaceRenamed),
  ];
}
