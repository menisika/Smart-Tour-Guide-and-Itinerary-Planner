import {
  attributeChangeOf,
  attributeSubject,
  type AttributeValue,
  type ChangeEvidence,
  type ChangeOrigin,
  type ChangeRecord,
  type ChangeState,
} from '@promenade/contracts';

import { originKeyOf, type PlaceState, sameValue, STRUCTURAL_ATTRIBUTES } from './attributes.ts';
import type { AttributeHolding, ChangeStore } from './change-store.ts';

/** A Curator, as a record names whoever decided. */
export interface CuratorAct {
  /** The person of the internal role; `null` for a decision written on a Curator's behalf. */
  readonly curatorId: string | null;
  readonly note?: string | null;
}

/** No such record, or not one this can be done to. */
export class ChangeRecordNotFoundError extends Error {
  constructor(readonly recordId: string) {
    super(`No change record "${recordId}".`);
    this.name = 'ChangeRecordNotFoundError';
  }
}

/** The Place a change speaks of is not in the base. */
export class ChangedPlaceNotFoundError extends Error {
  constructor(readonly placeId: string) {
    super(`No Place "${placeId}" to change.`);
    this.name = 'ChangedPlaceNotFoundError';
  }
}

/** Only a Proposed Change is accepted, rejected or edited. */
export class NotProposedError extends Error {
  constructor(
    readonly recordId: string,
    readonly state: ChangeState,
  ) {
    super(`The change record ${recordId} is ${state}, not proposed: it is decided already.`);
    this.name = 'NotProposedError';
  }
}

/**
 * Undo is refused (ADR-0031, point 5): the record changed no attribute, it is
 * not applied, or a later record changed the same attribute — that one is
 * undone first, or the attribute is corrected by a new edit.
 */
export class UndoRefusedError extends Error {
  constructor(
    readonly recordId: string,
    readonly reason: 'not-a-change' | 'not-applied' | 'changed-since',
    readonly laterRecordId: string | null = null,
  ) {
    super(
      reason === 'changed-since'
        ? `The change record ${recordId} cannot be undone: the record ${laterRecordId ?? ''} changed the same attribute after it. Correct it with a new edit instead.`
        : reason === 'not-applied'
          ? `The change record ${recordId} cannot be undone: it was never applied.`
          : `The change record ${recordId} cannot be undone: it changes no attribute.`,
    );
    this.name = 'UndoRefusedError';
  }
}

/** What a Source, a Freshness Check or a rule said of an attribute came to (ADR-0031, points 6, 7, 11). */
export type OfferOutcome =
  /** The origin said what it said before: nothing is written, whatever became of that. */
  | 'unchanged'
  /** The origin now says what the Place holds: a confirmation from it is written. */
  | 'confirmed'
  /** Applied without a person, and marked as not reviewed (`PLC-13`). */
  | 'applied'
  /** A Proposed Change for the Curator. */
  | 'proposed'
  /** Two origins disagree where no Curator looks: the current value stays, and nothing is written. */
  | 'kept';

/** What a stated rule decides for an offered value (ADR-0031, point 11). */
export type OfferDecision = 'apply' | 'propose' | 'keep';

/** What a decision about an offered value is made on. */
export interface OfferSituation {
  readonly attribute: string;
  readonly holding: AttributeHolding;
  /**
   * Who set the current value: the origin of the record, and whether a
   * Curator decided it — a Curator's own record, or a Proposed Change a
   * Curator accepted. `null` when no record did: a Place loaded from a seed.
   */
  readonly setBy: { readonly origin: string; readonly byCurator: boolean } | null;
  /** The origin offering the value. */
  readonly origin: string;
}

/** Where a value is offered: what the rules of ADR-0031, point 11 read beside the values. */
export interface OfferPlace {
  /**
   * The Place has a Dossier, a decision of a Curator, or a Route or a Visit
   * referring to it (ADR-0030, point 2).
   */
  readonly protected: boolean;
  /** The Place lies in an area opened to a Curator (ADR-0030, point 15). */
  readonly openedArea: boolean;
}

