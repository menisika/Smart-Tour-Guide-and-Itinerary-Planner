import {
  type Party,
  type PlaceCandidate,
  type PlanningCandidate,
  type PlanningProblem,
  SCORE_SCALE,
  type ThemeReason,
} from '@promenade/contracts';

import { FULL_LEAN_PERCENT, type PlannerConfig } from './config.ts';
import { compareIds, wholeQuotient, wholeSquareRoot } from './order.ts';

/** A weight times a score, both at `SCORE_SCALE`. */
const PRODUCT_SCALE = SCORE_SCALE * SCORE_SCALE;

/**
 * Popularity tells apart the most viewed quarter of Places and nothing below
 * it (ADR-0015, point 7): a Place is popular when it is viewed more than at
 * least three in four.
 */
const QUARTERS = 4;
const QUARTERS_BELOW = 3;

/** A whole of something stated in per cent. */
const PERCENT = 100;
/** The fixed point of the weight of a visit: 1 is this many. */
const VISIT_SCALE = 10_000;
/**
 * The longest visit the weight of a visit tells apart from a shorter one, in
 * seconds: a day. No Outing holds a longer one, and the bound keeps every
 * product of the weight a safe integer.
 */
const LONGEST_WEIGHED_VISIT = 86_400;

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
 * identifier, in the fixed point of `SCORE_SCALE`, by the ranking of the
 * configuration (ADR-0015, point 7).
 *
 * The level is the rank of a Place and not its number of views: views are
 * spread so unevenly that one famous Place would make every other look
 * unknown. Places viewed equally have the same level.
 *
 * - `top-quarter` — 0 for every Place outside the most viewed quarter,
 *   rising through that quarter to `SCORE_SCALE` for the most viewed Place.
 *   A group of equal Places that lies across the border of the quarter stays
 *   out, so a Place nobody viewed is never popular.
 * - `known-rank` — among the Places some Source knows, from `-SCORE_SCALE`
 *   for the least known through 0 in the middle to `SCORE_SCALE` for the
 *   best known; a group of equal Places takes the middle of the ranks it
 *   holds. A Place no Source knows stands at 0, the middle, whatever its
 *   value: the value is the prior and says nothing of it.
 */
export function popularityLevels(
  candidates: readonly PlanningCandidate[],
  ranking: PlannerConfig['popularityRanking'] = 'top-quarter',
): ReadonlyMap<string, number> {
  const places = candidates.filter((candidate) => candidate.type === 'place');
  return ranking === 'top-quarter' ? topQuarterLevels(places) : knownRankLevels(places);
}

function topQuarterLevels(places: readonly PlaceCandidate[]): Map<string, number> {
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

function knownRankLevels(places: readonly PlaceCandidate[]): Map<string, number> {
  const known = places.filter((place) => place.unknownPopularity !== true);
  const count = known.length;
  const sorted = known.map((place) => place.popularity).sort((a, b) => a - b);

  const levels = new Map<string, number>();
  for (const place of places) {
    if (place.unknownPopularity === true || count < 2) {
      levels.set(place.placeId, 0);
      continue;
    }
    const below = countBelow(sorted, place.popularity);
    const equal = countBelow(sorted, place.popularity + 1) - below;
    // Twice the middle rank of the group, from 0 to twice the last rank, made
    // to run from minus the last rank to plus it.
    const centred = 2 * below + equal - count;
    levels.set(place.placeId, wholeQuotient(SCORE_SCALE * centred, count - 1));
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
   * The part popularity gave to each member's score, or took from it: the
   * weight times the level times the lean, so positive where the level and
   * the lean have one sign — a best known Place in a request that leans to the
   * familiar, a least known one where it leans to the unusual.
   */
  readonly popularity: number;
  /** The popularity level of the Place; see {@link popularityLevels}. */
  readonly popularityLevel: number;
  /**
   * What the Place adds to a Route that holds it: the total, weighed by the
   * Place's visit and by a visit inside; see {@link worthOf}. The search
   * weighs Routes by it, and the preselection ranks Places by it.
   */
  readonly worth: number;
}

/**
 * The weight of a visit of this length, in the fixed point of
 * {@link VISIT_SCALE}: the square root of the visit measured against the one
 * of the configuration that weighs one. 1 where the configuration names none.
 */
export function visitWeight(config: PlannerConfig, visitSeconds: number): number {
  const reference = config.worth.referenceVisitSeconds;
  if (reference === null) return VISIT_SCALE;
  const visit = Math.min(Math.max(0, visitSeconds), LONGEST_WEIGHED_VISIT);
  return wholeSquareRoot(Math.trunc((visit * VISIT_SCALE * VISIT_SCALE) / reference));
}

/**
 * What a Place adds to a Route, at the scale of the configuration (ADR-0006,
 * point 3; S1.1-11): its total for the request weighed by its visit.
 *
 * - A Place the Party does not dislike on balance is worth the configured
 *   share of one liked theme for each member — a Place is worth seeing by
 *   itself, if less than what the Party likes — and its total on top, times
 *   the weight of its visit, which grows with the square root of the
 *   visit: an hour holds more than ten minutes, and less than six times as
 *   much. A Place visited inside gains the bonus of the configuration on top
 *   of that, where the request allows going inside.
 * - A Place the Party dislikes on balance keeps its total, weighed by its
 *   visit and by nothing else: a longer visit to it is worse, and it is no
 *   better for being inside.
 *
 * Where the configuration names no visit that weighs one (`planner-1`), the
 * worth is the total, and the bonus of a visit inside its only change.
 */
export function worthOf(
  problem: Pick<PlanningProblem, 'allowInside' | 'party'>,
  place: Pick<PlaceCandidate, 'experience' | 'visitSeconds'>,
  total: number,
  config: PlannerConfig,
): number {
  const weight = visitWeight(config, place.visitSeconds);
  if (total < 0) return wholeQuotient(total * weight, VISIT_SCALE);

  const own =
    config.worth.referenceVisitSeconds === null
      ? 0
      : wholeQuotient(config.scoreScale * config.worth.ownPercent, PERCENT);
  const weighed = wholeQuotient((own * problem.party.members.length + total) * weight, VISIT_SCALE);
  return problem.allowInside && place.experience === 'inside'
    ? wholeQuotient(weighed * (PERCENT + config.worth.insideBonusPercent), PERCENT)
    : weighed;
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
 * unusual (`RTE-14`). With the levels of `known-rank`, which run below 0 too,
 * the least known Places gain at unusual what the best known lose.
 *
 * The worth of the Place on a Route follows from its total ({@link worthOf}).
 */
export function placeScorer(
  problem: PlanningProblem,
  config: PlannerConfig,
): (place: PlaceCandidate) => PlaceScore {
  const levels = popularityLevels(problem.candidates, config.popularityRanking);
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

    return {
      total,
      byMember,
      popularity,
      popularityLevel,
      worth: worthOf(problem, place, total, config),
    };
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
