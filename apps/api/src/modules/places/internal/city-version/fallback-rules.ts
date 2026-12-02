import type { CandidateFlags, ThemeId } from '@promenade/contracts';

/**
 * What the build of a city version reads off a Place that nothing has scored
 * yet: its kind and the tags its source wrote (ADR-0015, point 1). The rule
 * is data — a table, versioned — so that a Route planned before any
 * Preparation is a function of the table that scored its Places (`NFR-2`).
 *
 * A table that has scored a published version is never edited: a change is a
 * new table with a new identifier, and the identifier is part of what the
 * version is made of (`scoreVersions` of the manifest).
 */

/** The flags a tag can raise. `inside` and `paidEntry` are attributes of the Place, not of a tag. */
export type TagFlag = Exclude<keyof CandidateFlags, 'inside' | 'paidEntry'>;

/** Scores in fixed point: `SCORE_SCALE` stands for 1. A theme that is absent scores nothing. */
export type ThemeScores = Readonly<Partial<Record<ThemeId, number>>>;

export interface KindRule {
  readonly themes?: ThemeScores;
  readonly flags?: readonly TagFlag[];
}

export interface TagRule {
  readonly key: string;
  /**
   * The values the rule holds for. Left out, it holds for the key with any
   * value but `no`: `historic=castle` and `historic=yes` alike.
   */
  readonly values?: readonly string[];
  readonly themes?: ThemeScores;
  readonly flags?: readonly TagFlag[];
}

export interface FallbackRules {
  /** Names the table in the manifest of every version it scored. */
  readonly id: string;
  /** By kind of Place. A kind the table does not know scores nothing by itself. */
  readonly kinds: Readonly<Record<string, KindRule>>;
  /** By tag. Every rule that holds for a Place counts; the highest score of a theme wins. */
  readonly tags: readonly TagRule[];
}

/**
 * The first table. Its numbers are starting values, set by reading the tags
 * of an open map: a kind says little and scores low, a tag that names what
 * the Place is scores high. A model's score from the Dossier replaces each of
 * them once the Place is prepared.
 */
export const fallbackRules1: FallbackRules = {
  id: 'fallback-themes-1',
  kinds: {
    sight: { themes: { history: 400, architecture: 400 } },
    nature: { themes: { nature: 800, views: 300 } },
    venue: { themes: { food: 700 } },
    market: { themes: { markets: 900, food: 400 } },
    'memorial-plaque': { themes: { history: 500 }, flags: ['cemeteryOrMemorial'] },
    lodging: {},
    entertainment: {},
    'entertainment-by-session': { themes: { nightlife: 400 } },
  },
  tags: [
    // What stood here before us.
    { key: 'historic', themes: { history: 700 } },
    {
      key: 'historic',
      values: ['castle', 'fort', 'manor', 'city_gate', 'citywalls', 'ruins', 'archaeological_site'],
      themes: { history: 900, architecture: 700, legends: 500 },
    },
    { key: 'historic', values: ['memorial', 'monument'], themes: { history: 800 } },
    { key: 'historic', values: ['memorial', 'tomb'], flags: ['cemeteryOrMemorial'] },
    { key: 'memorial', flags: ['cemeteryOrMemorial'] },
    {
      key: 'landuse',
      values: ['cemetery'],
      themes: { history: 500 },
      flags: ['cemeteryOrMemorial'],
    },
    {
      key: 'amenity',
      values: ['grave_yard'],
      themes: { history: 500 },
      flags: ['cemeteryOrMemorial'],
    },
    { key: 'cemetery', flags: ['cemeteryOrMemorial'] },

    // What is built.
    { key: 'amenity', values: ['townhall'], themes: { architecture: 700, history: 500 } },
    { key: 'man_made', values: ['tower'], themes: { architecture: 600, views: 500 } },
    { key: 'tower:type', values: ['observation'], themes: { views: 900 } },
    { key: 'man_made', values: ['bridge'], themes: { architecture: 700, views: 500 } },
    { key: 'place', values: ['square'], themes: { architecture: 500, history: 400 } },
    { key: 'amenity', values: ['fountain'], themes: { architecture: 400, art: 300 } },

    // Faith.
    {
      key: 'amenity',
      values: ['place_of_worship', 'monastery'],
      themes: { religion: 1000, architecture: 600 },
      flags: ['religious'],
    },
    {
      key: 'building',
      values: ['church', 'cathedral', 'chapel', 'mosque', 'synagogue', 'temple', 'monastery'],
      themes: { religion: 900, architecture: 700 },
      flags: ['religious'],
    },
    { key: 'religion', flags: ['religious'] },
    {
      key: 'historic',
      values: ['wayside_cross', 'wayside_shrine'],
      themes: { religion: 700 },
      flags: ['religious'],
    },

    // Art and knowledge.
    { key: 'tourism', values: ['artwork'], themes: { art: 800 } },
    { key: 'tourism', values: ['gallery'], themes: { art: 900 } },
    { key: 'tourism', values: ['museum'], themes: { history: 600 } },
    { key: 'museum', values: ['history', 'local', 'archaeological'], themes: { history: 900 } },
    { key: 'museum', values: ['art'], themes: { art: 900 } },
    { key: 'museum', values: ['science', 'technology', 'nature'], themes: { science: 900 } },
    { key: 'amenity', values: ['planetarium'], themes: { science: 1000 } },
    { key: 'amenity', values: ['theatre', 'arts_centre'], themes: { art: 700 } },
    { key: 'amenity', values: ['cinema'], themes: { art: 400 } },

    // Out of doors.
    { key: 'tourism', values: ['viewpoint'], themes: { views: 1000 } },
    { key: 'leisure', values: ['park', 'garden', 'nature_reserve'], themes: { nature: 900 } },
    { key: 'garden:type', values: ['botanical'], themes: { nature: 1000, science: 400 } },
    { key: 'natural', themes: { nature: 900 } },
    { key: 'building', values: ['greenhouse'], themes: { nature: 700, science: 300 } },

    // Food, drink and trade.
    {
      key: 'amenity',
      values: ['cafe', 'restaurant', 'fast_food', 'food_court'],
      themes: { food: 800 },
    },
    { key: 'shop', values: ['bakery', 'pastry', 'confectionery'], themes: { food: 800 } },
    {
      key: 'amenity',
      values: ['bar', 'pub', 'biergarten'],
      themes: { nightlife: 800, food: 500 },
      flags: ['alcohol'],
    },
    { key: 'amenity', values: ['nightclub'], themes: { nightlife: 1000 }, flags: ['alcohol'] },
    { key: 'shop', values: ['alcohol', 'wine'], flags: ['alcohol'] },
    {
      key: 'craft',
      values: ['brewery', 'winery', 'distillery'],
      themes: { food: 500 },
      flags: ['alcohol'],
    },
    { key: 'amenity', values: ['marketplace'], themes: { markets: 1000, food: 500 } },

    // A Place that is itself a flight of steps.
    { key: 'highway', values: ['steps'], flags: ['stairs'] },
    { key: 'step_count', flags: ['stairs'] },
  ],
};

/** The table a version is built with today. */
export const currentFallbackRules: FallbackRules = fallbackRules1;
