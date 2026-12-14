import type { INestApplicationContext } from '@nestjs/common';

import {
  LAUNCH_ID_VARIABLE,
  LAUNCH_RECORDS,
  type LaunchRecords,
} from '../../ports/job-launcher/index.ts';

/**
 * Runs the work of an execution — the worker, a batch job — and records its
 * start and its end with its exit status under the launch its environment
 * names (`PROMENADE_LAUNCH_ID`), when one does: an execution the API launched
 * says itself how it ended, since the API never waits for it (ADR-0024,
 * rule 2). Started by hand — `docker compose run --rm job …` — it names none,
 * and nothing is recorded.
 *
 * A failure to record is logged and never fails the work.
 */
export async function asLaunched<Result>(
  app: INestApplicationContext,
  work: () => Promise<Result>,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<Result> {
  const launchId = environment[LAUNCH_ID_VARIABLE];
  if (launchId === undefined || launchId === '') return work();

  const records = app.get<LaunchRecords>(LAUNCH_RECORDS, { strict: false });
  await records.started(launchId, new Date()).catch(report);
  try {
    const result = await work();
    await records.finished(launchId, 0, new Date()).catch(report);
    return result;
  } catch (error) {
    await records.finished(launchId, 1, new Date()).catch(report);
    throw error;
  }
}

function report(error: unknown): void {
  console.error(`launch.record-failed: ${error instanceof Error ? error.message : String(error)}`);
}
