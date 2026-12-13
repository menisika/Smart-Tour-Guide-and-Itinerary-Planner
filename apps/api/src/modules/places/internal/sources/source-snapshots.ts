/**
 * What was fetched from outside, kept so that nothing of value lives only on
 * the machine that fetched it (S1.1-10; ADR-0010, point 5; ADR-0031,
 * point 16).
 *
 * A file a Source gives — the extract of a country, the open file of page
 * views, the answers of Wikidata to one run — or a file made here from one of
 * them, such as a seed, is kept in the private bucket under the hash of its
 * content, with a record of where it came from in `places.source_snapshot`.
 * A folder on the machine is only a cache, filled again from the bucket. A
 * city records which snapshot it is built from, by role, in
 * `places.city_input`; its build reads those records, names them in the
 * manifest, and takes its streets and its map from them.
 *
 * The interface is fixed by the session before the lanes of S1.1-10 start:
 * the lane "The first city from its extract" implements it, the lanes of
 * popularity and of the city version call it.
 */
import type { LicenceClass } from '@promenade/contracts';

export const SOURCE_SNAPSHOTS = Symbol('SourceSnapshots');

/** A kept snapshot whose object the private bucket no longer holds, or holds altered. */
export class SnapshotObjectMissingError extends Error {
  constructor(snapshot: SourceSnapshot, problem: string) {
    super(
      `The snapshot ${snapshot.snapshotId} cannot be brought back from the bucket: ${problem}.`,
    );
    this.name = 'SnapshotObjectMissingError';
  }
}

/** One file as a Source gave it at one moment, or a file made here from one. */
export interface SourceSnapshot {
  /**
   * A function of the Source and of the content — or, for a file that is not
   * kept, of its upstream date — so that the same file fetched again finds
   * the same record, and a version built from it the same identifier.
   */
  readonly snapshotId: string;
  readonly sourceId: string;
  /** Where it was fetched from. Never with a key or a token in it: those travel in a header. */
  readonly address: string;
  /** The day the Source says the file is of, `YYYY-MM-DD`, when it says. */
  readonly upstreamDate: string | null;
  /** The checksum the Source publishes for the file, when it does. */
  readonly upstreamChecksum: string | null;
  /** Where the file is kept, or `null` for a file read where it is — the build of the world map. */
  readonly kept: {
    readonly sha256: string;
    readonly bucket: 'private';
    readonly key: string;
    /** In bytes. */
    readonly size: number;
    readonly mediaType: string;
  } | null;
  readonly licence: LicenceClass;
  /** When it was first fetched or made. */
  readonly fetchedAt: Date;
}

/** A file to fetch from a Source. */
export interface SnapshotFetch {
  readonly sourceId: string;
  /** The address of the file. */
  readonly address: string;
  readonly mediaType: string;
  /** Without the dot, for the key of the object: `pbf`, `csv.gz`. Lower-case letters and digits. */
  readonly extension?: string;
  /**
   * Where the Source publishes what it holds now — a checksum file, a date —
   * so that a fetch whose upstream is unchanged downloads nothing. Left out,
   * the file is downloaded and kept only when its hash is new.
   */
  readonly upstream?: {
    readonly checksumAddress?: string;
    readonly date?: string;
  };
  readonly licence?: LicenceClass;
}

/** A file made here — a seed, the answers of a run gathered in one document — to keep. */
export interface SnapshotKeep {
  readonly sourceId: string;
  /** What it was made from or fetched at: an address, or `derived:<snapshot id>`. */
  readonly address: string;
  /**
   * The content in memory — a seed, a document of answers — or a file of the
   * cache, read in a stream. Only the cache of snapshots
   * (`sources/snapshot-cache.ts`) touches the disk (`.dependency-cruiser.cjs`).
   */
  readonly file: { readonly content: Uint8Array } | { readonly path: string };
  readonly mediaType: string;
  readonly extension?: string;
  readonly upstreamDate?: string | null;
  readonly licence?: LicenceClass;
}

/** A file read where it is and not kept: the build of the world map, of which a city takes a cut. */
export interface SnapshotReference {
  readonly sourceId: string;
  readonly address: string;
  /** What pins it: the day of the build its address names. */
  readonly upstreamDate: string;
  readonly licence?: LicenceClass;
}

/** What a city is built from, by role: `extract`, `seed`, `map`. */
export interface CityInput {
  readonly role: string;
  readonly snapshot: SourceSnapshot;
}

export interface SourceSnapshots {
  /**
   * Fetches a file once and keeps it in the private bucket under its hash,
   * with a record. When the upstream says the file is the one of the latest
   * snapshot of the Source, nothing is downloaded and that snapshot is
   * answered; a download whose hash is known answers the known snapshot.
   */
  fetch(request: SnapshotFetch): Promise<SourceSnapshot>;

  /** Keeps a file made here under its hash, with a record. */
  keep(request: SnapshotKeep): Promise<SourceSnapshot>;

  /** Records a file that is read where it is. */
  reference(request: SnapshotReference): Promise<SourceSnapshot>;

  /**
   * The path of a kept snapshot's file on this machine, in the cache: filled
   * again from the bucket when it is missing there or its hash differs.
   * Throws for a snapshot that is not kept.
   */
  localFile(snapshot: SourceSnapshot): Promise<string>;

  /**
   * The bytes of a kept snapshot, read through the cache: a document of
   * records or of answers, small enough to hold in memory. Throws for a
   * snapshot that is not kept.
   */
  content(snapshot: SourceSnapshot): Promise<Uint8Array>;

  /** The latest snapshot of a Source, or `null` when it has none. */
  latest(sourceId: string): Promise<SourceSnapshot | null>;

  /** A snapshot by its identifier, or `null`. */
  byId(snapshotId: string): Promise<SourceSnapshot | null>;

  /** Records that a city is built from a snapshot in a role, in place of the one before. */
  recordCityInput(cityId: string, role: string, snapshotId: string): Promise<void>;

  /** What a city is built from, in ascending order of role; empty for a city that records nothing. */
  cityInputs(cityId: string): Promise<readonly CityInput[]>;
}
