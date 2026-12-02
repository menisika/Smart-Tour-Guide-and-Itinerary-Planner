import { type PlaceThemeScore, SCORE_SCALE } from '@promenade/contracts';

import type { FallbackRules, TagFlag, TagRule } from './fallback-rules.ts';

/** The tags of a Place as its source wrote them, key and value. */
export type PlaceTags = Readonly<Record<string, string>>;

function holds(rule: TagRule, tags: PlaceTags): boolean {
  // `Object.hasOwn`: a tag is data, and a key such as `constructor` names nothing of ours.
  if (!Object.hasOwn(tags, rule.key)) return false;
  const value = tags[rule.key];
  if (value === undefined) return false;

  return rule.values === undefined ? value !== 'no' : rule.values.includes(value);
}

/** Order of code units: the same on every engine and in every locale. */
function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The deterministic fallback score of a Place on each theme, from its kind
 * and its tags (ADR-0015, point 1): the highest score any rule that holds
 * gives the theme. Whole numbers in fixed point, in ascending order of theme;
 * a theme no rule speaks of is absent, which scores nothing.
 *
 * The result depends on the kind, the tags and the table alone — not on the
 * order the tags were written in, nor on the engine: nothing is divided.
 */
export function fallbackThemeScores(
  rules: FallbackRules,
  kindId: string,
  tags: PlaceTags,
): PlaceThemeScore[] {
  const highest = new Map<string, number>();
  const count = (themes: Readonly<Record<string, number | undefined>> | undefined) => {
    for (const [themeId, score] of Object.entries(themes ?? {})) {
      if (score === undefined) continue;
      if (!Number.isInteger(score) || score < 0 || score > SCORE_SCALE) {
        throw new RangeError(
          `The table "${rules.id}" scores the theme "${themeId}" ${String(score)}: a score is a whole number from 0 to ${SCORE_SCALE}.`,
        );
      }
      highest.set(themeId, Math.max(highest.get(themeId) ?? 0, score));
    }
  };

  if (Object.hasOwn(rules.kinds, kindId)) count(rules.kinds[kindId]?.themes);
  for (const rule of rules.tags) if (holds(rule, tags)) count(rule.themes);

  return [...highest]
    .filter(([, score]) => score > 0)
    .sort(([a], [b]) => byCodeUnits(a, b))
    .map(([themeId, score]) => ({ themeId, score }));
}

/**
 * The scores a version holds for a Place: its own where the base has one —
 * set by Preparation or by a Curator — and the fallback on every other theme.
 * In ascending order of theme.
 */
export function themeScoresOf(
  own: readonly PlaceThemeScore[],
  fallback: readonly PlaceThemeScore[],
): PlaceThemeScore[] {
  const scored = new Map(fallback.map((one) => [one.themeId, one.score]));
  // An own score replaces the fallback, also where it is lower, and also where it is nothing.
  for (const one of own) scored.set(one.themeId, one.score);

  return [...scored]
    .sort(([a], [b]) => byCodeUnits(a, b))
    .map(([themeId, score]) => ({ themeId, score }));
}

/** The flags the kind and the tags of a Place raise, for the Dealbreakers to read. */
export function tagFlags(
  rules: FallbackRules,
  kindId: string,
  tags: PlaceTags,
): Readonly<Record<TagFlag, boolean>> {
  const raised = new Set<TagFlag>(
    Object.hasOwn(rules.kinds, kindId) ? (rules.kinds[kindId]?.flags ?? []) : [],
  );
  for (const rule of rules.tags) {
    if (holds(rule, tags)) for (const flag of rule.flags ?? []) raised.add(flag);
  }

  return {
    alcohol: raised.has('alcohol'),
    stairs: raised.has('stairs'),
    religious: raised.has('religious'),
    cemeteryOrMemorial: raised.has('cemeteryOrMemorial'),
  };
}
