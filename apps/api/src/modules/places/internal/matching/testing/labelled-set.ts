import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import type { GeoPoint } from '@promenade/contracts';

import { pairScore, type MatchSettings, type PlaceCandidate } from '../matcher.ts';

/**
 * The labelled set of match decisions (`fixtures/matching/labelled-pairs.json`;
 * ADR-0030, points 7 and 13): what the thresholds of matching are set on.
 * Read by its test and by the writer of the owner's sheet.
 */
const pairSchema = z.strictObject({
  id: z.string().min(1),
  from: z.string().min(1),
  record: z.strictObject({
    source: z.enum(['map', 'wikidata']),
    names: z.array(z.string().min(1)).min(1),
    classes: z.array(z.string()).optional(),
    kind: z.string().optional(),
  }),
  place: z.strictObject({ names: z.array(z.string().min(1)).min(1), kind: z.string().min(1) }),
  metres: z.int().min(0),
  label: z.enum(['same', 'different']),
  doubtful: z.boolean(),
  why: z.string().min(1),
  /** The owner's label of a doubtful pair, once he has given it. */
  owner: z.enum(['same', 'different']).nullable(),
});
export type LabelledPair = z.infer<typeof pairSchema>;

const setSchema = z.strictObject({
  about: z.string(),
  classKinds: z.record(z.string(), z.array(z.string())),
  notPlaceClasses: z.array(z.string()),
  pairs: z.array(pairSchema).min(1),
});
export type LabelledSet = z.infer<typeof setSchema>;

export const labelledSetPath = join(
  import.meta.dirname,
  '../../../../../../fixtures/matching/labelled-pairs.json',
);

export function readLabelledSet(path: string = labelledSetPath): LabelledSet {
  return setSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/** What matching decides of a pair: matched, doubtful, or left alone. */
export type PairDecision = 'match' | 'doubtful' | 'none';

/** A point of open sea, where no city is; the record stands north of the Place by the distance of the pair. */
const PLACE_AT: GeoPoint = { latitude: 0.5, longitude: -30.5 };
const METRES_PER_DEGREE_OF_LATITUDE = 111_195;

/** The score and the decision of a pair under the settings, with the set's own classes. */
export function decide(
  pair: LabelledPair,
  set: LabelledSet,
  settings: MatchSettings,
): { readonly score: number | null; readonly decision: PairDecision } {
  const own: MatchSettings = {
    ...settings,
    classKinds: set.classKinds,
    notPlaceClasses: set.notPlaceClasses,
  };
  const place: PlaceCandidate = {
    placeId: '1',
    kindId: pair.place.kind,
    location: PLACE_AT,
    boundary: null,
    names: pair.place.names,
  };
  const scored = pairScore(
    {
      names: pair.record.names,
      location: {
        latitude: PLACE_AT.latitude + pair.metres / METRES_PER_DEGREE_OF_LATITUDE,
        longitude: PLACE_AT.longitude,
      },
      classes: pair.record.source === 'wikidata' ? (pair.record.classes ?? []) : null,
      ...(pair.record.source === 'map' && pair.record.kind !== undefined
        ? { kindId: pair.record.kind }
        : {}),
    },
    place,
    own,
  );
  if (scored === null) return { score: null, decision: 'none' };
  return {
    score: scored.score,
    decision:
      scored.score >= own.strictScore
        ? 'match'
        : scored.score >= own.doubtfulScore
          ? 'doubtful'
          : 'none',
  };
}

/** Whether a decision agrees with a pair's label: a doubtful pair may be queued for the Curator. */
export function agrees(pair: LabelledPair, decision: PairDecision): boolean {
  const truth = pair.owner ?? pair.label;
  if (decision === 'doubtful') return pair.doubtful;
  return truth === 'same' ? decision === 'match' : decision === 'none';
}
