import type { BreakCandidate, PlaceCandidate, PlanningProblem } from '@promenade/contracts';

import { currentPlannerConfig, type PlannerConfig } from './config.ts';
import { type Exclusion, exclusionRule } from './exclude.ts';
import { compareIds } from './order.ts';
import { fitRule } from './reach.ts';
import { type PlaceScore, placeScorer } from './score.ts';

/** A Place the search works on. */
export interface PreselectedPlace {
  readonly place: PlaceCandidate;
  /** Its position among the candidates of the problem; `candidateNode` gives its row of the matrix. */
  readonly candidateIndex: number;
  /** True when the request pins the Place: it must be on the Route (`EDT-3`). */
  readonly pinned: boolean;
  readonly score: PlaceScore;
}

/** A Break option the search may reserve time at. */
export interface PreselectedBreak {
  readonly option: BreakCandidate;
  readonly candidateIndex: number;
}

/** A pinned Place that may not be on any Route of the problem, with every reason. */
export interface BlockedPin {
  readonly placeId: string;
  readonly exclusions: readonly Exclusion[];
}

/** How many Places of the problem were left out, by the step of the rule that left them. */
export interface LeftOut {
  /** Forbidden by the request: a Dealbreaker, a closure, a kind left out by default. */
  readonly excluded: number;
  /** No way leads there from the start and on to the finish. */
  readonly noPath: number;
  /** The way there and on, with the visit, takes more than the time there is. */
  readonly overBudget: number;
  /** Not open for the length of a visit while the Party could be there. */
  readonly closed: number;
  /** Its kind was at the ceiling. */
  readonly kindCeiling: number;
  /** The list was full. */
  readonly limit: number;
  /** Held by an option before this one, which this one may not repeat (`RTE-7`). */
  readonly barred: number;
}

/** What the search works on, out of all the candidates of a problem. */
export interface Preselection {
  /** The configuration the rule was applied with. */
  readonly configId: string;
  /** By worth, then by score, then by popularity level, then by Place identifier. */
  readonly places: readonly PreselectedPlace[];
  /** The Break options that fit, by identifier. They are not Places and not under the limit. */
  readonly breaks: readonly PreselectedBreak[];
  /**
   * Pinned Places the problem forbids, by identifier. With one of them no
   * Route fits; the reasons tell what the person may relax (`RTE-10`).
   */
  readonly blockedPins: readonly BlockedPin[];
  readonly left: LeftOut;
}

const NOTHING_BARRED: ReadonlySet<string> = new Set();

/**
 * By worth, then by score, then by popularity level — the higher first —,
 * then by Place identifier. Where the configuration weighs no visit, the
 * worth is the score.
 */
export function byRank(
  a: Pick<PreselectedPlace, 'place' | 'score'>,
  b: Pick<PreselectedPlace, 'place' | 'score'>,
): number {
  return (
    b.score.worth - a.score.worth ||
    b.score.total - a.score.total ||
    b.score.popularityLevel - a.score.popularityLevel ||
    compareIds(a.place.placeId, b.place.placeId)
  );
}

/**
 * Reduces the candidates of a problem to what the search works on, by the
 * fixed rule of ADR-0006, point 12:
 *
 * 1. leave out every Place the request forbids ({@link exclusionRule});
 * 2. keep every pinned Place that is left;
 * 3. of the others, keep those that can be on a Route at all ({@link fitRule});
 * 4. order them by worth for the request (`worthOf`), then by score,
 *    then by popularity level, then by Place identifier;
 * 5. take them in that order, passing over a Place whose kind is at its
 *    ceiling, until the list is at the limit.
 *
 * Pinned Places count toward the ceiling of their kind and toward the limit,
 * and are kept even beyond both: a pin is a hard constraint, the two numbers
 * only bound the search.
 *
 * An option after the first is planned without some Places of the options
 * before it (`RTE-7`). They are `barred`: left out before step 3 and counted
 * apart, so that the list is filled from the Places that remain. A pinned
 * Place is never barred. Scores and popularity levels are those of the whole
 * problem, whatever is barred.
 *
 * The result depends on what the problem holds and never on the order it
 * lists it in.
 */
export function preselectCandidates(
  problem: PlanningProblem,
  config: PlannerConfig = currentPlannerConfig,
  barred: ReadonlySet<string> = NOTHING_BARRED,
): Preselection {
  const exclusionsOf = exclusionRule(problem);
  const scoreOf = placeScorer(problem, config);
  const pinnedIds = new Set(problem.pinnedPlaceIds);

  const allowed: PreselectedPlace[] = [];
  const allowedIndexes = new Set<number>();
  const breaks: PreselectedBreak[] = [];
  const blockedPins: BlockedPin[] = [];
  const left = {
    excluded: 0,
    noPath: 0,
    overBudget: 0,
    closed: 0,
    kindCeiling: 0,
    limit: 0,
    barred: 0,
  };

  problem.candidates.forEach((candidate, candidateIndex) => {
    if (candidate.type === 'break') {
      breaks.push({ option: candidate, candidateIndex });
      return;
    }

    const pinned = pinnedIds.has(candidate.placeId);
    const exclusions = exclusionsOf(candidate);
    if (exclusions.length > 0) {
      left.excluded += 1;
      if (pinned) blockedPins.push({ placeId: candidate.placeId, exclusions });
      return;
    }
    if (!pinned && barred.has(candidate.placeId)) {
      left.barred += 1;
      return;
    }

    allowed.push({ place: candidate, candidateIndex, pinned, score: scoreOf(candidate) });
    allowedIndexes.add(candidateIndex);
  });

  // A Route stands at allowed Places and at Break options, and nowhere else.
  const misfitOf = fitRule(
    problem,
    (candidateIndex) =>
      allowedIndexes.has(candidateIndex) || problem.candidates[candidateIndex]?.type === 'break',
  );

  const places: PreselectedPlace[] = [];
  const countByKind = new Map<string, number>();
  const keep = (entry: PreselectedPlace): void => {
    places.push(entry);
    countByKind.set(entry.place.kind, (countByKind.get(entry.place.kind) ?? 0) + 1);
  };

  const ranked: PreselectedPlace[] = [];
  for (const entry of allowed) {
    if (entry.pinned) {
      keep(entry);
      continue;
    }

    const misfit = misfitOf(entry.candidateIndex);
    if (misfit === null) ranked.push(entry);
    else if (misfit === 'no-path') left.noPath += 1;
    else if (misfit === 'over-budget') left.overBudget += 1;
    else left.closed += 1;
  }

  for (const entry of ranked.sort(byRank)) {
    if ((countByKind.get(entry.place.kind) ?? 0) >= config.preselection.kindCeiling) {
      left.kindCeiling += 1;
    } else if (places.length >= config.preselection.limit) {
      left.limit += 1;
    } else {
      keep(entry);
    }
  }

  return {
    configId: config.id,
    places: places.sort(byRank),
    breaks: breaks
      .filter((entry) => misfitOf(entry.candidateIndex) === null)
      .sort((a, b) => compareIds(a.option.breakId, b.option.breakId)),
    blockedPins: blockedPins.sort((a, b) => compareIds(a.placeId, b.placeId)),
    left,
  };
}
