import type { AttributeValue, ChangeRecord } from '@promenade/contracts';

import { type PlaceState, valueIn } from '../attributes.ts';
import type { AttributeHolding, ChangeStore, Decision, NewChangeRecord } from '../change-store.ts';

interface HeldPlace {
  readonly values: Record<string, AttributeValue>;
  readonly setBy: Record<string, string>;
  readonly confirmedBy: Record<string, string>;
}

/**
 * Change records and the attributes they write, in memory: what the
 * properties of the engine are tested on (ADR-0027, point 11). It keeps the
 * state of each Place apart from its records, as the tables do, so that a
 * state that is not its snapshot plus its applied records is caught.
 */
export class InMemoryChangeStore implements ChangeStore {
  private readonly records_: ChangeRecord[] = [];
  private readonly places = new Map<string, HeldPlace>();
  private clock = Date.UTC(2030, 0, 1);

  /** Puts a Place into the base as it is, before any record: as a seed loads one. */
  putPlace(placeId: string, state: PlaceState): void {
    this.places.set(placeId, { values: { ...state }, setBy: {}, confirmedBy: {} });
  }

  /** What the Place holds now, every attribute. */
  stateOf(placeId: string): PlaceState {
    const place = this.places.get(placeId);
    if (place === undefined) throw new Error(`No Place ${placeId} in memory.`);
    return { ...place.values };
  }

  /** Who set and last confirmed an attribute. */
  referencesOf(
    placeId: string,
    attribute: string,
  ): { readonly setBy: string | null; readonly confirmedBy: string | null } {
    const place = this.places.get(placeId);
    return {
      setBy: place?.setBy[attribute] ?? null,
      confirmedBy: place?.confirmedBy[attribute] ?? null,
    };
  }

  allRecords(): readonly ChangeRecord[] {
    return [...this.records_];
  }

  add(record: NewChangeRecord): Promise<ChangeRecord> {
    this.clock += 1000;
    const stored: ChangeRecord = {
      recordId: String(this.records_.length + 1),
      placeId: record.placeId,
      subject: record.subject,
      origin: record.origin,
      evidence: record.evidence,
      state: record.state,
      createdAt: new Date(this.clock).toISOString(),
      decidedAt: null,
      decidedBy: record.decidedBy,
      undoes: record.undoes,
      supersededBy: null,
      runId: record.runId,
    };
    this.records_.push(stored);
    return Promise.resolve(stored);
  }

  decide(recordId: string, decision: Decision): Promise<void> {
    const index = this.records_.findIndex((one) => one.recordId === recordId);
    const record = this.records_[index];
    if (record?.state !== 'proposed') return Promise.resolve();
    this.clock += 1000;
    this.records_[index] = {
      ...record,
      state: decision.state,
      decidedAt: new Date(this.clock).toISOString(),
      decidedBy: decision.decidedBy,
      supersededBy: decision.supersededBy,
    };
    return Promise.resolve();
  }

  record(recordId: string): Promise<ChangeRecord | null> {
    return Promise.resolve(this.records_.find((one) => one.recordId === recordId) ?? null);
  }

  records(placeId: string): Promise<readonly ChangeRecord[]> {
    return Promise.resolve(this.records_.filter((one) => one.placeId === placeId));
  }

  holding(placeId: string, attribute: string): Promise<AttributeHolding | null> {
    const place = this.places.get(placeId);
    if (place === undefined) return Promise.resolve(null);
    return Promise.resolve({
      value: valueIn(place.values, attribute),
      setBy: place.setBy[attribute] ?? null,
      confirmedBy: place.confirmedBy[attribute] ?? null,
    });
  }

  write(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    const place = this.places.get(placeId) ?? { values: {}, setBy: {}, confirmedBy: {} };
    this.places.set(placeId, place);
    if (value === null) Reflect.deleteProperty(place.values, attribute);
    else place.values[attribute] = value;
    place.setBy[attribute] = recordId;
    place.confirmedBy[attribute] = recordId;
    return Promise.resolve();
  }

  confirm(placeId: string, attribute: string, recordId: string): Promise<void> {
    const place = this.places.get(placeId);
    if (place !== undefined) place.confirmedBy[attribute] = recordId;
    return Promise.resolve();
  }
}
