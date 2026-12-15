import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { APP_CONFIG, type AppConfig } from './platform/config/app-config.ts';
import { asLaunched } from './platform/scheduler/index.ts';
import { runWorkflows, WorkflowRegistry } from './platform/workflows/index.ts';
import { WorkerModule } from './worker.module.ts';

/**
 * The worker (ADR-0003, point 2; ADR-0012, points 1–4): started explicitly —
 * by the API through the `JobLauncher` port after it enqueued a workflow, or
 * by hand —, it launches the library of durable workflows on the direct
 * connection with every workflow the modules registered, finishes what a
 * killed worker left, drains the queues, shuts the library down and exits.
 * It never waits for work: on an empty queue it starts, finds nothing and
 * exits with 0.
 */
export async function runWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const logger = new Logger('Worker');

  try {
    await asLaunched(app, async () => {
      const config = app.get<AppConfig>(APP_CONFIG);
      const registry = app.get(WorkflowRegistry);
      await runWorkflows({
        databaseUrl: config.databaseUrlDirect,
        definitions: registry.definitions(),
        log: (line) => {
          logger.log(line);
        },
      });
    });
  } finally {
    await app.close();
  }
}