/** The kind of an origin from its key: `source:map` → `source`. */
function kindOfOriginKey(originKey: string): string {
  const colon = originKey.indexOf(':');
  return colon < 0 ? originKey : originKey.slice(0, colon);
}

/**
 * The routing table of ADR-0031, point 11: what a value offered by an origin
 * other than a Curator's own edit does — applied without a person, and then
 * marked as not reviewed (`PLC-13`), proposed to a Curator, or kept, the
 * current value staying. The rules are code; the distances and limits in
 * them are settings (`routing-settings.ts`). Row by row, in the order they
 * are read:
 *
 * 1. **A Correction** — the Curator's, everywhere: its author is owed an
 *    outcome (`FBK-3`). Corrections reach this through the intake of S2.0-14.
 * 2. **Any change to an attribute a Curator has set** — the Curator's,
 *    everywhere (ADR-0030, point 2): a Curator's own record, or a proposal a
 *    Curator accepted.
 * 3. **Anything a Freshness Check read from a page** — the Curator's in an
 *    area opened to a Curator; it runs nowhere else, and elsewhere the value
 *    stays.
 * 4. **A closure, a reopening, a change of kind, a move of a protected
 *    Place** — one with a Dossier, a decision of a Curator, a Route or a
 *    Visit referring to it — the Curator's, everywhere. So a protected Place
 *    is never closed without a Curator: its status is never empty.
 * 5. **Filling an attribute that holds nothing** — applied.
 * 6. **A closure, a reopening, a change of kind or a move of any other
 *    Place** — the Curator's in an opened area.
 * 7. **A value the base derives** — a transliterated name, a parent the
 *    boundaries give — **or a name Preparation proposes** — applied, a name
 *    marked as generated.
 * 8. **An attribute changed by the Source that supplied the current value**
 *    — applied; a closure of 6 elsewhere is applied this way, marked as not
 *    reviewed.
 * 9. **Two origins that disagree** — the Curator's in an opened area;
 *    elsewhere the current value stays, and the disagreement is counted in
 *    the freshness of the area (`places.disagreement`). A Place loaded from
 *    a seed, whose values no record set, disagrees with every origin.
 *
 * A new Place matched above the strict threshold and a confirmation are
 * applied too; they are written by the gathering and by `confirm`, not here.
 * Merges and splits are never offered: a job never merges or splits a Place.
 */
export function decideOffer(situation: OfferSituation, place: OfferPlace): OfferDecision {
  const kind = kindOfOriginKey(situation.origin);
  const structural = STRUCTURAL_ATTRIBUTES.has(situation.attribute);
  if (kind === 'correction') return 'propose';
  if (situation.setBy?.byCurator === true) return 'propose';
  if (kind === 'freshness-check') return place.openedArea ? 'propose' : 'keep';
  if (structural && place.protected && situation.holding.value !== null) return 'propose';
  if (situation.holding.value === null) return 'apply';
  if (structural && place.openedArea) return 'propose';
  if (kind === 'derived' || kind === 'preparation') return 'apply';
  if (situation.setBy?.origin === situation.origin) return 'apply';
  return place.openedArea ? 'propose' : 'keep';
}

/** The records of an attribute that changed it: applied without a person or accepted. */
function changedIt(record: ChangeRecord, attribute: string): boolean {
  if (record.state !== 'applied' && record.state !== 'accepted') return false;
  return attributeChangeOf(record.subject)?.attribute === attribute;
}

/** What an origin said of an attribute in a record: its new value, its confirmed value, or its value at creation. */
function saidIn(record: ChangeRecord, attribute: string): { readonly said: AttributeValue } | null {
  const change = attributeChangeOf(record.subject);
  if (change !== null) return change.attribute === attribute ? { said: change.to } : null;
  if (record.subject.kind === 'confirmed') {
    return record.subject.attribute === attribute ? { said: record.subject.value } : null;
  }
  if (record.subject.kind === 'created' && attribute in record.subject.initial) {
    return { said: record.subject.initial[attribute] ?? null };
  }
  return null;
}

function byNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * Change records of the base of Places (ADR-0031, points 1–7; `PLC-12`,
 * `PLC-13`): the one path every writer of a Place takes after its first
 * gathering — the gathering job, a Curator, a Freshness Check, a Correction.
 *
 * - **Applying** a record writes its value, and the attribute is then set and
 *   last confirmed by it. A confirmation renews "last confirmed" only when the
 *   confirming origin's value is the current one.
 * - **One open Proposed Change per Place, attribute and origin**: a newer one
 *   supersedes it.
 * - **A rejection is remembered** by Place, attribute, origin and value: what
 *   an origin said last of an attribute is not said again — not proposed, not
 *   applied — until that origin says something else of that attribute.
 * - **Undo** is a new record that restores the value before the one undone,
 *   refused when a later record changed the same attribute.
 * - A Proposed Change that is accepted after the attribute changed is
 *   accepted as a new record from the current value, superseding the stale
 *   one; so the applied records of a Place, in the order they were written,
 *   always give its state from its first record (the property of ADR-0027,
 *   point 11).
 *
 * It decides and writes through a {@link ChangeStore}: the tables of one unit
 * of work, or memory in a test.
 */
export class ChangeRecords {
  constructor(private readonly store: ChangeStore) {}

  /** The records of a Place in the order they were written: its history (`PLC-12`). */
  history(placeId: string): Promise<readonly ChangeRecord[]> {
    return this.store.records(placeId);
  }

  /** The open Proposed Changes of a Place, oldest first. */
  async proposed(placeId: string): Promise<readonly ChangeRecord[]> {
    return (await this.store.records(placeId)).filter((record) => record.state === 'proposed');
  }

  /**
   * The first record of a Place: the snapshot its applied records are added
   * to. Every attribute of `initial` is then set and confirmed by it.
   */
  async created(
    placeId: string,
    initial: PlaceState,
    origin: ChangeOrigin,
    evidence: ChangeEvidence,
    options: { readonly adopted: boolean; readonly runId?: string | null },
  ): Promise<ChangeRecord> {
    const record = await this.store.add({
      placeId,
      subject: { kind: 'created', initial: { ...initial }, adopted: options.adopted },
      origin,
      evidence,
      state: 'applied',
      decidedBy: null,
      undoes: null,
      runId: options.runId ?? null,
    });
    for (const [attribute, value] of Object.entries(initial)) {
      await this.store.write(placeId, attribute, value, record.recordId);
    }
    return record;
  }

  /**
   * A Curator's edit (`CUR-5`; ADR-0031, point 2): a change record accepted
   * as it is made. The same value as the Place holds is a confirmation by the
   * Curator. Open Proposed Changes of the same value are fulfilled by it.
   */
  async edit(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    curator: CuratorAct,
  ): Promise<ChangeRecord> {
    const holding = await this.holdingOf(placeId, attribute);
    const origin: ChangeOrigin = { kind: 'curator', curatorId: curator.curatorId };
    const evidence: ChangeEvidence = { kind: 'curator', note: curator.note ?? null };
    if (sameValue(holding.value, value)) {
      const confirmation = await this.store.add({
        placeId,
        subject: { kind: 'confirmed', attribute, value },
        origin,
        evidence,
        state: 'accepted',
        decidedBy: curator.curatorId,
        undoes: null,
        runId: null,
      });
      await this.store.confirm(placeId, attribute, confirmation.recordId);
      return confirmation;
    }
    const record = await this.store.add({
      placeId,
      subject: attributeSubject(attribute, holding.value, value),
      origin,
      evidence,
      state: 'accepted',
      decidedBy: curator.curatorId,
      undoes: null,
      runId: null,
    });
    await this.store.write(placeId, attribute, value, record.recordId);
    await this.fulfil(placeId, attribute, value, record.recordId, curator.curatorId);
    return record;
  }

