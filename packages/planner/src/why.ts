import {
  type Party,
  type PlaceCandidate,
  type PlanningProblem,
  SCORE_SCALE,
  type StopReason,
  type ThemeReason,
} from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';
import type { PreselectedPlace } from './preselect.ts';
import { leanOf, popularityPart, themeContributions } from './score.ts';

type Scored = Exclude<StopReason, { readonly feature: 'pinned' | 'on-the-way' }>;

/**
 * How far up the levels of `known-rank` a Place has to stand to be among the
 * best known: the most viewed quarter of the Places some Source knows. A
 * Place just above the middle is not "one of the best-known Places around".
 */
const BEST_KNOWN_LEVEL = Math.trunc(SCORE_SCALE / 2);

/**
 * The themes the Party likes that added to the score of a Place, the
 * greatest first, as many as the configuration names (`RTE-9`): what "why it
 * is here" says first of a Place, wherever the Place stands on a Route.
 */
export function likedThemesOf(
  party: Party,
  place: PlaceCandidate,
  config: PlannerConfig,
): ThemeReason[] {
  return themeContributions(party, place, config)
    .filter((theme) => theme.contribution > 0)
    .slice(0, config.reasons.themes);
}

/**
 * "Why it is here" for one Place of a Route (`RTE-9`; ADR-0015, point 4): the
 * features of the planner's own numbers that speak for the Place, the leading
 * one first. `planned` is the problem as the option was planned — with the
 * lean of its profile —, and the score of `entry` was counted on it.
 *
 * 1. `pinned` leads where the person put the Place on the Route themselves:
 *    no number brought it there.
 * 2. Then what added to the score, the greatest first: the themes the Party
 *    likes, as many as the configuration says; `popular` where popularity
 *    added to the score of a Place among the most viewed, in a request that
 *    leans to the familiar; `off-the-beaten-path` where it leans to the
 *    unusual and the Place is known by a Source and not among the most
 *    viewed. The contribution of a theme and of a feature of popularity is
 *    their part of the score, over the whole Party. Where the ranking of the
 *    configuration gives the Places below the most viewed nothing
 *    (`top-quarter`), a Place off the beaten path gains nothing itself: its
 *    contribution is what the same request takes from the most viewed Place
 *    and not from this one.
 * 3. A Place nothing added to is on the Route because it lies on the way and
 *    the time asked for leaves room for it: `on-the-way`.
 *
 * A Place no Source knows is never said to be popular or off the beaten
 * path, whatever its value: the value is the prior and says nothing of it.
 * So every Place has at least one feature, none claims what is not known,
 * and none is said by a model.
 */
export function reasonsOf(
  planned: PlanningProblem,
  entry: PreselectedPlace,
  config: PlannerConfig,
): StopReason[] {
  const members = planned.party.members.length;
  const lean = leanOf(planned);
  const { popularity, popularityLevel } = entry.score;
  const known = entry.place.unknownPopularity !== true;
  const ranked = config.popularityRanking === 'known-rank';

  const added: Scored[] = likedThemesOf(planned.party, entry.place, config);

  if (known && popularity > 0 && popularityLevel > 0) {
    if (!ranked || popularityLevel >= BEST_KNOWN_LEVEL) {
      added.push({ feature: 'popular', contribution: popularity * members });
    }
  } else if (known && popularity > 0 && popularityLevel < 0) {
    added.push({ feature: 'off-the-beaten-path', contribution: popularity * members });
  } else if (known && !ranked && lean < 0 && popularityLevel === 0) {
    const spared = -popularityPart(config, SCORE_SCALE, lean) * members;
    if (spared > 0) added.push({ feature: 'off-the-beaten-path', contribution: spared });
  }

  // The themes stand in their order already; the feature of popularity goes
  // before the first of them that added less than it did.
  const last = added[added.length - 1];
  if (last !== undefined && last.feature !== 'theme') {
    added.pop();
    const before = added.findIndex((reason) => reason.contribution < last.contribution);
    added.splice(before === -1 ? added.length : before, 0, last);
  }

  if (entry.pinned) return [{ feature: 'pinned' }, ...added];
  if (added.length > 0) return added;
  return [{ feature: 'on-the-way' }];
}
