/**
 * Test only: the journal intake over memory. A unit of work keeps a copy of
 * everything and puts it back when its work throws, as a rolled-back
 * transaction leaves the database; the high-water marks, the records of
 * persons and what the handlers of a test apply are all kept in it.
 */
import type { Transaction } from '../../../../platform/database/index.ts';
import type { IdentityApi } from '../../../identity/index.ts';
import type { StreamKey, StreamMarks } from '../stream-marks.ts';

export interface MemoryState {
  /** The high-water marks, by `person device stream`. */
  marks: Record<string, number>;
  /** The persons recorded, in the order they were. */
  persons: string[];
  /** What the handlers of a test applied, in the order they applied it. */
  applied: string[];
}

const keyOf = (key: StreamKey) => `${key.personId} ${key.deviceId} ${key.stream}`;

export class MemoryJournal {
  state: MemoryState = { marks: {}, persons: [], applied: [] };
  /** Units of work run, committed or not. */
  units = 0;
  private open: Transaction | null = null;

  readonly unitOfWork = {
    run: async <Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> => {
      if (this.open !== null) return work(this.open);
      this.units += 1;
      const before = structuredClone(this.state);
      const tx = { afterCommit: () => undefined } as unknown as Transaction;
      this.open = tx;
      try {
        return await work(tx);
      } catch (error) {
        this.state = before;
        throw error;
      } finally {
        this.open = null;
      }
    },
  };

  readonly marks: Pick<StreamMarks, 'hold' | 'advance'> = {
    hold: (tx, key) => {
      this.inUnit(tx);
      return Promise.resolve(this.state.marks[keyOf(key)] ?? 0);
    },
    advance: (tx, key, appliedThrough) => {
      this.inUnit(tx);
      const held = this.state.marks[keyOf(key)] ?? 0;
      if (appliedThrough > held) this.state.marks[keyOf(key)] = appliedThrough;
      return Promise.resolve();
    },
  };

  readonly identity: IdentityApi = {
    ensurePerson: (tx, personId) => {
      this.inUnit(tx);
      if (!this.state.persons.includes(personId)) this.state.persons.push(personId);
      return Promise.resolve();
    },
  };

  /** The mark of a stream, 0 before any entry of it was applied. */
  markOf(personId: string, deviceId: string, stream: string): number {
    return this.state.marks[keyOf({ personId, deviceId, stream })] ?? 0;
  }

  /** Records what a handler applied, in the unit of work of `tx`. */
  record(tx: Transaction, applied: string): void {
    this.inUnit(tx);
    this.state.applied.push(applied);
  }

  private inUnit(tx: Transaction): void {
    if (tx !== this.open) throw new Error('Written outside the unit of work of the stream.');
  }
}
