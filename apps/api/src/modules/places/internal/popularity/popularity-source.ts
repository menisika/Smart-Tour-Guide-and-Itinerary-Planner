/**
 * The port of a Source of popularity (ADR-0015, point 7, as amended on
 * 3 December 2026; ADR-0030, point 5).
 *
 * Every Source of popularity — the open base and any restricted Source the
 * configuration switches on above it — is a connector behind this one port.
 * A connector says what it is (its family, what it looks for, how it counts
 * a Place it does not have, its licence class) and observes the Places of a
 * city; the composite of `composite.ts` turns what it observed into one value
 * per Place, and the store keeps every observation with its provenance.
 */
import type { GeoPoint, LicenceClass } from '@promenade/contracts';

import type { SourceSnapshot } from '../sources/source-snapshots.ts';

/**
 * *Attention* is how many people look at a Place — a count, made a
 * percentile among the Places of the same city and kind group. *Significance*
 * is what is recorded about it — a marker, given a value by the
 * configuration.
 */
export type PopularityFamily = 'attention' | 'significance';

/**
 * How a Source counts a Place it does not have.
 *
 * - `unknown` — the Place takes no part: a missing marker adds nothing, and
 *   no row is written for it.
 * - `least-popular-where-covered` — the connector records every Place it
 *   looked for and did not find; the composite counts such a Place as the
 *   least popular where the configuration says the Source covers its kind and
 *   area, and as unknown elsewhere. A match below the strict threshold is
 *   never "not found": it is not recorded at all.
 */
export type MissingPlaces = 'unknown' | 'least-popular-where-covered';

/**
 * Which Places a Source can look for at all: those whose Wikidata item the
 * base holds, or every Place of the city. A Place it cannot look for is
 * always unknown to it.
 */
export type SourceReach = 'places-with-a-wikidata-item' | 'every-place-of-the-city';

/** How an observation was tied to its Place (`places.popularity_observation.match`). */
export type ObservationMatch = 'link' | 'tag' | 'name';

/** A Place of a city as a Source of popularity sees it. */
export interface PopularityPlace {
  readonly placeId: string;
  readonly kindId: string;
  /** The areas whose boundary covers the Place, in ascending order. */
  readonly areaIds: readonly string[];
  /** The Wikidata item the Place's tags link it to, `Q…`, or `null`. */
  readonly wikidataItem: string | null;
  /** The tags of its source, as the base keeps them. */
  readonly tags: Readonly<Record<string, string>>;
  readonly location: GeoPoint;
  /** Its names, in every language the base holds. */
  readonly names: readonly string[];
}

/** A name of the city in a language, as the base keeps it. */
export interface PopularityCityName {
  readonly locale: string;
  readonly name: string;
}

/** What a Source says of one Place. */
export interface PopularityObservation {
  readonly placeId: string;
  /**
   * `true` with a value; `false` for a Place the Source looked for and does
   * not have — written only by a Source whose missing Places are
   * `least-popular-where-covered`.
   */
  readonly found: boolean;
  /** A count for attention, a level of a marker for significance; `null` when not found. */
  readonly value: number | null;
  /** The Source's own identifier of what was matched: a Wikidata item, a listing, a tag. */
  readonly record: string | null;
  readonly match: ObservationMatch;
  /** How sure a match by name and distance is, from 0 to 1; `null` for a link or a tag. */
  readonly matchScore: number | null;
}

/** What one Source observed in one run. */
export interface SourceReading {
  /**
   * The period the observations measure: for a file of page views the day
   * its window ends, for an answer read now the day it was read. At most 32
   * characters; a reading of the same period replaces the one before.
   */
  readonly period: string;
  /**
   * The snapshot that holds what was read — a file of the Source, or the
   * answers of this run gathered in one document — or `null` for a Source
   * read from the base itself.
   */
  readonly snapshot: SourceSnapshot | null;
  readonly observations: readonly PopularityObservation[];
}

/** What a run hands a Source to observe. */
export interface ObserveRequest {
  readonly cityId: string;
  readonly cityNames: readonly PopularityCityName[];
  /** Every Place of the city, in ascending order of identifier. */
  readonly places: readonly PopularityPlace[];
  /**
   * The Source's own part of the configuration in force (`options` of its
   * settings), unparsed: each connector checks it with its own schema.
   */
  readonly options: unknown;
  /** The day of the run, `YYYY-MM-DD` (UTC). */
  readonly day: string;
  /**
   * What the Sources of one run share, so that two of them reading the same
   * answers ask for them once: a value is made the first time its key is
   * asked for in the run.
   */
  readonly shared: <Value>(key: string, make: () => Promise<Value>) => Promise<Value>;
}

/** A Source of popularity: one connector behind the port. */
export interface PopularitySource {
  /** As the configuration and the observations name it. At most 64 characters. */
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly reach: SourceReach;
  readonly missing: MissingPlaces;
  /** `restricted` for a service whose terms forbid storing what it returns. */
  readonly licence: LicenceClass;
  /**
   * The name of its licence, written on every record it gives (`NFR-19`):
   * `CC0-1.0` for Wikidata and QRank, `CC-BY-SA-4.0` for Wikivoyage,
   * `ODbL-1.0` for the tags of the map.
   */
  readonly licenceName: string;
  /** Observes the Places of a city. Throws when the Source cannot be read. */
  observe(request: ObserveRequest): Promise<SourceReading>;
}

/** The token under which the connectors of the module are bound, as an array. */
export const POPULARITY_SOURCES = Symbol('PopularitySources');

/** A Source could not be read: the error of the client of every Source. */
export { SourceUnavailableError } from '../sources/source-client.ts';

/** The Wikidata item of a Place's tags: the first `Q…` of the `wikidata` tag, or `null`. */
export function wikidataItemOf(tags: Readonly<Record<string, string>>): string | null {
  const value = tags['wikidata'];
  if (value === undefined) return null;
  for (const part of value.split(';')) {
    const item = part.trim();
    if (/^Q[1-9][0-9]{0,11}$/.test(item)) return item;
  }
  return null;
}

/** What the Sources of one run share: each value is made once, the first time it is asked for. */
export function sharedOfOneRun(): <Value>(
  key: string,
  make: () => Promise<Value>,
) => Promise<Value> {
  const made = new Map<string, Promise<unknown>>();
  return <Value>(key: string, make: () => Promise<Value>): Promise<Value> => {
    const known = made.get(key);
    if (known !== undefined) return known as Promise<Value>;
    const value = make();
    made.set(key, value);
    return value;
  };
}
