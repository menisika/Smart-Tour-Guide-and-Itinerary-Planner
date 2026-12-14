import { randomUUID } from 'node:crypto';

import type { JobLaunchRecord, JobStart } from '../job-launcher.port.ts';
import { clippedFailure, type LaunchRecords } from '../launch-records.ts';

/** The records of launches in memory, keeping the promises of `SqlLaunchRecords`. */
export class InMemoryLaunchRecords implements LaunchRecords {
  readonly launches = new Map<string, JobLaunchRecord>();
  /** Claims run one after another, as the lock of the database makes them. */
  private queue: Promise<unknown> = Promise.resolve();

  claim(
    start: JobStart,
    now: Date,
    windowSeconds: number,
  ): Promise<{ readonly launchId: string; readonly fresh: boolean }> {
    const claimed = this.queue.then(() => {
      const since = now.getTime() - windowSeconds * 1000;
      const standing = [...this.launches.values()]
        .filter(
          (launch) =>
            launch.idempotencyKey === start.idempotencyKey &&
            launch.state !== 'launch-failed' &&
            Date.parse(launch.requestedAt) > since,
        )
        .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt))[0];
      if (standing !== undefined) return { launchId: standing.launchId, fresh: false };

      const launchId = randomUUID();
      this.launches.set(launchId, {
        launchId,
        target: start.target,
        idempotencyKey: start.idempotencyKey,
        state: 'requested',
        requestedAt: now.toISOString(),
        startedAt: null,
        finishedAt: null,
        exitCode: null,
        failure: null,
      });
      return { launchId, fresh: true };
    });
    this.queue = claimed;
    return claimed;
  }

  launchFailed(launchId: string, failure: string, now: Date): Promise<void> {
    this.change(launchId, ['requested'], {
      state: 'launch-failed',
      failure: clippedFailure(failure),
      finishedAt: now.toISOString(),
    });
    return Promise.resolve();
  }

  started(launchId: string, now: Date): Promise<void> {
    this.change(launchId, ['requested'], { state: 'started', startedAt: now.toISOString() });
    return Promise.resolve();
  }

  finished(launchId: string, exitCode: number, now: Date): Promise<void> {
    const launch = this.launches.get(launchId);
    this.change(launchId, ['requested', 'started'], {
      state: exitCode === 0 ? 'succeeded' : 'failed',
      exitCode,
      startedAt: launch?.startedAt ?? now.toISOString(),
      finishedAt: now.toISOString(),
    });
    return Promise.resolve();
  }

  byId(launchId: string): Promise<JobLaunchRecord | null> {
    return Promise.resolve(this.launches.get(launchId) ?? null);
  }

  private change(
    launchId: string,
    from: readonly JobLaunchRecord['state'][],
    to: Partial<JobLaunchRecord>,
  ): void {
    const launch = this.launches.get(launchId);
    if (launch === undefined || !from.includes(launch.state)) return;
    this.launches.set(launchId, { ...launch, ...to });
  }
}
