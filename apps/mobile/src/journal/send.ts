import {
  MAX_JOURNAL_BATCH_ENTRIES,
  type JournalBatch,
  type JournalEnvelope,
  type JournalSendReport,
  type JournalSqlDatabase,
  type SendJournal,
} from '@promenade/contracts';

interface EntryRow {
  stream: string;
  sequence: number;
  device_id: string;
  entry_type: string;
  entry_version: number;
  outing_id: string | null;
  payload: string;
}

function toEnvelope(row: EntryRow): JournalEnvelope {
  return {
    deviceId: row.device_id,
    stream: row.stream,
    sequence: row.sequence,
    type: row.entry_type,
    version: row.entry_version,
    outingId: row.outing_id,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
  };
}

async function countEntries(database: JournalSqlDatabase): Promise<number> {
  const row = await database.getFirstAsync<{ total: number }>(
    'SELECT COUNT(*) AS total FROM journal_entry',
    [],
  );
  return row?.total ?? 0;
}

/**
 * One pass of the sender (`SendJournal` of `@promenade/contracts`).
 *
 * An acknowledgement that moves nothing — it removes no entry and names no
 * refusal, as one that arrives late or from a batch long gone — ends the pass
 * as `unreachable`: resending the same batch at once would only ask the same
 * question again, and the caller will try later.
 */
export const sendJournal: SendJournal = async (input) => {
  const { database, transport, mayContinue } = input;
  const size = input.batchSize ?? MAX_JOURNAL_BATCH_ENTRIES;
  if (!Number.isInteger(size) || size < 1 || size > MAX_JOURNAL_BATCH_ENTRIES) {
    throw new RangeError(`batchSize must be a whole number from 1 to ${MAX_JOURNAL_BATCH_ENTRIES}`);
  }

  const held = new Map<string, { sequence: number; code: string }>();
  let batches = 0;
  let removed = 0;

  const finish = async (
    outcome: JournalSendReport['outcome'],
    refusal: JournalSendReport['refusal'] = null,
  ): Promise<JournalSendReport> => ({
    outcome,
    batches,
    removed,
    remaining: await countEntries(database),
    held: [...held].map(([stream, { sequence, code }]) => ({ stream, sequence, code })),
    refusal,
  });

  for (;;) {
    const entries = await nextUnheldBatch(database, held, size);
    if (entries.length === 0)
      return finish((await countEntries(database)) === 0 ? 'empty' : 'held');
    if (mayContinue !== undefined && !mayContinue()) return finish('stopped');

    const batch: JournalBatch = { entries };
    batches += 1;
    const answer = await transport(batch);

    if (answer.kind === 'unreachable') return finish('unreachable');
    if (answer.kind === 'refused') {
      return finish('refused', {
        code: answer.code,
        retryAfterSeconds: answer.retryAfterSeconds,
      });
    }

    const sent = new Set(entries.map((entry) => entry.stream));
    const progress = { made: false };
    await database.withTransactionAsync(async () => {
      for (const item of answer.acknowledgement.streams) {
        if (!sent.has(item.stream)) continue;
        const result = await database.runAsync(
          'DELETE FROM journal_entry WHERE stream = ? AND sequence <= ?',
          [item.stream, item.appliedThrough],
        );
        const count = changesOf(result);
        removed += count;
        if (count > 0) progress.made = true;

        if (item.refused !== null) {
          await database.runAsync(
            'UPDATE journal_entry SET refused_code = ? WHERE stream = ? AND sequence = ?',
            [item.refused.code, item.stream, item.refused.sequence],
          );
          held.set(item.stream, { sequence: item.refused.sequence, code: item.refused.code });
          progress.made = true;
        }
      }
    });

    if (!progress.made) return finish('unreachable');
  }
};

/**
 * The oldest entries of each stream, the streams taking turns so that a long
 * one does not keep a short one waiting; a stream a refusal holds is left out.
 * Within a stream the sequence numbers ascend.
 */
async function nextUnheldBatch(
  database: JournalSqlDatabase,
  held: ReadonlyMap<string, unknown>,
  size: number,
): Promise<JournalEnvelope[]> {
  const streams = [...held.keys()];
  const exclusion =
    streams.length === 0 ? '' : `WHERE stream NOT IN (${streams.map(() => '?').join(', ')})`;
  const rows = await database.getAllAsync<EntryRow>(
    `SELECT stream, sequence, device_id, entry_type, entry_version, outing_id, payload FROM (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY stream ORDER BY sequence) AS turn
       FROM journal_entry ${exclusion}
     ) ORDER BY turn, stream LIMIT ?`,
    [...streams, size],
  );
  return rows.map(toEnvelope);
}

/** The number of rows a statement changed, as `expo-sqlite` and `node:sqlite` name it. */
function changesOf(result: unknown): number {
  if (typeof result === 'object' && result !== null) {
    const record = result as { changes?: unknown };
    if (typeof record.changes === 'number') return record.changes;
    if (typeof record.changes === 'bigint') return Number(record.changes);
  }
  return 0;
}
