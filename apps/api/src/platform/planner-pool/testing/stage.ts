/**
 * Test only: a pool whose threads can be held on a request for as long as a
 * test needs — a deliberately long plan — and told to fail. Behind the stage
 * runs the real thread of the pool, so what is planned is planned for real.
 *
 * The test and the threads share a few whole numbers of memory
 * (`stage-cells.ts`); nothing here sleeps or guesses a duration.
 */
import { setTimeout as pause } from 'node:timers/promises';

import { plannerWorker, type WorkerSource } from '../planner-pool.ts';
import { BEGUN, CELLS, FAIL, FAIL_BY_EXITING, FAIL_BY_THROWING, HOLD } from './stage-cells.ts';

export interface Stage {
  /** Give this to the pool in place of its own thread. */
  readonly source: WorkerSource;
  /** From now on a thread that takes a request computes without planning it. */
  hold(): void;
  /** Lets every held thread plan its request. */
  release(): void;
  /** How many requests the threads have taken so far. */
  begun(): number;
  /** Resolves once the threads have taken `count` requests. */
  whenBegun(count: number): Promise<void>;
  /** The next request to leave the hold takes its thread down. */
  failNext(how: 'throw' | 'exit'): void;
}

export function stagedWorker(): Stage {
  const cells = new Int32Array(new SharedArrayBuffer(CELLS * Int32Array.BYTES_PER_ELEMENT));

  return {
    source: {
      ...plannerWorker,
      url: new URL('./staged.worker.ts', import.meta.url),
      workerData: cells,
    },
    hold: () => {
      Atomics.store(cells, HOLD, 1);
    },
    release: () => {
      Atomics.store(cells, HOLD, 0);
    },
    begun: () => Atomics.load(cells, BEGUN),
    whenBegun: async (count) => {
      while (Atomics.load(cells, BEGUN) < count) await pause(1);
    },
    failNext: (how) => {
      Atomics.store(cells, FAIL, how === 'throw' ? FAIL_BY_THROWING : FAIL_BY_EXITING);
    },
  };
}
