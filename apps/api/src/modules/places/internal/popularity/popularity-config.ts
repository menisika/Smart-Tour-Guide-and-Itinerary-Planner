/**
 * The configuration of popularity as data (ADR-0015, point 7; `NFR-39`): which
 * Sources are on, their weights and what each covers, the values of the
 * markers, the kind groups, the prior `p0`, `k` and `s`. It is kept as
 * versioned rows of `places.popularity_config` — a change is a new row — and
 * this file holds its shape and the starting values the first row is written
 * with.
 *
 * Each connector checks its own `options` with a schema of its own, so that a
 * new Source adds options without a change here.
 */
import { z } from 'zod';

const identifierSchema = z.string().min(1).max(128);

/**
 * Where a Source that looked for a Place and did not find it counts it as the
 * least popular (ADR-0015, point 7). `null` for either list means every kind
 * or every area. A Source without coverage counts every Place it does not
 * have as unknown.
 */
export const sourceCoverageSchema = z
  .strictObject({
    kinds: z.array(identifierSchema).nullable(),
    areas: z.array(identifierSchema).nullable(),
  })
  .readonly();
export type SourceCoverage = z.infer<typeof sourceCoverageSchema>;

/**
 * The value of a marker: an observation whose level is at least `atLeast`
 * gets `value`, the highest such entry winning. A level below every entry
 * gets nothing.
 */
export const markerValueSchema = z
  .strictObject({ atLeast: z.number(), value: z.number().min(0).max(1) })
  .readonly();
export type MarkerValue = z.infer<typeof markerValueSchema>;

/** One Source in the configuration. */
export const sourceSettingsSchema = z
  .strictObject({
    on: z.boolean(),
    /** The weight of an attention Source in the mean; not read for significance. */
    weight: z.number().min(0),
    covers: sourceCoverageSchema.nullable(),
    /** The values of the levels of a significance Source; not read for attention. */
    markers: z.array(markerValueSchema).readonly(),
    /**
     * For a significance Source whose level is a count: its marker is the
     * percentile of the count among the Places of the same kind group whose
     * count is above 0, times this, and a count of 0 is worth nothing. Left
     * out, the levels are read through `markers`.
     */
    percentileScale: z.number().min(0).max(1).optional(),
    /** What the connector itself reads: its addresses, its matching thresholds, its rules. */
    options: z.record(z.string(), z.unknown()).readonly(),
  })
  .readonly();
export type SourceSettings = z.infer<typeof sourceSettingsSchema>;

/** The content of `places.popularity_config.settings`. */
export const popularitySettingsSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    /** By Source identifier. A Source the configuration does not name is off. */
    sources: z.record(identifierSchema, sourceSettingsSchema).readonly(),
    /**
     * The group of each kind, among whose Places a count becomes a percentile.
     * A kind not named here is a group of its own.
     */
    kindGroups: z.record(identifierSchema, identifierSchema).readonly(),
    /** The low value attention is drawn towards, and the attention of a Place no Source knows. */
    prior: z.number().min(0).max(1),
    /** How strongly attention is drawn towards the prior: the weight of the prior in the mean. */
    k: z.number().min(0),
    /** How far significance alone can raise a Place: below 1 keeps it under the top of attention. */
    s: z.number().min(0).max(1),
  })
  .readonly();
export type PopularitySettings = z.infer<typeof popularitySettingsSchema>;

/** A row of the configuration. */
export interface PopularityConfig {
  readonly configId: string;
  readonly settings: PopularitySettings;
  /** Why the row was written: the calibration it came from, or "starting values". */
  readonly note: string;
}

/** The kind group of a kind under a configuration. */
export function kindGroupOf(settings: PopularitySettings, kindId: string): string {
  return settings.kindGroups[kindId] ?? kindId;
}

/** The value a marker of this level is worth, or 0 below every entry. */
export function markerValueOf(markers: readonly MarkerValue[], level: number): number {
  let best = 0;
  for (const marker of markers) {
    if (level >= marker.atLeast && marker.value > best) best = marker.value;
  }
  return best;
}

/** Whether a Source covers a Place of this kind in these areas. */
export function covers(
  coverage: SourceCoverage | null,
  kindId: string,
  areaIds: readonly string[],
): boolean {
  if (coverage === null) return false;
  const kindCovered = coverage.kinds === null || coverage.kinds.includes(kindId);
  const areaCovered =
    coverage.areas === null || areaIds.some((areaId) => coverage.areas?.includes(areaId));
  return kindCovered && areaCovered;
}

