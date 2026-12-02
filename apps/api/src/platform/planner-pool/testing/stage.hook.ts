/**
 * Test only, thread side: what a staged thread does with a request before the
 * real thread of the pool plans it. `staged.worker.ts` imports this file
 * first, so its listener runs first.
 */
import { parentPort, workerData } from 'node:worker_threads';

import { BEGUN, FAIL, FAIL_BY_EXITING, FAIL_BY_THROWING, FAIL_NOT, HOLD } from './stage-cells.ts';

const cells = workerData as Int32Array;

parentPort?.addEventListener('message', (event) => {
  Atomics.add(cells, BEGUN, 1);

  // A deliberately long plan: the thread computes, and yields to nothing,
  // until the test lets go.
  while (Atomics.load(cells, HOLD) === 1);

  // One request takes the failure; the others pass.
  const failure = Atomics.exchange(cells, FAIL, FAIL_NOT);
  if (failure === FAIL_BY_EXITING) process.exit(3);
  if (failure === FAIL_BY_THROWING) {
    // The request never reaches the planner: the thread fails with it in hand.
    event.stopImmediatePropagation();
    throw new Error('A staged thread failed on purpose.');
  }
});
