import {
  readJournalEntry,
  type AppendJournalEntry,
  type JournalEnvelope,
} from '@promenade/contracts';

/** A draft that no server would accept: it is not written, and nothing of the caller's rows should be. */
export class JournalEntryRefusedError extends Error {
  readonly code: string;

  constructor(code: string, type: string) {
    super(`The journal does not take an entry of type ${type}: ${code}.`);
    this.name = 'JournalEntryRefusedError';
    this.code = code;
  }
}

/**
 * Writes one entry at the end of its stream and returns it as it will travel.
 *
 * It opens no transaction: called inside the caller's `withTransactionAsync`,
 * the entry and the caller's rows are written together or not at all. A draft
 * of a known type whose payload does not match its schema — a coordinate, for
 * one — is refused here, so that it never waits in the journal for a server to
 * stop its stream at it. A type this build does not know is written as it is.
 */
export const appendJournalEntry: AppendJournalEntry = async (database, draft) => {
  const reading = readJournalEntry(draft);
  if (!reading.ok && reading.code === 'journal.entry-invalid') {
    throw new JournalEntryRefusedError(reading.code, draft.type);
  }

  const device = await database.getFirstAsync<{ device_id: string }>(
    'SELECT device_id FROM journal_device WHERE id = 1',
    [],
  );
  if (device === null) throw new Error('The journal has no device identifier: migrate first.');

  await database.runAsync(
    `INSERT INTO journal_stream (stream, last_sequence) VALUES (?, 1)
     ON CONFLICT (stream) DO UPDATE SET last_sequence = last_sequence + 1`,
    [draft.stream],
  );
  const stream = await database.getFirstAsync<{ last_sequence: number }>(
    'SELECT last_sequence FROM journal_stream WHERE stream = ?',
    [draft.stream],
  );
  if (stream === null) throw new Error('The stream of the journal was not written.');

  const envelope: JournalEnvelope = {
    deviceId: device.device_id,
    stream: draft.stream,
    sequence: stream.last_sequence,
    type: draft.type,
    version: draft.version,
    outingId: draft.outingId,
    payload: { ...draft.payload },
  };

  await database.runAsync(
    `INSERT INTO journal_entry
       (stream, sequence, device_id, entry_type, entry_version, outing_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      envelope.stream,
      envelope.sequence,
      envelope.deviceId,
      envelope.type,
      envelope.version,
      envelope.outingId,
      JSON.stringify(envelope.payload),
    ],
  );

  return envelope;
};
