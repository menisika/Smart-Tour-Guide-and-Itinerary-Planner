import type { JobLaunchRecord, JobTarget } from '@promenade/contracts';

export type { JobLaunchRecord, JobTarget } from '@promenade/contracts';

/**
 * The worker and the batch jobs are entry points of the API's image
 * (ADR-0003, points 2 and 3). The API starts one through this port and never
 * waits for it to end (ADR-0024, rule 2): a launch resolves once the
 * execution has started, and the execution records its own end under its
 * launch (`job.ts`, `worker.ts`).
 *
 * Two layers:
 *
 * - {@link JobLauncher}, what the rest of the API uses: a start names its
 *   target and an idempotency key, and two starts with one key within a short
 *   window launch one execution. `IdempotentJobLauncher` keeps that promise
 *   for every environment, by a record of each launch in `platform.job_launch`.
 * - {@link JobExecutor}, the adapter beneath it, one per environment: locally
 *   a child process of the API's container that runs the same image's entry
 *   point (`local-job-executor.adapter.ts`); in the cloud an execution of a
 *   Cloud Run job, written with its stand-in in S2.0-11.
 */

/** A start of the worker or of a job. */
export interface JobStart {
  readonly target: JobTarget;
  /**
   * What tells two starts to be one: a second start with the key within the
   * window gets the first launch and starts nothing. A task of the hourly
   * tick uses its name and the hour; a Curator's start the check and the minute.
   */
  readonly idempotencyKey: string;
}

/** What a start gave. */
export interface JobLaunch {
  readonly launchId: string;
  /** `false` when an earlier start with the same key within the window stands: no second execution. */
  readonly launched: boolean;
}

export interface JobLauncher {
  /**
   * Records the launch and starts its execution; resolves once it has
   * started. Rejects with a {@link JobLaunchError} when it could not be
   * started — the launch is then recorded as `launch-failed`, and a start
   * with the same key may try again.
   */
  launch(start: JobStart): Promise<JobLaunch>;
  /** A launch as it stands now; `null` when there is none with this identifier. */
  launchOf(launchId: string): Promise<JobLaunchRecord | null>;
}
export const JOB_LAUNCHER = Symbol('JobLauncher');

/** One execution to start. */
export interface JobExecution {
  /** The launch it is of: the execution records its start and its end under it. */
  readonly launchId: string;
  readonly target: JobTarget;
}

/** Starts executions in one environment. */
export interface JobExecutor {
  /** Resolves once the execution has started, never when it ends; rejects with a {@link JobLaunchError}. */
  execute(execution: JobExecution): Promise<void>;
}
export const JOB_EXECUTOR = Symbol('JobExecutor');

/** The execution could not be started: the platform was down, refused, or did not answer in time. */
export class JobLaunchError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'JobLaunchError';
  }
}

/** The command line of a target after the executable: `worker`, or `job <name> [args]`. */
export function commandOf(target: JobTarget): readonly string[] {
  return target.kind === 'worker' ? ['worker'] : ['job', target.name, ...target.args];
}

/**
 * The variable an execution finds its launch in. The entry point records the
 * start and the end of the execution under it.
 */
export const LAUNCH_ID_VARIABLE = 'PROMENADE_LAUNCH_ID';
