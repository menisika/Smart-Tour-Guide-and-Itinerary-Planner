import { createHash } from 'node:crypto';

import type { WorkflowStart } from './workflows.api.ts';

/**
 * Where the durable workflows keep their state, and under which names
 * (ADR-0012; ADR-0026, point 6). This file and `drain.ts` are plain
 * TypeScript with no decorator, so that a test can run the worker's own
 * code in a process of its own with Node.js alone.
 */

/**
 * The schema of the library's tables in the product database: the state of
 * every workflow, the stored result of every step, the queues. It belongs
 * to `platform/workflows` and no module reads it; the library creates and
 * migrates it itself (`DBOS.migrate`), at the version pinned in
 * `apps/api/package.json`, never by a migration of ours.
 */
export const WORKFLOWS_SCHEMA = 'workflows';

/** The application the workflows and queues are recorded under in that schema. */
export const WORKFLOWS_APPLICATION = 'promenade';

/**
 * The version of the workflows' code. The library runs a workflow only on a
 * worker of the version it was enqueued for, and a worker recovers only the
 * workflows of its own version — so a change to the steps of a workflow that
 * would replay wrongly over an execution begun on the old steps raises it,
 * and is released when no execution of the old version is left. It is
 * written here, not computed from the code, so that a rebuild that changes
 * nothing of the steps strands nothing.
 */
export const WORKFLOWS_VERSION = '1';

/**
 * Every worker records its executions under one executor: a worker started
 * after one was killed recovers what the killed one left running and
 * finishes it from its last completed step (ADR-0012, point 1). Two workers
 * never run at once — {@link WORKER_LOCK} — so one executor is never two.
 */
export const WORKER_EXECUTOR_ID = 'promenade-worker';

/**
 * The advisory lock a worker holds for its whole life, on a connection of
 * its own. A second worker started meanwhile waits for it and then drains
 * what is left, so that a workflow is never run by two processes at once
 * and nothing enqueued while the first was stopping is left behind.
 */
export const WORKER_LOCK = 4_202_612_080_801;

/** How many workflows of one module's queue one worker runs at once. */
export const QUEUE_CONCURRENCY = 4;

/** The queue of a module's workflows: the module's name. */
export function queueOf(module: string): string {
  return module;
}

/** The name a workflow is registered and enqueued under: `<module>.<workflow>`. */
export function workflowNameOf(definition: {
  readonly module: string;
  readonly workflow: string;
}): string {
  return `${definition.module}.${definition.workflow}`;
}

/**
 * The idempotency key of the worker's launch for a set of starts: the same
 * workflows started within the same minute launch one worker — ten
 * concurrent starts of one identifier are one launch —, other workflows get
 * a launch of their own, and the same workflows started again a minute later
 * get a worker again, which finds them done, or finishes what a killed
 * worker left.
 */
export function workerLaunchKey(starts: readonly WorkflowStart[], now: Date): string {
  const names = [...new Set(starts.map((start) => `${workflowNameOf(start)}/${start.workflowId}`))]
    .sort()
    .join('\n');
  const digest = createHash('sha256').update(names).digest('hex').slice(0, 16);
  return `workflows:${digest}@${now.toISOString().slice(0, 16)}`;
}
