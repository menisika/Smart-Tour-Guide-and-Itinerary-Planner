import type { MatchSettings } from './matcher.ts';

/**
 * The thresholds and distances of matching (ADR-0030, point 7; ADR-0031,
 * point 11: the rules are code, their numbers settings), set on the labelled
 * set of `fixtures/matching/labelled-pairs.json`, with which matching agrees
 * at these values (`labelled-set.test.ts`):
 *
 * - **850** strict: the same name — or every word of a name of two words or
 *   more — within 50 m, or the same name up to about 100 m;
 * - **550** doubtful: a name told apart by its grammar or its script
 *   (a dedication in the dative, a Latin letter in a Cyrillic word), or one
 *   word in common of two; below, a pair is left alone;
 * - position counts in full within **50 m** and down to a half at **250 m**,
 *   beyond which two things are no pair — the distance within which the map's
 *   repeats share one Wikidata item;
 * - an explicit link to an item none of whose classes is known is plausible
 *   within **250 m**.
 *
 * Which classes of Wikidata fit which kinds is data of the country, in its
 * gathering file.
 */
export const defaultMatchThresholds: Omit<MatchSettings, 'classKinds' | 'notPlaceClasses'> = {
  strictScore: 850,
  doubtfulScore: 550,
  nearMeters: 50,
  farMeters: 250,
  explicitLinkMeters: 250,
};
