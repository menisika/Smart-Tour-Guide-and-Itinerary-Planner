import {
  type Party,
  type PlaceCandidate,
  type PlanningCandidate,
  type PlanningProblem,
  SCORE_SCALE,
  type ThemeReason,
} from '@promenade/contracts';

import { FULL_LEAN_PERCENT, type PlannerConfig } from './config.ts';
import { compareIds, wholeQuotient } from './order.ts';

/** A weight times a score, both at `SCORE_SCALE`. */
const PRODUCT_SCALE = SCORE_SCALE * SCORE_SCALE;

/**
 * Popularity tells apart the most viewed quarter of Places and nothing below
 * it (ADR-0015, point 7): a Place is popular when it is viewed more than at
 * least three in four.
 */
const QUARTERS = 4;
const QUARTERS_BELOW = 3;

/** What a theme adds to the score of a Place for one member, at the scale of the configuration. */
function weighted(weight: number, score: number, config: PlannerConfig): number {
  return wholeQuotient(weight * score * config.scoreScale, PRODUCT_SCALE);
}

/** How many of the sorted values are smaller than `value`. */
function countBelow(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = low + Math.trunc((high - low) / 2);
    if ((sorted[middle] ?? value) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The popularity level of each Place among the candidates, by Place
 * identifier, in the fixed point of `SCORE_SCALE`.
 *
 * It is 0 for every Place outside the most viewed quarter, and rises through
 * that quarter to `SCORE_SCALE` for the most viewed Place. The level is the
 * rank of a Place and not its number of views: views are spread so unevenly
 * that one famous Place would make every other look unknown. Places viewed
 * equally have the same level; a group of them that lies across the border of
 * the quarter stays out, so a Place nobody viewed is never popular.
 */
export function popularityLevels(
  candidates: readonly PlanningCandidate[],
): ReadonlyMap<string, number> {
  const places = candidates.filter((candidate) => candidate.type === 'place');
  const count = places.length;
  const sorted = places.map((place) => place.popularity).sort((a, b) => a - b);

  const levels = new Map<string, number>();
  for (const place of places) {
    const below = countBelow(sorted, place.popularity);
    const intoTheQuarter = QUARTERS * (below + 1) - QUARTERS_BELOW * count;
    const popular = QUARTERS * below >= QUARTERS_BELOW * count;

    levels.set(
      place.placeId,
      popular ? Math.min(SCORE_SCALE, Math.ceil((SCORE_SCALE * intoTheQuarter) / count)) : 0,
    );
  }
  return levels;
}

/**
 * From the whole lean of a request to familiar, through 0, to the whole lean
 * to unusual (`RTE-14`).
 */
export function leanOf(problem: Pick<PlanningProblem, 'unusualPercent'>): number {
  return FULL_LEAN_PERCENT - 2 * problem.unusualPercent;
}

/**
 * What popularity gives to the score of a Place for one member, or takes from
 * it, at the scale of the configuration: the weight of the configuration
 * times the popularity level of the Place times the lean of the request.
 */
export function popularityPart(
  config: PlannerConfig,
  popularityLevel: number,
  lean: number,
): number {
  return wholeQuotient(
    config.popularityWeight * popularityLevel * lean * config.scoreScale,
    PRODUCT_SCALE * FULL_LEAN_PERCENT,
  );
}

/** The score of a Place for a request, at the scale of the configuration. */
export interface PlaceScore {
  /** For the request: the sum over the members of the Party. */
  readonly total: number;
  /** For each member, in the order of the members of the Party. */
  readonly byMember: readonly number[];
  /**
   * The part popularity gave to each member's score, or took from it. Positive
   * when the request leans to familiar, negative when it leans to unusual.
   */
  readonly popularity: number;
  /** The popularity level of the Place; see {@link popularityLevels}. */
  readonly popularityLevel: number;
}

/**
 * Scores the Places of a problem (ADR-0015, points 1, 3 and 7).
 *
 * For a member, a Place scores the sum over the themes of the member's weight
 * times the Place's score: a liked theme adds, a neutral one adds nothing, a
 * disliked one takes away — softly, unlike a Dealbreaker. A Wish is part of
 * the weights of its request already, so it is applied here as they are.
 *
 * To that the familiar ↔ unusual setting adds the popularity level of the
 * Place times a signed weight: the whole weight of the configuration at fully
 * familiar, nothing in the middle, the whole weight taken away at fully
 * unusual (`RTE-14`).
 */
export function placeScorer(
  problem: PlanningProblem,
  config: PlannerConfig,
): (place: PlaceCandidate) => PlaceScore {
  const levels = popularityLevels(problem.candidates);
  const weightsByMember = problem.party.members.map(
    (member) => new Map(member.themeWeights.map((theme) => [theme.themeId, theme.value])),
  );
  const lean = leanOf(problem);

  return (place) => {
    const popularityLevel = levels.get(place.placeId) ?? 0;
    const popularity = popularityPart(config, popularityLevel, lean);

    let total = 0;
    const byMember = weightsByMember.map((weights) => {
      let score = popularity;
      for (const theme of place.themeScores) {
        score += weighted(weights.get(theme.themeId) ?? 0, theme.value, config);
      }
      total += score;
      return score;
    });

    return { total, byMember, popularity, popularityLevel };
  };
}

/**
 * What each theme added to the score of a Place for the whole Party, or took
 * from it — the numbers behind "why it is here" (`RTE-9`; ADR-0015, point 4).
 * Themes that changed nothing are left out; the leading theme comes first.
 *
 * Together with the part of popularity, once per member, they add up to the
 * total of {@link PlaceScore}.
 */
export function themeContributions(
  party: Party,
  place: PlaceCandidate,
  config: PlannerConfig,
): ThemeReason[] {
  const reasons: ThemeReason[] = [];

  for (const theme of place.themeScores) {
    let contribution = 0;
    for (const member of party.members) {
      for (const weight of member.themeWeights) {
        if (weight.themeId === theme.themeId) {
          contribution += weighted(weight.value, theme.value, config);
        }
      }
    }
    if (contribution !== 0) {
      reasons.push({ feature: 'theme', themeId: theme.themeId, contribution });
    }
  }

  return reasons.sort(
    (a, b) => b.contribution - a.contribution || compareIds(a.themeId, b.themeId),
  );
}
