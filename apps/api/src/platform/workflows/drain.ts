import { DBOS } from '@dbos-inc/dbos-sdk';
import { Client } from 'pg';

import type { WorkflowDefinition, WorkflowJson, WorkflowSteps } from './workflows.api.ts';
import {
  QUEUE_CONCURRENCY,
  queueOf,
  WORKER_EXECUTOR_ID,
  WORKER_LOCK,
  WORKFLOWS_APPLICATION,
  WORKFLOWS_SCHEMA,
  WORKFLOWS_VERSION,
  workflowNameOf,
} from './workflows-settings.ts';

/**
 * Creates the library's tables in their schema, or brings them to the
 * version pinned, and changes nothing when they are there (ADR-0026,
 * point 6). The `migrate` entry point calls it after the migrations of the
 * modules, so that the API finds the queues before any worker ran.
 */
export async function migrateWorkflowTables(databaseUrl: string): Promise<void> {
  await DBOS.migrate(databaseUrl, { schemaName: WORKFLOWS_SCHEMA });
}

/** How the worker drains the queues. */
export interface DrainOptions {
  /** The direct connection (ADR-0012, point 4): the library holds sessions that a pooler in transaction mode would break. */
  readonly databaseUrl: string;
  /** The workflows of every module, as the registry holds them. */
  readonly definitions: readonly WorkflowDefinition[];
  /** Where a line of what happened goes. */
  readonly log?: (line: string) => void;
  /** The pause between two looks at the queues while there is work. */
  readonly pollMs?: number;
}

/** What one drain did. */
export interface DrainReport {
  /** The queues it drained: one per module that defines a workflow. */
  readonly queues: readonly string[];
  /** The executions that ran here to their end, by how they ended. */
  readonly succeeded: number;
  readonly failed: number;
  /**
   * Executions left waiting that this worker cannot run: of a workflow no
   * module defines any more, or enqueued for another version of the code.
   */
  readonly stranded: number;
}

const WAITING_STATUSES = new Set(['ENQUEUED', 'PENDING', 'DELAYED']);

/** The steps of an execution, each run once by the library and its result stored. */
const librarySteps: WorkflowSteps = {
  run: <Result extends WorkflowJson>(name: string, work: () => Promise<Result>) =>
    DBOS.runStep(work, { name }),
};

function pause(ms: number): Promise<void> {
  // The worker is a job that is running for its work; it never waits for work to arrive.
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The worker's work (ADR-0012, points 1–4, 7; ADR-0003, point 2): launch the
 * library on the direct connection with every workflow the modules define,
 * let it recover what a killed worker left and dequeue what is waiting, run
 * until no execution of a module's queue is waiting, running or delayed,
 * then shut the library down and return. Nothing is left open: a worker
 * that returned holds no connection and makes no query.
 *
 * One worker at a time: the lock of {@link WORKER_LOCK} is held on a
 * connection of its own for the whole drain. A worker started while another
 * runs waits for it, then drains what is left — what was enqueued while the
 * first stopped, or nothing.
 */
export async function runWorkflows(options: DrainOptions): Promise<DrainReport> {
  const log = options.log ?? (() => undefined);
  const pollMs = options.pollMs ?? 500;
  const queues = [...new Set(options.definitions.map((one) => queueOf(one.module)))].sort();
  const names = options.definitions.map(workflowNameOf);
  if (new Set(names).size !== names.length) {
    throw new Error(`A workflow is defined twice: ${names.join(', ')}.`);
  }

  const lock = new Client({
    connectionString: options.databaseUrl,
    application_name: 'promenade-worker-lock',
  });
  await lock.connect();
  // The library's registries and connections are released however the drain ends.
  let started = false;
  try {
    await lock.query('select pg_advisory_lock($1::bigint)', [WORKER_LOCK]);
    if (queues.length === 0) {
      log('workflows.none: no module defines a workflow; nothing to drain');
      return { queues, succeeded: 0, failed: 0, stranded: 0 };
    }

    started = true;
    for (const definition of options.definitions) {
      const run = (input: WorkflowJson): Promise<void> => definition.run(input, librarySteps);
      DBOS.registerWorkflow(run, { name: workflowNameOf(definition) });
    }
    DBOS.setConfig({
      name: WORKFLOWS_APPLICATION,
      systemDatabaseUrl: options.databaseUrl,
      systemDatabaseSchemaName: WORKFLOWS_SCHEMA,
      applicationVersion: WORKFLOWS_VERSION,
      executorID: WORKER_EXECUTOR_ID,
      listenQueues: queues,
      logLevel: 'warn',
    });
    await DBOS.launch();
    for (const queue of queues) {
      await DBOS.registerQueue(queue, {
        workerConcurrency: QUEUE_CONCURRENCY,
        minPollingIntervalMs: pollMs,
        onConflict: 'always_update',
      });
    }

    const seen = new Set<string>();
    for (;;) {
      const waiting = await DBOS.listQueuedWorkflows({
        queueName: queues,
        workflowName: names,
        applicationVersion: WORKFLOWS_VERSION,
      });
      const left = waiting.filter((one) => WAITING_STATUSES.has(one.status));
      for (const one of left) seen.add(one.workflowID);
      if (left.length === 0) break;
      await pause(pollMs);
    }

    let succeeded = 0;
    let failed = 0;
    for (const workflowId of seen) {
      const status = await DBOS.getWorkflowStatus(workflowId);
      if (status?.status === 'SUCCESS') succeeded += 1;
      else failed += 1;
    }
    const stranded = (await DBOS.listQueuedWorkflows({ queueName: queues })).filter(
      (one) => !names.includes(one.workflowName) || one.applicationVersion !== WORKFLOWS_VERSION,
    ).length;
    if (stranded > 0) {
      log(
        `workflows.stranded: ${String(stranded)} executions wait for a workflow or a version this worker does not run`,
      );
    }
    log(
      `workflows.drained queues=${queues.join(',')}: ${String(succeeded)} succeeded, ${String(failed)} failed`,
    );
    return { queues, succeeded, failed, stranded };
  } finally {
    if (started) await DBOS.shutdown({ deregister: true });
    await lock.query('select pg_advisory_unlock($1::bigint)', [WORKER_LOCK]).catch(() => undefined);
    await lock.end();
  }
}
