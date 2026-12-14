import type { AttributeValue, PlaceKind, PlaceStatus } from '@promenade/contracts';

import { hoursValue } from '../changes/attributes.ts';
import { accessRulesOf, experienceOf, typicalVisitSecondsOf } from '../sources/extract-rules.ts';
import type { MapRecord } from '../sources/source-records.ts';
import { type StatusSignals, statusOfMapSignals } from '../status/status-signals.ts';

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
 * currency. `null` for an object that is no Place yet. The status is what
 * the table of signals gives (ADR-0031, point 8).
 */
export function mapSays(
  record: MapRecord,
  kinds: ReadonlyMap<string, PlaceKind>,
  currency: string,
  signals: StatusSignals,
): MapSays | null {
  const status = statusOfMapSignals(signals, record.signals);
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
