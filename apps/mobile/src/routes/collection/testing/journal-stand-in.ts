import type {
  AppendJournalEntry,
  JournalEnvelope,
  JournalEntryDraft,
  JournalSqlDatabase,
} from '@promenade/contracts';

/**
 * Writes an entry to the tables of migration 3 as the contract of
 * `AppendJournalEntry` says: the next sequence number of its stream, kept in
 * the same transaction as the caller's rows. The journal's own code is the
 * other lane's; this is what a test of saved Routes needs of it.
 */
export const appendToJournalTables: AppendJournalEntry = async (
  database: JournalSqlDatabase,
  draft: JournalEntryDraft,
): Promise<JournalEnvelope> => {
  const device = await database.getFirstAsync<{ device_id: string }>(
    'SELECT device_id FROM journal_device WHERE id = 1',
    [],
  );
  if (device === null) throw new Error('the journal has no device identifier');
  const last = await database.getFirstAsync<{ last_sequence: number }>(
    'SELECT last_sequence FROM journal_stream WHERE stream = ?',
    [draft.stream],
  );
  const sequence = (last?.last_sequence ?? 0) + 1;
  await database.runAsync(
    `INSERT INTO journal_stream (stream, last_sequence) VALUES (?, ?)
     ON CONFLICT (stream) DO UPDATE SET last_sequence = excluded.last_sequence`,
    [draft.stream, sequence],
  );
  await database.runAsync(
    `INSERT INTO journal_entry (stream, sequence, device_id, entry_type, entry_version, outing_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      draft.stream,
      sequence,
      device.device_id,
      draft.type,
      draft.version,
      draft.outingId,
      JSON.stringify(draft.payload),
    ],
  );
  return {
    deviceId: device.device_id,
    stream: draft.stream,
    sequence,
    outingId: draft.outingId,
    type: draft.type,
    version: draft.version,
    payload: draft.payload,
  };
};
