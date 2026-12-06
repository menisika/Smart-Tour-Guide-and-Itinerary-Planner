import { Injectable } from '@nestjs/common';

import { sql, type Transaction } from '../../../platform/database/index.ts';

/** One stream of the journal of one device of one person: what a high-water mark is kept for. */
export interface StreamKey {
  readonly personId: string;
  readonly deviceId: string;
  readonly stream: string;
}

/**
 * The high-water marks of the journal: the table `journal.stream_mark`, one
 * row per person, device and stream (ADR-0017, point 2).
 */
@Injectable()
export class StreamMarks {
  /**
   * The number of the last entry of the stream applied, 0 before any, with
   * the row held until `tx` ends: a second batch of the same stream waits for
   * this one and then reads the mark it left.
   */
  async hold(tx: Transaction, key: StreamKey): Promise<number> {
    // "Unless it exists" is said in the statement: of two transactions that
    // insert the same stream at once, the second waits for the first and then
    // finds the row, which the next statement locks.
    await tx.query(sql`
      insert into journal.stream_mark (person_id, device_id, stream)
      values (${key.personId}, ${key.deviceId}, ${key.stream})
      on conflict (person_id, device_id, stream) do nothing`);
    const held = await tx.query<{ applied_through: string }>(sql`
      select applied_through
        from journal.stream_mark
       where person_id = ${key.personId} and device_id = ${key.deviceId} and stream = ${key.stream}
         for update`);
    // A `bigint` arrives as text; a sequence number is a safe integer by contract.
    return Number(held.rows[0]?.applied_through ?? 0);
  }

  /** Moves the mark of a stream held by {@link hold} in `tx` up to `appliedThrough`. */
  async advance(tx: Transaction, key: StreamKey, appliedThrough: number): Promise<void> {
    await tx.query(sql`
      update journal.stream_mark
         set applied_through = ${appliedThrough}, updated_at = now()
       where person_id = ${key.personId} and device_id = ${key.deviceId} and stream = ${key.stream}
         and applied_through < ${appliedThrough}`);
  }
}
