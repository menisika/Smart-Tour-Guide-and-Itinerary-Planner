import type { AttributeValue, PlaceKind, PlaceStatus } from '@promenade/contracts';

import { hoursValue } from '../changes/attributes.ts';
import { accessRulesOf, experienceOf, typicalVisitSecondsOf } from '../sources/extract-rules.ts';
import type { MapRecord, MapSignals } from '../sources/source-records.ts';

/**
 * The status the signals of the map give an object (ADR-0031, point 8, its
 * starting values): a kind written under `disused:` or hours that say
 * "closed" is a Place closed for a time; under `was:`, `abandoned:`,
 * `demolished:`, `destroyed:`, `razed:` or `removed:` one closed for good;
 * under `construction:` one not open yet. `planned:` and `proposed:` are no
 * Place at all yet. The ruins of a thing are still there to be seen. The
 * status rules of S1.3-07 keep this table as data beside the other signals.
 */
const STATUS_OF_PREFIX: Readonly<Record<string, PlaceStatus | 'not-yet'>> = {
  disused: 'temporarily-closed',
  construction: 'temporarily-closed',
  was: 'permanently-closed',
  abandoned: 'permanently-closed',
  demolished: 'permanently-closed',
  destroyed: 'permanently-closed',
  razed: 'permanently-closed',
  removed: 'permanently-closed',
  ruins: 'open',
  planned: 'not-yet',
  proposed: 'not-yet',
};

/** The status of an object of the map by its signals; `null` for one that is no Place yet. */
export function statusOfSignals(signals: MapSignals): PlaceStatus | null {
  const ofPrefix =
    signals.lifecycle === null ? 'open' : (STATUS_OF_PREFIX[signals.lifecycle] ?? 'open');
  if (ofPrefix === 'not-yet') return null;
  if (ofPrefix === 'open' && signals.hoursClosed) return 'temporarily-closed';
  return ofPrefix;
}

/** What the map says of the attributes of a Place, beside its names. */
export interface MapSays {
  readonly kindId: string;
  readonly experience: AttributeValue;
  readonly typicalVisitSeconds: number;
  readonly status: PlaceStatus;
  readonly location: AttributeValue;
  readonly boundary: AttributeValue;
  readonly entrances: AttributeValue;
  readonly tags: AttributeValue;
  readonly openingHours: AttributeValue;
  readonly price: AttributeValue;
  readonly ticketRequired: AttributeValue;
}

/**
 * The attributes of a Place as one record of the map gives them, written as
 * change records hold them: its kind and how it is visited by the rule that
 * classified it, its status by its signals, its point, ground and Entrances,
 * its tags, and the Access Rules its tags state, free entry in the country's
 * currency. `null` for an object that is no Place yet.
 */
export function mapSays(
  record: MapRecord,
  kinds: ReadonlyMap<string, PlaceKind>,
  currency: string,
): MapSays | null {
  const status = statusOfSignals(record.signals);
  const kind = kinds.get(record.kindId);
  if (status === null || kind === undefined) return null;
  const rules = accessRulesOf(record.tags, currency);
  return {
    kindId: record.kindId,
    experience: experienceOf(record.rule) ?? kind.defaultExperience,
    typicalVisitSeconds: typicalVisitSecondsOf(record.rule),
    status,
    location: { latitude: record.location.latitude, longitude: record.location.longitude },
    boundary:
      record.boundary === null
        ? null
        : (JSON.parse(JSON.stringify(record.boundary)) as AttributeValue),
    entrances:
      record.entrances.length === 0
        ? null
        : record.entrances.map((point) => ({
            latitude: point.latitude,
            longitude: point.longitude,
          })),
    tags: { ...record.tags },
    openingHours: hoursValue(rules),
    price: rules?.price === null || rules === null ? null : { ...rules.price },
    ticketRequired: rules?.ticketRequired ?? null,
  };
}