  /**
   * What an origin other than a Curator says of an attribute — a Source in a
   * gathering, a Freshness Check, a rule — decided by `decide` (by default
   * {@link decideOffer}) and written as a record, or not at all.
   */
  async offer(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    origin: ChangeOrigin,
    evidence: ChangeEvidence,
    options: {
      readonly place: OfferPlace;
      readonly runId?: string | null;
      readonly decide?: (situation: OfferSituation, place: OfferPlace) => OfferDecision;
    },
  ): Promise<OfferOutcome> {
    const holding = await this.holdingOf(placeId, attribute);
    const originKey = originKeyOf(origin);
    const records = await this.store.records(placeId);

    const last = this.lastSaid(records, attribute, originKey);
    if (last !== null && sameValue(last.said, value)) return 'unchanged';

    const runId = options.runId ?? null;
    if (sameValue(holding.value, value)) {
      // The origin's value changed to what the Place holds: it confirms it now.
      const confirmation = await this.store.add({
        placeId,
        subject: { kind: 'confirmed', attribute, value },
        origin,
        evidence,
        state: 'applied',
        decidedBy: null,
        undoes: null,
        runId,
      });
      await this.store.confirm(placeId, attribute, confirmation.recordId);
      await this.supersedeOpen(records, attribute, originKey, confirmation.recordId);
      return 'confirmed';
    }

    const setter = holding.setBy === null ? null : await this.store.record(holding.setBy);
    const decision = (options.decide ?? decideOffer)(
      {
        attribute,
        holding,
        setBy:
          setter === null
            ? null
            : {
                origin: originKeyOf(setter.origin),
                byCurator: setter.origin.kind === 'curator' || setter.state === 'accepted',
              },
        origin: originKey,
      },
      options.place,
    );
    if (decision === 'keep') return 'kept';

    const record = await this.store.add({
      placeId,
      subject: attributeSubject(attribute, holding.value, value),
      origin,
      evidence,
      state: decision === 'apply' ? 'applied' : 'proposed',
      decidedBy: null,
      undoes: null,
      runId,
    });
    await this.supersedeOpen(records, attribute, originKey, record.recordId);
    if (decision === 'apply') {
      await this.store.write(placeId, attribute, value, record.recordId);
      return 'applied';
    }
    return 'proposed';
  }

  /**
   * A Curator accepts a Proposed Change (`PLC-13`). One that the attribute
   * changed after is accepted as a new record from the current value, and the
   * stale one is superseded by it.
   */
  async accept(recordId: string, curator: CuratorAct): Promise<ChangeRecord> {
    const proposal = await this.proposalOf(recordId);
    const change = attributeChangeOf(proposal.subject);
    if (change === null) throw new NotProposedError(recordId, proposal.state);
    const records = await this.store.records(proposal.placeId);
    const changedSince = records.some(
      (record) => byNumber(record.recordId, recordId) > 0 && changedIt(record, change.attribute),
    );

    if (!changedSince) {
      await this.store.decide(recordId, {
        state: 'accepted',
        decidedBy: curator.curatorId,
        supersededBy: null,
      });
      await this.store.write(proposal.placeId, change.attribute, change.to, recordId);
      await this.fulfil(proposal.placeId, change.attribute, change.to, recordId, curator.curatorId);
      return (await this.store.record(recordId)) ?? proposal;
    }

    const holding = await this.holdingOf(proposal.placeId, change.attribute);
    const accepted = await this.store.add({
      placeId: proposal.placeId,
      subject: attributeSubject(change.attribute, holding.value, change.to),
      origin: proposal.origin,
      evidence: proposal.evidence,
      state: 'accepted',
      decidedBy: curator.curatorId,
      undoes: null,
      runId: proposal.runId,
    });
    await this.store.decide(recordId, {
      state: 'superseded',
      decidedBy: curator.curatorId,
      supersededBy: accepted.recordId,
    });
    await this.store.write(proposal.placeId, change.attribute, change.to, accepted.recordId);
    await this.fulfil(
      proposal.placeId,
      change.attribute,
      change.to,
      accepted.recordId,
      curator.curatorId,
    );
    return accepted;
  }

  /** A Curator rejects a Proposed Change; the value is not proposed again by its origin until that origin says another. */
  async reject(recordId: string, curator: CuratorAct): Promise<ChangeRecord> {
    const proposal = await this.proposalOf(recordId);
    await this.store.decide(recordId, {
      state: 'rejected',
      decidedBy: curator.curatorId,
      supersededBy: null,
    });
    return (await this.store.record(recordId)) ?? proposal;
  }

