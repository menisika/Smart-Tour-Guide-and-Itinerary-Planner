import { Inject, Injectable } from '@nestjs/common';
import {
  type JournalAcknowledgement,
  type JournalBatch,
  type JournalEntryType,
  type JournalEnvelope,
  type JournalStreamAcknowledgement,
  type KnownJournalEntry,
  readJournalEntry,
} from '@promenade/contracts';

import { type Transaction, UnitOfWork } from '../../../platform/database/index.ts';
import { IDENTITY_API, type IdentityApi } from '../../identity/index.ts';
import type {
  JournalApi,
  JournalEntryContext,
  JournalEntryHandler,
  JournalEntryOutcome,
} from '../journal.api.ts';
import { type StreamKey, StreamMarks } from './stream-marks.ts';

/** A handler as the intake keeps it, whatever the type it owns. */
type AnyHandler = (
  tx: Transaction,
  entry: KnownJournalEntry,
  context: JournalEntryContext,
) => Promise<JournalEntryOutcome>;

/**
 * The journal intake (ADR-0017, point 2; `OUT-16`, `NFR-9`).
 *
 * The entries of a batch are taken stream by stream, in the order their
 * streams first appear. For each stream one unit of work holds the stream's
 * high-water mark, applies in order every entry above it, advances the mark
 * to the last one applied and commits: an entry is applied exactly when the
 * mark moves past it, so a batch sent again, or an acknowledgement that never
 * arrived, changes nothing the second time.
 *
 * An entry that cannot be applied stops its stream there and is named in the
 * acknowledgement, with its code; the entries before it are committed, the
 * later ones wait in the device's journal, and the other streams go on:
 *
 * - a type with no handler — one the server does not know, or one whose
 *   handler a later step builds — `journal.entry-kind-unhandled`;
 * - a version of a known type the server does not know —
 *   `journal.entry-version-unknown`;
 * - a payload its schema refuses, such as one with a field that can hold a
 *   coordinate — `journal.entry-invalid`;
 * - an entry the owning module refuses — the module's own code.
 *
 * Every entry is a remembered action (ADR-0019, point 1): the record of the
 * person is made in the unit of work of the first entry the intake applies.
 */
@Injectable()
export class JournalIntake implements JournalApi {
  private readonly handlers = new Map<JournalEntryType, AnyHandler>();

  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly marks: StreamMarks,
    @Inject(IDENTITY_API) private readonly identity: IdentityApi,
  ) {}

  registerHandler<Type extends JournalEntryType>(
    type: Type,
    handler: JournalEntryHandler<Type>,
  ): void {
    if (this.handlers.has(type)) {
      throw new Error(`The entries of the type ${type} already have a handler.`);
    }
    this.handlers.set(type, handler as AnyHandler);
  }

  /** The types that have a handler, in the order they were registered. */
  handledTypes(): readonly JournalEntryType[] {
    return [...this.handlers.keys()];
  }

  /**
   * Applies a batch of one device for the person of its token and says where
   * each of its streams stands. A batch is valid by `journalBatchSchema`: one
   * device, sequence numbers ascending within each stream.
   */
  async accept(personId: string, batch: JournalBatch): Promise<JournalAcknowledgement> {
    const streams = new Map<string, JournalEnvelope[]>();
    for (const entry of batch.entries) {
      const entries = streams.get(entry.stream);
      if (entries === undefined) streams.set(entry.stream, [entry]);
      else entries.push(entry);
    }

    const acknowledged: JournalStreamAcknowledgement[] = [];
    for (const [stream, entries] of streams) {
      const deviceId = entries[0]?.deviceId ?? '';
      acknowledged.push(await this.applyStream({ personId, deviceId, stream }, entries));
    }
    return { streams: acknowledged };
  }

  private applyStream(
    key: StreamKey,
    entries: readonly JournalEnvelope[],
  ): Promise<JournalStreamAcknowledgement> {
    return this.unitOfWork.run(async (tx) => {
      const before = await this.marks.hold(tx, key);
      let appliedThrough = before;
      let refused: JournalStreamAcknowledgement['refused'] = null;
      let remembered = false;

      for (const envelope of entries) {
        if (envelope.sequence <= appliedThrough) continue;

        const outcome = await this.apply(tx, key, envelope);
        if (!outcome.applied) {
          refused = { sequence: envelope.sequence, code: outcome.code };
          break;
        }
        if (!remembered) {
          await this.identity.ensurePerson(tx, key.personId);
          remembered = true;
        }
        appliedThrough = envelope.sequence;
      }

      if (appliedThrough > before) await this.marks.advance(tx, key, appliedThrough);
      return { stream: key.stream, appliedThrough, refused };
    });
  }

  private apply(
    tx: Transaction,
    key: StreamKey,
    envelope: JournalEnvelope,
  ): Promise<JournalEntryOutcome> {
    const reading = readJournalEntry(envelope);
    if (!reading.ok) return Promise.resolve({ applied: false, code: reading.code });

    const handler = this.handlers.get(reading.entry.type);
    if (handler === undefined) {
      return Promise.resolve({ applied: false, code: 'journal.entry-kind-unhandled' });
    }
    return handler(tx, reading.entry, {
      personId: key.personId,
      deviceId: key.deviceId,
      stream: key.stream,
      sequence: envelope.sequence,
      outingId: envelope.outingId,
    });
  }
}
