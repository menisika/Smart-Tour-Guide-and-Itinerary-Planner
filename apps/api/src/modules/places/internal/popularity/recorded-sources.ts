/**
 * What the Sources of popularity said of a town, recorded, and replayed in
 * their place (S1.1-11).
 *
 * The fixed town of the local environment reaches no network (ADR-0027,
 * point 11), so no Source can be asked about it. What each Source of the open
 * base says of it is written down beside its seed instead — one file per
 * Source, in the format its double answers (`testing/source-doubles.ts`) —
 * and a run of the composite replays it: the same configuration, the same
 * composite, the same store, with a recording in the place of each connector.
 * Its Places are then judged on something — the reasons of a Route and
 * "Which places" (`RTE-9`, `RTE-14`) — and some of them on nothing at all.
 *
 * A recording names a Place by its key in the seed, since the base issues
 * the identifiers: the key is found again through the Place's local name and
 * kind, which the seed and the base share.
 */
import type { LicenceClass } from '@promenade/contracts';
import { z } from 'zod';

import {
  type MissingPlaces,
  type ObserveRequest,
  type PopularityFamily,
  type PopularityObservation,
  type PopularityPlace,
  type PopularitySource,
  type SourceReach,
  type SourceReading,
  SourceUnavailableError,
} from './popularity-source.ts';

/** What one Source said of the Places of a town: a value, or "looked for and not found", by key. */
export const sourceRecordingSchema = z.strictObject({
  /** For whoever reads the file: where the answers come from. */
  about: z.string(),
  sourceId: z.string().min(1).max(64),
  /** The period the answers measure, as the Source would name it. */
  period: z.string().min(1).max(32),
  answers: z.record(z.string().min(1), z.union([z.number().min(0), z.literal('not-found')])),
});
export type SourceRecording = z.infer<typeof sourceRecordingSchema>;

/** A Place of the seed, as a recording is resolved against it. */
export interface RecordedTownPlace {
  readonly key: string;
  readonly kindId: string;
  /** The name written where the Place stands. */
  readonly localName: string;
}

/** What a replay reads: the recordings, and the Places of the seed they name. */
export interface PopularityRecordings {
  readonly recordings: readonly SourceRecording[];
  readonly places: readonly RecordedTownPlace[];
}

/** Reads the recordings kept beside a seed. */
export interface PopularityRecordingsReader {
  /** The recordings of the seed in the folder, and its Places; none when it has no recordings. */
  read(seedDir: string): Promise<PopularityRecordings>;
}

export const POPULARITY_RECORDINGS = Symbol('PopularityRecordingsReader');

/** A recording cannot be replayed against the Places and the Sources there are. */
export class UnusableRecordingError extends Error {
  constructor(detail: string) {
    super(`A recording of popularity cannot be replayed: ${detail}`);
    this.name = 'UnusableRecordingError';
  }
}

/**
 * The identifier the base issued for each key of the seed: the one Place of
 * the city of the same kind whose names hold the seed Place's local name.
 * Fails on a key no Place answers to, and on one two Places answer to.
 */
export function placeIdsOfKeys(
  seed: readonly RecordedTownPlace[],
  city: readonly PopularityPlace[],
): ReadonlyMap<string, string> {
  const placeIds = new Map<string, string>();
  for (const one of seed) {
    const matches = city.filter(
      (place) => place.kindId === one.kindId && place.names.includes(one.localName),
    );
    if (matches.length !== 1) {
      throw new UnusableRecordingError(
        `${matches.length === 0 ? 'no Place' : `${String(matches.length)} Places`} of the city ${
          matches.length === 0 ? 'answers' : 'answer'
        } to the key "${one.key}".`,
      );
    }
    placeIds.set(one.key, matches[0]?.placeId ?? '');
  }
  return placeIds;
}

/** What a connector is, as its recording stands in for it. */
export type SourceIdentity = Pick<
  PopularitySource,
  'sourceId' | 'family' | 'reach' | 'missing' | 'licence' | 'licenceName'
