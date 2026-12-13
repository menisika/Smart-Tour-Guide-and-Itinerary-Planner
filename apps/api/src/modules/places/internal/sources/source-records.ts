/**
 * The typed records the Sources give (S1.3-03; ADR-0030, points 4, 5):
 * what the map says of an object, what Wikidata says of an item, what a
 * Source of popularity says of a Place. Each carries what every record
 * carries — its Source, its licence and how to fetch it again — and what its
 * Source knows, as the Source says it: matching them to Places of our own is
 * the work of S1.3-04.
 *
 * Records are kept, filtered, as one document per run in the private bucket
 * (`source-runs.ts`), and compared from one run to the next by what they say,
 * not by when they were read.
 */
import type { Boundary, GeoPoint, LicenceClass, PlaceName } from '@promenade/contracts';

/** The licence of a Source, written on every record it gives (`NFR-19`). */
export interface SourceLicence {
  /** As licences are named, SPDX where it has a name: `ODbL-1.0`, `CC0-1.0`. */
  readonly name: string;
  /** `restricted` for a service whose terms forbid storing what it returns (ADR-0015, point 7). */
  readonly class: LicenceClass;
}

/** The map: the Open Database License (ADR-0011, point 1). */
export const OPEN_DATABASE_LICENCE: SourceLicence = { name: 'ODbL-1.0', class: 'open' };
/** Wikidata and the open file of QRank: dedicated to the public domain (ADR-0011, points 2, 10). */
export const PUBLIC_DOMAIN_DEDICATION: SourceLicence = { name: 'CC0-1.0', class: 'open' };
/** The text of the Wikimedia wikis, Wikivoyage among them: attribution, share-alike. */
export const ATTRIBUTION_SHARE_ALIKE: SourceLicence = { name: 'CC-BY-SA-4.0', class: 'open' };

/**
 * How a record can be fetched again (ADR-0030, point 5): from the dated file
 * it was read from, whose full copy is kept, or by its revision at the Source.
 */
export interface RetrievalReference {
  /** Where it was read: the address of the file or of the interface. */
  readonly address: string;
  /** The snapshot of the full copy it was read from — the extract of the map — or `null`. */
  readonly snapshotId: string | null;
  /** The day the Source says that file is of, `YYYY-MM-DD`, when it says. */
  readonly upstreamDate: string | null;
  /** The revision of the record at the Source, by which it is fetched again as it was. */
  readonly revision: string | null;
  /** The day it was read, `YYYY-MM-DD` (UTC). */
  readonly retrievedOn: string;
}

/** What every record of a Source carries, whatever the Source (`PLC-1`, `NFR-19`). */
export interface SourceRecordBase {
  readonly sourceId: string;
  /** The Source's own identifier of the record: `node/5021`, `Q900000001`, `place/17`. */
  readonly recordId: string;
  readonly licence: SourceLicence;
  readonly retrieval: RetrievalReference;
}

/**
 * What tells that an object of the map may no longer be what it was
 * (ADR-0031, point 16): the lifecycle prefix its kind is written under, and
 * opening hours that say it is closed. The status rules of S1.3-07 read them.
 */
export interface MapSignals {
  /**
   * The prefix of the tag that gives the object its kind — `disused`, `was`,
   * `abandoned`, `demolished` and the others of the map's lifecycle — when
   * the kind is written only under one; `null` for an object in use.
   */
  readonly lifecycle: string | null;
  /** `opening_hours` is `closed` or `off`. */
  readonly hoursClosed: boolean;
}

/** An object of the map of a kind the base keeps (ADR-0030, point 1; `PLC-5`). */
export interface MapRecord extends SourceRecordBase {
  readonly type: 'map-object';
  /** The kind it would be as a Place: memorial plaques are a kind of their own. */
  readonly kindId: string;
  /** The rule that gave the kind, which also gives how it is visited and for how long. */
  readonly rule: string;
  /** Its names in the configured languages, the local one marked. Empty for an unnamed object. */
  readonly names: readonly PlaceName[];
  /** A point that lies on it. */
  readonly location: GeoPoint;
  /** The ground of a Territory; `null` for anything else. */
  readonly boundary: Boundary | null;
  /** The gates and entrances on the edge of a Territory, in the order of the map. */
  readonly entrances: readonly GeoPoint[];
  /** The tags the map gives it, as the base keeps them. */
  readonly tags: Readonly<Record<string, string>>;
  /** The Wikidata item its tags link it to, `Q…`, or `null`. */
  readonly wikidataItem: string | null;
  readonly signals: MapSignals;
}

/** What Wikidata says of an item with coordinates (ADR-0011, point 2; ADR-0031, point 16). */
export interface WikidataRecord extends SourceRecordBase {
  readonly type: 'wikidata-item';
  /** Its coordinates: the preferred statement, else the first that is not deprecated. */
  readonly location: GeoPoint;
  /** Its labels in the configured languages. */
  readonly labels: readonly { readonly locale: string; readonly name: string }[];
  /** What it is an instance of (`P31`), in the order Wikidata gives them. */
  readonly classes: readonly string[];
  /** Its heritage identifiers, by property: the designation (`P1435`) and the codes of a register. */
  readonly heritage: Readonly<Record<string, readonly string[]>>;
  /** Its articles in the language editions of Wikipedia, by site, in ascending order of site. */
  readonly articles: readonly { readonly site: string; readonly title: string }[];
  /**
   * What says it is closed: the day it was dissolved or demolished (`P576`),
   * the day it was officially closed (`P3999`), its state of use (`P5817`).
   */
  readonly closure: {
    readonly dissolved: readonly string[];
    readonly closed: readonly string[];
    readonly stateOfUse: readonly string[];
  };
}

/** What a Source of popularity says of a Place of a city (ADR-0015, point 7). */
export interface PopularityRecord extends SourceRecordBase {
  readonly type: 'popularity-observation';
  readonly placeId: string;
  /** The period the observation measures. */
  readonly period: string;
  readonly found: boolean;
  readonly value: number | null;
  /** The Source's own identifier of what was matched: a Wikidata item, a listing, a tag. */
  readonly record: string | null;
  readonly match: 'link' | 'tag' | 'name';
  readonly matchScore: number | null;
}

export type SourceRecord = MapRecord | WikidataRecord | PopularityRecord;
