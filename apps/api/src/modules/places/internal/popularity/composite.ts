/**
 * The composite of popularity (ADR-0015, point 7): one number per Place from
 * what the Sources observed, in three steps.
 *
 * 1. A count becomes its percentile among the Places of the same city and kind
 *    group that the Source found; a marker becomes the value the configuration
 *    gives its level.
 * 2. Attention is the weighted mean of the attention Sources that know the
 *    Place, drawn towards the prior: `(Σ wᵢ·pᵢ + k·p₀) / (Σ wᵢ + k)`. A Place
 *    a Source looked for and did not find counts with the percentile 0 where
 *    the configuration says the Source covers its kind and area, and takes no
 *    part elsewhere. A Place no Source knows has the prior. Significance is
 *    the strongest marker the Place has, 0 without one; a significance Source
 *    whose level is a count can be read as its percentile times a scale.
 * 3. The two are joined so that either can raise a Place and neither lowers
 *    it: `1 − (1 − attention) × (1 − s × significance)`, an integer from 0 to
 *    10 000.
 *
 * A pure function: the same observations under the same configuration give
 * the same values, whatever order they come in (`NFR-2`).
 */
import {
  covers,
  kindGroupOf,
  markerValueOf,
  type PopularitySettings,
} from './popularity-config.ts';
import type { PopularityFamily, PopularityObservation } from './popularity-source.ts';

/** The top of the scale of a value. */
export const POPULARITY_SCALE = 10_000;

/** A Place as the composite needs it. */
export interface CompositePlace {
  readonly placeId: string;
  readonly kindId: string;
  readonly areaIds: readonly string[];
}

/** What one Source observed, as the composite takes it. */
export interface CompositeSource {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly observations: readonly PopularityObservation[];
}

/** What one Source contributed to the value of one Place. */
export interface PopularityPart {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  /** Whether the Source has the Place, or looked for it and does not. */
  readonly found: boolean;
  /**
   * Whether it took part in the value: a found observation always does; one
   * not found only where the Source covers the Place.
   */
  readonly counted: boolean;
  /**
   * For attention, and for significance read as a percentile: the percentile
   * it gave, 0 for a Place not found; otherwise `null`.
   */
  readonly percentile: number | null;
  /** For attention: its weight in the mean; otherwise `null`. */
  readonly weight: number | null;
  /** For significance: the level observed; otherwise `null`. */
  readonly level: number | null;
  /** For significance: the value of that level; otherwise `null`. */
  readonly marker: number | null;
}