>;

/**
 * A Source replayed from its recording: it says of each Place what the
 * recording says of its key, with no snapshot — the recording is the
 * reading — and nothing of a Place the recording does not name.
 */
export class RecordedSource implements PopularitySource {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly reach: SourceReach;
  readonly missing: MissingPlaces;
  readonly licence: LicenceClass;
  readonly licenceName: string;

  constructor(
    identity: SourceIdentity,
    private readonly recording: SourceRecording,
    private readonly placeIds: ReadonlyMap<string, string>,
  ) {
    this.sourceId = identity.sourceId;
    this.family = identity.family;
    this.reach = identity.reach;
    this.missing = identity.missing;
    this.licence = identity.licence;
    this.licenceName = identity.licenceName;
  }

  observe(request: ObserveRequest): Promise<SourceReading> {
    const asked = new Set(request.places.map((place) => place.placeId));
    const observations: PopularityObservation[] = [];
    for (const [key, answer] of Object.entries(this.recording.answers)) {
      const placeId = this.placeIds.get(key);
      if (placeId === undefined || !asked.has(placeId)) continue;
      observations.push({
        placeId,
        found: answer !== 'not-found',
        value: answer === 'not-found' ? null : answer,
        record: `recorded:${key}`,
        match: 'link',
        matchScore: null,
      });
    }
    return Promise.resolve({ period: this.recording.period, snapshot: null, observations });
  }
}

/**
 * A Source of which nothing is recorded: in a replay it cannot be read, as a
 * Source that fails cannot, and the run says so (`NFR-11`). It is never asked.
 */
export class UnrecordedSource implements PopularitySource {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly reach: SourceReach;
  readonly missing: MissingPlaces;
  readonly licence: LicenceClass;
  readonly licenceName: string;

  constructor(identity: SourceIdentity) {
    this.sourceId = identity.sourceId;
    this.family = identity.family;
    this.reach = identity.reach;
    this.missing = identity.missing;
    this.licence = identity.licence;
    this.licenceName = identity.licenceName;
  }

  observe(): Promise<SourceReading> {
    return Promise.reject(
      new SourceUnavailableError(this.sourceId, 'nothing is recorded of it beside the seed'),
    );
  }
}

/**
 * Every connector of the module replaced by its recording, for the Places of
 * a city, so that no Source is ever asked in a replay; one the recordings
 * leave out cannot be read. Fails on a recording of a Source the module does
 * not have, on two recordings of one Source, and on a key that names no Place
 * of the seed or no Place of the city.
 */
export function recordedSources(
  connectors: readonly SourceIdentity[],
  recordings: PopularityRecordings,
  city: readonly PopularityPlace[],
): PopularitySource[] {
  const keys = new Set(recordings.places.map((place) => place.key));
  const named = new Set<string>();
  const bySource = new Map<string, SourceRecording>();
  for (const recording of recordings.recordings) {
    if (!connectors.some((connector) => connector.sourceId === recording.sourceId)) {
      throw new UnusableRecordingError(`no connector of the module is "${recording.sourceId}".`);
    }
    if (bySource.has(recording.sourceId)) {
      throw new UnusableRecordingError(`"${recording.sourceId}" is recorded twice.`);
    }
    const unknownKey = Object.keys(recording.answers).find((key) => !keys.has(key));
    if (unknownKey !== undefined) {
      throw new UnusableRecordingError(
        `"${recording.sourceId}" names "${unknownKey}", which is no key of the seed.`,
      );
    }
    bySource.set(recording.sourceId, recording);
    for (const key of Object.keys(recording.answers)) named.add(key);
  }

  const placeIds = placeIdsOfKeys(
    recordings.places.filter((place) => named.has(place.key)),
    city,
  );
  return connectors.map((connector) => {
    const recording = bySource.get(connector.sourceId);
    return recording === undefined
      ? new UnrecordedSource(connector)
      : new RecordedSource(connector, recording, placeIds);
  });
}
