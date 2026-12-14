import { classify, type Classified, type Tags } from './extract-rules.ts';

/**
 * The lifecycle of an object of the map (ADR-0031, point 16): a place that
 * closed is drawn with the tag of its kind under a prefix — `disused:amenity=
 * cafe` — or deleted. The map's documentation names the prefixes; `disused:`
 * is "not currently in use, but could be reinstated easily", `was:` and the
 * prefixes of what was torn down are history.
 *
 * Source: https://wiki.openstreetmap.org/wiki/Lifecycle_prefix
 */
export const LIFECYCLE_PREFIXES = [
  'abandoned',
  'closed',
  'construction',
  'demolished',
  'destroyed',
  'disused',
  'planned',
  'proposed',
  'razed',
  'removed',
  'ruins',
  'was',
] as const;

/** The keys whose value gives an object its kind, and which a prefix may stand before. */
const KIND_KEYS = ['amenity', 'historic', 'leisure', 'tourism'] as const;

/** A key of a kind written under a lifecycle prefix, as a regular expression: `disused:amenity`. */
export const LIFECYCLE_KEY_PATTERN = `^(${LIFECYCLE_PREFIXES.join('|')}):(${KIND_KEYS.join('|')})$`;

const LIFECYCLE_KEY = new RegExp(LIFECYCLE_KEY_PATTERN);

/** What a lifecycle reading of an object gives: its kind, and the prefix the kind was found under. */
export interface ClassifiedWithLifecycle extends Classified {
  readonly lifecycle: string | null;
}

/**
 * The kind of an object as the rules of `extract-rules.ts` give it, and,
 * when its tags give none, the kind its tags under a lifecycle prefix would
 * give: the café that is `disused:amenity=cafe` is a café that may have
 * closed. The first prefix in the order of {@link LIFECYCLE_PREFIXES} that
 * gives a kind is the one named.
 */
export function classifyWithLifecycle(
  tags: Tags,
  areaSquareMeters: number | null,
  embankmentWords: readonly string[],
): ClassifiedWithLifecycle | null {
  const inUse = classify(tags, areaSquareMeters, embankmentWords);
  if (inUse !== null) return { ...inUse, lifecycle: null };

  for (const prefix of LIFECYCLE_PREFIXES) {
    const underPrefix: Record<string, string> = {};
    for (const [key, value] of Object.entries(tags)) {
      if (!LIFECYCLE_KEY.test(key) || !key.startsWith(`${prefix}:`)) continue;
      underPrefix[key.slice(prefix.length + 1)] = value;
    }
    if (Object.keys(underPrefix).length === 0) continue;
    const was = classify({ ...tags, ...underPrefix }, areaSquareMeters, embankmentWords);
    if (was !== null) return { ...was, lifecycle: prefix };
  }
  return null;
}

/** Whether the opening hours of an object say it is closed: `closed` or `off`. */
export function hoursSayClosed(tags: Tags): boolean {
  const hours = tags['opening_hours']?.trim().toLowerCase();
  return hours === 'closed' || hours === 'off';
}
