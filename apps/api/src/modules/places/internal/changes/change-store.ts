import type {
  AttributeValue,
  ChangeEvidence,
  ChangeOrigin,
  ChangeRecord,
  ChangeState,
  ChangeSubject,
} from '@promenade/contracts';

/** A record before the store gives it its number and time. */
export interface NewChangeRecord {
  readonly placeId: string;
  readonly subject: ChangeSubject;
  readonly origin: ChangeOrigin;
  readonly evidence: ChangeEvidence;
  readonly state: ChangeState;
  /** The Curator of a record accepted as it is written; `null` otherwise. */
  readonly decidedBy: string | null;
  readonly undoes: string | null;
  readonly runId: string | null;
}

/** What an attribute of a Place holds now, and the records that set and last confirmed it (`PLC-1`). */
export interface AttributeHolding {
  readonly value: AttributeValue;
  readonly setBy: string | null;
  readonly confirmedBy: string | null;
}

/** How a record left `proposed`. */
export interface Decision {
  readonly state: Exclude<ChangeState, 'proposed'>;
  readonly decidedBy: string | null;
  readonly supersededBy: string | null;
}

/**
 * Where change records are kept and what they change is written: the tables
 * of the base in one unit of work (`sql-change-store.ts`), or memory for the
 * properties the engine is tested on (`testing/in-memory-change-store.ts`).
 *
 * A record is only ever added; {@link ChangeStore.decide} moves a proposed
 * one to its end, once. Writing a value sets the attribute's "set by" and
 * "last confirmed" to the record that brings it; confirming sets "last
 * confirmed" alone (ADR-0031, point 4).
 */
export interface ChangeStore {
  /** Adds a record and answers it with its number and time. */
  add(record: NewChangeRecord): Promise<ChangeRecord>;
  /** Moves a proposed record to its end. A record that is not proposed is not moved. */
  decide(recordId: string, decision: Decision): Promise<void>;
  record(recordId: string): Promise<ChangeRecord | null>;
  /** The records of a Place in the order they were written. */
  records(placeId: string): Promise<readonly ChangeRecord[]>;
  /** What the attribute of the Place holds; `null` when there is no such Place. */
  holding(placeId: string, attribute: string): Promise<AttributeHolding | null>;
  /** Writes the value of the attribute, set and confirmed by the record. */
  write(placeId: string, attribute: string, value: AttributeValue, recordId: string): Promise<void>;
  /** Marks the attribute as last confirmed by the record. */
  confirm(placeId: string, attribute: string, recordId: string): Promise<void>;
}
