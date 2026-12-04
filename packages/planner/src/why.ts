import { type PlanningProblem, SCORE_SCALE, type StopReason } from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';
import type { PreselectedPlace } from './preselect.ts';
import { leanOf, popularityPart, themeContributions } from './score.ts';

type Scored = Exclude<StopReason, { readonly feature: 'pinned' | 'on-the-way' }>;

/**
 * "Why it is here" for one Place of a Route (`RTE-9`; ADR-0015, point 4): the
 * features of the planner's own numbers that speak for the Place, the leading
 * one first. `planned` is the problem as the option was planned — with the
 * lean of its profile —, and the score of `entry` was counted on it.
 *
 * 1. `pinned` leads where the person put the Place on the Route themselves:
 *    no number brought it there.
 * 2. Then what added to the score, the greatest first: the themes the Party
 *    likes, as many as the configuration says; `popular` where the request
 *    leans to the familiar and the Place is among the most viewed;
 *    `off-the-beaten-path` where it leans to the unusual and the Place is not
 *    among them. The contribution of a theme and of `popular` is their part
 *    of the score, over the whole Party. A Place off the beaten path gains
 *    nothing itself: its contribution is what the same request takes from the
 *    most viewed Place and not from this one.
 * 3. A Place nothing added to is on the Route because time was free for it.
 *    No feature says that, so it carries the one fact the planner has about
 *    it — `popular` when it is among the most viewed, `off-the-beaten-path`
 *    when it is not — with a contribution that is not positive.
 *
 * So every Place has at least one feature, and none is said by a model.
 */
export function reasonsOf(
  planned: PlanningProblem,
  entry: PreselectedPlace,
  config: PlannerConfig,
): StopReason[] {
  const members = planned.party.members.length;
  const lean = leanOf(planned);
  const { popularity, popularityLevel } = entry.score;

  const added: Scored[] = themeContributions(planned.party, entry.place, config)
    .filter((theme) => theme.contribution > 0)
    .slice(0, config.reasons.themes);

  if (popularity > 0) {
    added.push({ feature: 'popular', contribution: popularity * members });
  } else if (lean < 0 && popularityLevel === 0) {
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

  return popularityLevel > 0
    ? [{ feature: 'popular', contribution: popularity * members }]
    : [{ feature: 'off-the-beaten-path', contribution: 0 }];
}
