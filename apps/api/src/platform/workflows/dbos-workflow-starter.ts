import { DBOSClient } from '@dbos-inc/dbos-sdk';

import type { JobLauncher } from '../../ports/job-launcher/index.ts';
import type { WorkflowStart, WorkflowStarter, WorkflowsStarted } from './workflows.api.ts';
import {
  queueOf,
  WORKFLOWS_APPLICATION,
  WORKFLOWS_SCHEMA,
  WORKFLOWS_VERSION,
  workerLaunchKey,
  workflowNameOf,
} from './workflows-settings.ts';

/** What enqueues: a client of the library, opened for one call. */
export interface WorkflowQueueClient {
  enqueue(start: WorkflowStart): Promise<string>;
  close(): Promise<void>;
}

/** A client of the library on the given connection, with a pool of one: an enqueue is one transaction. */
export async function libraryQueueClient(databaseUrl: string): Promise<WorkflowQueueClient> {
  const client = await DBOSClient.create({
    systemDatabaseUrl: databaseUrl,
    systemDatabaseSchemaName: WORKFLOWS_SCHEMA,
    systemDatabasePoolSize: 1,
    applicationName: WORKFLOWS_APPLICATION,
  });
  return {
    enqueue: async (start) => {
      const handle = await client.enqueue(
        {
          queueName: queueOf(start.module),
          workflowName: workflowNameOf(start),
          workflowID: start.workflowId,
          // An identifier used before is that execution, whatever its state (ADR-0012, point 2).
          workflowIDReusePolicy: 'return-existing',
          appVersion: WORKFLOWS_VERSION,
        },
        start.input,
      );
      return handle.workflowID;
    },
    close: () => client.destroy(),
  };
}

/** The starter was asked to start nothing, or in a process that launches no worker. */
export class WorkflowStartRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowStartRefusedError';
  }
}

/**
 * The {@link WorkflowStarter} of every environment (ADR-0012, points 2–4):
 * each start is enqueued on its module's queue under its identifier through
 * a client opened for the call — on the API's own connection, the pooler in
 * the cloud, one transaction per enqueue — and closed before the worker is
 * started, so that the caller holds no connection to the queue afterwards;
 * then the worker is launched through the `JobLauncher` port, under a key
 * that makes concurrent starts of the same workflows one launch.
 */
export class DbosWorkflowStarter implements WorkflowStarter {
  constructor(
    private readonly parts: {
      readonly databaseUrl: string;
      /** `null` in a process that launches no worker. */
      readonly launcher: JobLauncher | null;
      readonly now?: () => Date;
      readonly connect?: (databaseUrl: string) => Promise<WorkflowQueueClient>;
    },
  ) {}

  async enqueueAndStart(starts: readonly WorkflowStart[]): Promise<WorkflowsStarted> {
    if (starts.length === 0) throw new WorkflowStartRefusedError('Nothing to start.');
    const launcher = this.parts.launcher;
    if (launcher === null) {
      throw new WorkflowStartRefusedError(
        'This process launches no worker: workflows are started where the job launcher is.',
      );
    }
    const client = await (this.parts.connect ?? libraryQueueClient)(this.parts.databaseUrl);
    const workflowIds: string[] = [];
    try {
      for (const start of starts) workflowIds.push(await client.enqueue(start));
    } finally {
      await client.close();
    }
    const launch = await launcher.launch({
      target: { kind: 'worker' },
      idempotencyKey: workerLaunchKey(starts, (this.parts.now ?? (() => new Date()))()),
    });
    return { workflowIds, launch };
  }
}
