import type { LicenceClass } from '@promenade/contracts';

import type { SourceSnapshot } from '../../sources/source-snapshots.ts';
import type {
  MissingPlaces,
  ObserveRequest,
  PopularityFamily,
  PopularityObservation,
  PopularitySource,
  SourceReach,
  SourceReading,
} from '../popularity-source.ts';

/** What a double is: the identity of the connector it stands for. */
export interface SourceIdentity {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly reach: SourceReach;
  readonly missing: MissingPlaces;
  readonly licence: LicenceClass;
  readonly licenceName: string;
}

/** The identities of the connectors of the open base, as the real ones declare them. */
export const OPEN_BASE: Readonly<Record<string, SourceIdentity>> = {
  qrank: {
    sourceId: 'qrank',
    family: 'attention',
    reach: 'places-with-a-wikidata-item',
    missing: 'least-popular-where-covered',
    licence: 'open',
    licenceName: 'CC0-1.0',
  },
  heritage: {
    sourceId: 'wikidata-heritage',
    family: 'significance',
    reach: 'places-with-a-wikidata-item',
    missing: 'unknown',
    licence: 'open',
    licenceName: 'CC0-1.0',
  },
  languages: {
    sourceId: 'wikidata-languages',
    family: 'significance',
    reach: 'places-with-a-wikidata-item',
    missing: 'unknown',
    licence: 'open',
    licenceName: 'CC0-1.0',
  },
  wikivoyage: {
    sourceId: 'wikivoyage-listings',
    family: 'significance',
    reach: 'every-place-of-the-city',
    missing: 'unknown',
    licence: 'open',
    licenceName: 'CC-BY-SA-4.0',
  },
  tags: {
    sourceId: 'osm-tags',
    family: 'significance',
    reach: 'every-place-of-the-city',
    missing: 'unknown',
    licence: 'open',
    licenceName: 'ODbL-1.0',
  },
};

/** A restricted Source of attention — a place service's review counts — as a double. */
export function restrictedAttention(sourceId: string): SourceIdentity {
  return {
    sourceId,
    family: 'attention',
    reach: 'every-place-of-the-city',
    missing: 'least-popular-where-covered',
    licence: 'restricted',
    licenceName: 'LicenseRef-restricted',
  };
}

/** What a double answers: a value or "not found" per Place, by the Place's identifier. */
export type DoubleAnswers = Readonly<Record<string, number | 'not-found'>>;

/**
 * A double of a connector: it answers what a test sets, as the connector would
 * — its observations, a period, a snapshot identifier — or fails when told
 * to. It reads no file and no service.
 */
export class SourceDouble implements PopularitySource {
  readonly sourceId: string;
  readonly family: PopularityFamily;
  readonly reach: SourceReach;
  readonly missing: MissingPlaces;
  readonly licence: LicenceClass;
  readonly licenceName: string;
  private answers: DoubleAnswers;
  private period: string;
  private failure: string | null = null;
  private snapshot: SourceSnapshot | null = null;
  /** The requests it was given, in order. */
  readonly requests: ObserveRequest[] = [];

  constructor(identity: SourceIdentity, answers: DoubleAnswers = {}, period = '2031-01-06') {
    this.sourceId = identity.sourceId;
    this.family = identity.family;
    this.reach = identity.reach;
    this.missing = identity.missing;
    this.licence = identity.licence;
    this.licenceName = identity.licenceName;
    this.answers = answers;
    this.period = period;
  }

  /** Answers these from the next run on, for this period. */
  answer(answers: DoubleAnswers, period = this.period): this {
    this.answers = answers;
    this.period = period;
    return this;
  }

  /** Fails from the next run on, until told to answer again with `recover`. */
  fail(reason = `${this.sourceId} is unavailable`): this {
    this.failure = reason;
    return this;
  }

  recover(): this {
    this.failure = null;
    return this;
  }

  /** Answers that its readings are held in this snapshot. */
  keptIn(snapshot: SourceSnapshot | null): this {
    this.snapshot = snapshot;
    return this;
  }

  observe(request: ObserveRequest): Promise<SourceReading> {
    this.requests.push(request);
    if (this.failure !== null) return Promise.reject(new Error(this.failure));
    const known = new Set(request.places.map((place) => place.placeId));
    const observations: PopularityObservation[] = Object.entries(this.answers)
      .filter(([placeId]) => known.has(placeId))
      .map(([placeId, answer]) => ({
        placeId,
        found: answer !== 'not-found',
        value: answer === 'not-found' ? null : answer,
        record: `${this.sourceId}:${placeId}`,
        match: 'link',
        matchScore: null,
      }));
    return Promise.resolve({
      period: this.period,
      snapshot: this.snapshot,
      observations,
    });
  }
}

/** A double of each connector of the open base, answering nothing until told. */
export function openBaseDoubles(): {
  readonly qrank: SourceDouble;
  readonly heritage: SourceDouble;
  readonly languages: SourceDouble;
  readonly wikivoyage: SourceDouble;
  readonly tags: SourceDouble;
} {
  const of = (key: string): SourceDouble => {
    const identity = OPEN_BASE[key];
    if (identity === undefined) throw new Error(`No connector "${key}" in the open base.`);
    return new SourceDouble(identity);
  };
  return {
    qrank: of('qrank'),
    heritage: of('heritage'),
    languages: of('languages'),
    wikivoyage: of('wikivoyage'),
    tags: of('tags'),
  };
}