  /**
   * A Curator edits a Proposed Change and accepts the edit: the Curator's
   * value is a record of its own, accepted, and the value proposed is
   * recorded as rejected in favour of it — so its origin does not propose it
   * again until it says another.
   */
  async editAndAccept(
    recordId: string,
    value: AttributeValue,
    curator: CuratorAct,
  ): Promise<ChangeRecord> {
    const proposal = await this.proposalOf(recordId);
    const change = attributeChangeOf(proposal.subject);
    if (change === null) throw new NotProposedError(recordId, proposal.state);
    const edited = await this.edit(proposal.placeId, change.attribute, value, curator);
    // `edit` fulfilled the proposal if the Curator kept its value.
    const now = await this.store.record(recordId);
    if (now?.state === 'proposed') {
      await this.store.decide(recordId, {
        state: 'rejected',
        decidedBy: curator.curatorId,
        supersededBy: edited.recordId,
      });
    }
    return edited;
  }

  /**
   * Undoes a change of an attribute or of status (ADR-0031, point 5): a new
   * record, accepted, that restores the value before it. Refused when a later
   * record changed the same attribute.
   */
  async undo(recordId: string, curator: CuratorAct): Promise<ChangeRecord> {
    const undone = await this.store.record(recordId);
    if (undone === null) throw new ChangeRecordNotFoundError(recordId);
    const change = attributeChangeOf(undone.subject);
    if (change === null) throw new UndoRefusedError(recordId, 'not-a-change');
    if (undone.state !== 'applied' && undone.state !== 'accepted') {
      throw new UndoRefusedError(recordId, 'not-applied');
    }
    const records = await this.store.records(undone.placeId);
    const later = records.find(
      (record) => byNumber(record.recordId, recordId) > 0 && changedIt(record, change.attribute),
    );
    if (later !== undefined) {
      throw new UndoRefusedError(recordId, 'changed-since', later.recordId);
    }
    const record = await this.store.add({
      placeId: undone.placeId,
      subject: attributeSubject(change.attribute, change.to, change.from),
      origin: { kind: 'curator', curatorId: curator.curatorId },
      evidence: { kind: 'curator', note: curator.note ?? null },
      state: 'accepted',
      decidedBy: curator.curatorId,
      undoes: recordId,
      runId: null,
    });
    await this.store.write(undone.placeId, change.attribute, change.from, record.recordId);
    await this.fulfil(
      undone.placeId,
      change.attribute,
      change.from,
      record.recordId,
      curator.curatorId,
    );
    return record;
  }

  /**
   * A confirmation by an origin that read evidence (ADR-0031, point 7):
   * written, and the attribute's "last confirmed" renewed, only when the
   * origin's value is the current one. `null` when it is not.
   */
  async confirm(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    origin: ChangeOrigin,
    evidence: ChangeEvidence,
    runId: string | null = null,
  ): Promise<ChangeRecord | null> {
    const holding = await this.holdingOf(placeId, attribute);
    if (!sameValue(holding.value, value)) return null;
    const record = await this.store.add({
      placeId,
      subject: { kind: 'confirmed', attribute, value },
      origin,
      evidence,
      state: origin.kind === 'curator' ? 'accepted' : 'applied',
      decidedBy: origin.kind === 'curator' ? origin.curatorId : null,
      undoes: null,
      runId,
    });
    await this.store.confirm(placeId, attribute, record.recordId);
    return record;
  }