/** The value of one Place, with what it was composed from. */
export interface ComposedValue {
  readonly placeId: string;
  /** From 0 to 10 000. */
  readonly value: number;
  /** From 0 to 1. */
  readonly attention: number;
  /** From 0 to 1, before `s`. */
  readonly significance: number;
  /** One per Source that observed the Place, in ascending order of Source. */
  readonly parts: readonly PopularityPart[];
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The percentile of each found observation of a Source, among the found
 * observations of the Places of the same kind group: the share of them with a
 * smaller count, plus half the share with an equal one. One Place alone in its
 * group is at the middle. With `aboveZero`, a count of 0 takes no part and
 * gets no percentile.
 */
function percentilesOf(
  observations: ReadonlyMap<string, PopularityObservation>,
  groupOf: ReadonlyMap<string, string>,
  aboveZero = false,
): Map<string, number> {
  const takesPart = (
    observation: PopularityObservation,
  ): observation is PopularityObservation & { value: number } =>
    observation.found && observation.value !== null && (!aboveZero || observation.value > 0);
  const countsByGroup = new Map<string, number[]>();
  for (const [placeId, observation] of observations) {
    const group = groupOf.get(placeId);
    if (group === undefined || !takesPart(observation)) continue;
    const counts = countsByGroup.get(group) ?? [];
    counts.push(observation.value);
    countsByGroup.set(group, counts);
  }
  for (const counts of countsByGroup.values()) counts.sort((a, b) => a - b);

  const percentiles = new Map<string, number>();
  for (const [placeId, observation] of observations) {
    const group = groupOf.get(placeId);
    if (group === undefined || !takesPart(observation)) continue;
    const counts = countsByGroup.get(group) ?? [];
    const below = lowerBound(counts, observation.value);
    const equal = lowerBound(counts, nextAbove(counts, observation.value)) - below;
    percentiles.set(placeId, (below + equal / 2) / counts.length);
  }
  return percentiles;
}

/** The index of the first count not below `value`. */
function lowerBound(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((sorted[middle] ?? 0) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The smallest count above `value`, or infinity. */
function nextAbove(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((sorted[middle] ?? 0) <= value) low = middle + 1;
    else high = middle;
  }
  return sorted[low] ?? Number.POSITIVE_INFINITY;
}

/**
 * The value of every Place, in ascending order of Place identifier as the base
 * issues them (by length, then by text, so that `9` comes before `10`).
 * Sources the configuration does not switch on are left out by the caller;
 * an observation of a Place that is not among `places` is ignored.
 */
export function composePopularity(input: {
  readonly places: readonly CompositePlace[];
  readonly sources: readonly CompositeSource[];
  readonly settings: PopularitySettings;
}): ComposedValue[] {
  const { settings } = input;
  const places = [...input.places].sort(
    (a, b) => a.placeId.length - b.placeId.length || byText(a.placeId, b.placeId),
  );
  const groupOf = new Map(
    places.map((place) => [place.placeId, kindGroupOf(settings, place.kindId)]),
  );
  const sources = [...input.sources].sort((a, b) => byText(a.sourceId, b.sourceId));

  const read = sources.map((source) => {
    const byPlace = new Map<string, PopularityObservation>();
    for (const observation of source.observations) {
      if (!groupOf.has(observation.placeId)) continue;
      const known = byPlace.get(observation.placeId);
      // One observation per Place: should a Source give two, the stronger one stands.
      if (known === undefined || strength(observation) > strength(known)) {
        byPlace.set(observation.placeId, observation);
      }
    }
    const setting = settings.sources[source.sourceId];
    const scaled = source.family === 'significance' && setting?.percentileScale !== undefined;
    return {
      source,
      setting,
      byPlace,
      percentiles:
        source.family === 'attention' || scaled ? percentilesOf(byPlace, groupOf, scaled) : null,
    };
  });

  return places.map((place) => {
    const parts: PopularityPart[] = [];
    let weighted = 0;
    let weights = 0;
    let significance = 0;

    for (const { source, setting, byPlace, percentiles } of read) {
      const observation = byPlace.get(place.placeId);
      if (observation === undefined || setting === undefined) continue;

      if (source.family === 'attention') {
        const weight = setting.weight;
        const counted = observation.found || covers(setting.covers, place.kindId, place.areaIds);
        const percentile = observation.found ? (percentiles?.get(place.placeId) ?? 0) : 0;
        if (counted) {
          weighted += weight * percentile;
          weights += weight;
        }
        parts.push({
          sourceId: source.sourceId,
          family: 'attention',
          found: observation.found,
          counted,
          percentile,
          weight,
          level: null,
          marker: null,
        });
      } else {
        const level = observation.found ? (observation.value ?? 0) : 0;
        const scale = setting.percentileScale ?? null;
        const percentile =
          scale === null || !observation.found ? null : (percentiles?.get(place.placeId) ?? 0);
        const marker = !observation.found
          ? 0
          : scale === null
            ? markerValueOf(setting.markers, level)
            : (percentile ?? 0) * scale;
        if (marker > significance) significance = marker;
        parts.push({
          sourceId: source.sourceId,
          family: 'significance',
          found: observation.found,
          counted: observation.found,
          percentile,
          weight: null,
          level,
          marker,
        });
      }
    }

    const attention =
      weights + settings.k > 0
        ? clampUnit((weighted + settings.k * settings.prior) / (weights + settings.k))
        : settings.prior;
    const joined = 1 - (1 - attention) * (1 - settings.s * significance);

    return {
      placeId: place.placeId,
      value: Math.min(POPULARITY_SCALE, Math.max(0, Math.round(joined * POPULARITY_SCALE))),
      attention,
      significance,
      parts,
    };
  });
}

/**
 * Whether some Source knows the Place: whether any part took part in its
 * value. A Place no Source knows has the prior, which says nothing of it, and
 * the planner neither ranks it among the best known Places nor among the
 * least known (ADR-0015, point 7, as amended on 4 December 2026).
 */
export function isKnown(parts: readonly Pick<PopularityPart, 'counted'>[]): boolean {
  return parts.some((part) => part.counted);
}

/** Found before not found, then the higher value. */
function strength(observation: PopularityObservation): number {
  return observation.found ? 1 + Math.max(0, observation.value ?? 0) : 0;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}