/**
 * The starting values, written as the first row when the table has none in
 * force. ADR-0015 fixes the shape and leaves the numbers to a calibration on
 * Places the owner has judged ("Not verified"); until that calibration these
 * are the values the owner approved on 3 December 2026:
 *
 * - the prior `p0` = 0.25, `k` = 0.25 and `s` = 0.6: a Place no Source knows
 *   has 2 500 of 10 000; the top of one attention Source alone reaches 0.85,
 *   while the strongest marker alone reaches 0.7 — under the top of attention,
 *   as the decision asks;
 * - QRank covers every kind and area: a Place whose Wikidata item has no row
 *   in the file was looked for and not found, and counts as the least
 *   popular; a Place without an item is unknown to it;
 * - the heritage category 0 or 1 is worth 1.0, 2 is worth 0.8 and 3 is worth
 *   0.5; a listing in Wikivoyage 0.7; `tourism=attraction` 0.5; the number of
 *   languages of a Place's article its percentile times 0.8.
 *
 * The heritage category is read from the state register code that Wikidata
 * holds (`P632`): its third character is the category — `0` the world list,
 * `1` international, `2` national, `3` regional — and a code with a part
 * number after `_` is a part of an object, listed without a category of its
 * own, which no marker values until the calibration says otherwise. Measured
 * on 3 December 2026 against the register's own pages cached by the city-data
 * spike: 445 of 453 whole codes agree with the category the register states.
 * These are the Source's identifiers, not a city's.
 */
export const STARTING_POPULARITY_CONFIG: PopularityConfig = {
  configId: 'open-base-1',
  note: 'starting values of S1.1-10 approved by the owner, before the calibration on Places the owner has judged',
  settings: {
    formatVersion: 1,
    prior: 0.25,
    k: 0.25,
    s: 0.6,
    kindGroups: {
      sight: 'sights',
      nature: 'sights',
      'memorial-plaque': 'sights',
      venue: 'venues',
      market: 'venues',
      entertainment: 'venues',
      'entertainment-by-session': 'venues',
      lodging: 'lodging',
    },
    sources: {
      qrank: {
        on: true,
        weight: 1,
        covers: { kinds: null, areas: null },
        markers: [],
        options: {
          address: 'https://qrank.toolforge.org/download/qrank.csv.gz',
        },
      },
      'wikidata-heritage': {
        on: true,
        weight: 0,
        covers: null,
        // Levels: 5 the world list, 4 international, 3 national, 2 regional, 1 listed without a category.
        markers: [
          { atLeast: 4, value: 1 },
          { atLeast: 3, value: 0.8 },
          { atLeast: 2, value: 0.5 },
        ],
        options: {
          designationProperty: 'P1435',
          // World Heritage Site.
          designationLevels: { Q9259: 5 },
          listedLevel: 1,
          registerCodes: [
            {
              property: 'P632',
              categoryAt: 2,
              levels: { '0': 5, '1': 4, '2': 3, '3': 2 },
              partSeparator: '_',
            },
          ],
        },
      },
      'wikidata-languages': {
        on: true,
        weight: 0,
        covers: null,
        // The level is the number of languages of Wikipedia the Place has an article in.
        markers: [],
        percentileScale: 0.8,
        options: {},
      },
      'wikivoyage-listings': {
        on: true,
        weight: 0,
        covers: null,
        // Levels: 2 a listing of something to see or do, 1 any other listing; each is worth the same.
        markers: [{ atLeast: 1, value: 0.7 }],
        options: {
          editions: [
            'de',
            'en',
            'es',
            'fi',
            'fr',
            'he',
            'it',
            'nl',
            'pl',
            'pt',
            'ru',
            'sv',
            'uk',
            'zh',
          ],
          templates: ['listing', 'see', 'do', 'buy', 'eat', 'drink', 'sleep', 'go', 'marker'],
          typeLevels: { see: 2, do: 2 },
          otherTypeLevel: 1,
          // A listing without a Wikidata item matches the one Place within 50 m whose name equals one of its own.
          strictRadiusMeters: 50,
          // Letters that spellings of one name in neighbouring languages exchange.
          letterFolds: { ё: 'е', і: 'и', ў: 'у' },
        },
      },
      'osm-tags': {
        on: true,
        weight: 0,
        covers: null,
        markers: [{ atLeast: 1, value: 0.5 }],
        options: {
          tags: [{ key: 'tourism', value: 'attraction', level: 1 }],
        },
      },
    },
  },
};
