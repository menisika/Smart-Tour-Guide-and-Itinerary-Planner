import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { JOB_LAUNCHER, type JobLauncher } from '../../ports/job-launcher/index.ts';
import { DbosWorkflowStarter } from './dbos-workflow-starter.ts';
import { WorkflowRegistry } from './workflow-registry.ts';
import { WORKFLOW_STARTER } from './workflows.api.ts';

/**
 * Offers the durable workflows to the whole application (ADR-0012): the
 * {@link WorkflowRegistry} a module registers its workflows with, and the
 * `WorkflowStarter` that enqueues them and starts the worker. Building it
 * opens nothing: a client of the queue exists only for the length of a
 * start, and the library itself runs only in the worker (`worker.ts`).
 */
@Global()
@Module({
  providers: [
    WorkflowRegistry,
    {
      provide: WORKFLOW_STARTER,
      inject: [APP_CONFIG, { token: JOB_LAUNCHER, optional: true }],
      useFactory: (config: AppConfig, launcher: JobLauncher | undefined) =>
        new DbosWorkflowStarter({ databaseUrl: config.databaseUrl, launcher: launcher ?? null }),
    },
  ],
  exports: [WorkflowRegistry, WORKFLOW_STARTER],
})
export class WorkflowsModule {}