  /** What an origin said last of an attribute, in any state; `null` when it never spoke of it. */
  private lastSaid(
    records: readonly ChangeRecord[],
    attribute: string,
    originKey: string,
  ): { readonly said: AttributeValue } | null {
    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index];
      if (record === undefined || originKeyOf(record.origin) !== originKey) continue;
      const said = saidIn(record, attribute);
      if (said !== null) return said;
    }
    return null;
  }

  /** Supersedes the open Proposed Change of an origin on an attribute, by a newer record. */
  private async supersedeOpen(
    records: readonly ChangeRecord[],
    attribute: string,
    originKey: string,
    byRecordId: string,
  ): Promise<void> {
    for (const record of records) {
      if (record.state !== 'proposed' || originKeyOf(record.origin) !== originKey) continue;
      if (attributeChangeOf(record.subject)?.attribute !== attribute) continue;
      await this.store.decide(record.recordId, {
        state: 'superseded',
        decidedBy: null,
        supersededBy: byRecordId,
      });
    }
  }

  /** The open Proposed Changes that asked for the value an attribute now holds are fulfilled by the record that set it. */
  private async fulfil(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    byRecordId: string,
    curatorId: string | null,
  ): Promise<void> {
    for (const record of await this.store.records(placeId)) {
      if (record.state !== 'proposed' || record.recordId === byRecordId) continue;
      const change = attributeChangeOf(record.subject);
      if (change?.attribute !== attribute || !sameValue(change.to, value)) continue;
      await this.store.decide(record.recordId, {
        state: 'superseded',
        decidedBy: curatorId,
        supersededBy: byRecordId,
      });
    }
  }

  private async proposalOf(recordId: string): Promise<ChangeRecord> {
    const record = await this.store.record(recordId);
    if (record === null) throw new ChangeRecordNotFoundError(recordId);
    if (record.state !== 'proposed') throw new NotProposedError(recordId, record.state);
    return record;
  }

  private async holdingOf(placeId: string, attribute: string): Promise<AttributeHolding> {
    const holding = await this.store.holding(placeId, attribute);
    if (holding === null) throw new ChangedPlaceNotFoundError(placeId);
    return holding;
  }

  /**
   * A value a Curator enters from what a Freshness Check read (ADR-0031,
   * point 17): the hours a fragment of a website shows. The record keeps the
   * check's origin and evidence — the fragment is what it rests on — and is
   * accepted by the Curator as it is written, so that no Source changes the
   * value afterwards without a Curator. The value the Place holds already is
   * a confirmation. An open Proposed Change of the check for the attribute is
   * superseded by it, and those that asked for the same value are fulfilled.
   */
  async acceptRead(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    origin: ChangeOrigin,
    evidence: ChangeEvidence,
    curator: CuratorAct,
  ): Promise<ChangeRecord> {
    const holding = await this.holdingOf(placeId, attribute);
    const originKey = originKeyOf(origin);
    const records = await this.store.records(placeId);
    if (sameValue(holding.value, value)) {
      const confirmation = await this.store.add({
        placeId,
        subject: { kind: 'confirmed', attribute, value },
        origin,
        evidence,
        state: 'accepted',
        decidedBy: curator.curatorId,
        undoes: null,
        runId: null,
      });
      await this.store.confirm(placeId, attribute, confirmation.recordId);
      await this.supersedeOpen(records, attribute, originKey, confirmation.recordId);
      return confirmation;
    }
    const record = await this.store.add({
      placeId,
      subject: attributeSubject(attribute, holding.value, value),
      origin,
      evidence,
      state: 'accepted',
      decidedBy: curator.curatorId,
      undoes: null,
      runId: null,
    });
    await this.supersedeOpen(records, attribute, originKey, record.recordId);
    await this.store.write(placeId, attribute, value, record.recordId);
    await this.fulfil(placeId, attribute, value, record.recordId, curator.curatorId);
    return record;
  }
}

/**
 * The state of a Place from its records alone: the snapshot of its first
 * record, with the value of every record that changed an attribute and was
 * applied or accepted, in the order they were written. The property of
 * ADR-0027, point 11 is that this is the state the Place holds.
 */
export function stateFromRecords(records: readonly ChangeRecord[]): PlaceState {
  const state: Record<string, AttributeValue> = {};
  for (const record of records) {
    if (record.subject.kind === 'created') {
      for (const key of Object.keys(state)) Reflect.deleteProperty(state, key);
      Object.assign(state, record.subject.initial);
      continue;
    }
    const change = attributeChangeOf(record.subject);
    if (change === null) continue;
    if (record.state === 'applied' || record.state === 'accepted')
      state[change.attribute] = change.to;
  }
  return state;
}
