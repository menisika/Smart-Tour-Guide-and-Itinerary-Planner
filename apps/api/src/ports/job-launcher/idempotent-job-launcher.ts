import { Logger } from '@nestjs/common';

import {
  type JobExecutor,
  type JobLaunch,
  type JobLauncher,
  JobLaunchError,
  type JobLaunchRecord,
  type JobStart,
} from './job-launcher.port.ts';
import type { LaunchRecords } from './launch-records.ts';

/** How long a start with one key stands, and how long an execution may take to start. */
export interface JobLauncherSettings {
  /** Within this many seconds of a launch, a start with its key launches nothing (ADR-0024, rule 3). */
  readonly windowSeconds: number;
  /** An execution that has not started after this many milliseconds is a launch that failed. */
  readonly startTimeoutMs: number;
}
export const JOB_LAUNCHER_SETTINGS = Symbol('JobLauncherSettings');

/**
 * An hour: the tick names its launches by the hour, so a start is never told
 * apart from one of the same hour; and thirty seconds for a process or a
 * platform's job to start, which is what a tick may wait.
 */
export const defaultJobLauncherSettings: JobLauncherSettings = {
  windowSeconds: 3600,
  startTimeoutMs: 30_000,
};

/** The time the launcher reads, in milliseconds since the epoch: asked on a start, never on a timer. */
export type LauncherClock = () => number;
export const JOB_LAUNCHER_CLOCK = Symbol('JobLauncherClock');

/**
 * The {@link JobLauncher} of every environment: a start is first recorded
 * under its key — or found recorded within the window, and then starts
 * nothing — and only then is the execution asked of the environment's
 * {@link JobExecutor}. A start the executor refuses, or that does not start
 * in time, is recorded as `launch-failed` and rejected, so that whoever asked
 * — the tick — leaves its task due and tries again.
 */
export class IdempotentJobLauncher implements JobLauncher {
  private readonly logger = new Logger('JobLauncher');

  constructor(
    private readonly records: LaunchRecords,
    private readonly executor: JobExecutor,
    private readonly clock: LauncherClock,
    private readonly settings: JobLauncherSettings = defaultJobLauncherSettings,
  ) {}

  async launch(start: JobStart): Promise<JobLaunch> {
    const claimed = await this.records.claim(
      start,
      new Date(this.clock()),
      this.settings.windowSeconds,
    );
    if (!claimed.fresh) return { launchId: claimed.launchId, launched: false };

    try {
      await this.started(
        this.executor.execute({ launchId: claimed.launchId, target: start.target }),
      );
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      this.logger.warn(`job-launcher.launch-failed key=${start.idempotencyKey}: ${failure}`);
      await this.records.launchFailed(claimed.launchId, failure, new Date(this.clock()));
      throw error instanceof JobLaunchError
        ? error
        : new JobLaunchError(`The execution could not be started: ${failure}`, { cause: error });
    }
    return { launchId: claimed.launchId, launched: true };
  }

  launchOf(launchId: string): Promise<JobLaunchRecord | null> {
    return this.records.byId(launchId);
  }

  /** The start, bounded: an executor that does not answer is a launch that failed, not a tick that hangs. */
  private async started(starting: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(
          new JobLaunchError(
            `The execution did not start within ${String(this.settings.startTimeoutMs)} ms.`,
          ),
        );
      }, this.settings.startTimeoutMs);
    });
    try {
      await Promise.race([starting, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }
}
