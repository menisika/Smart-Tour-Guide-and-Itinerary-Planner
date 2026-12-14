import type { JobLaunchRecord, JobStart } from './job-launcher.port.ts';

/**
 * The record of every launch (`platform.job_launch`): what makes the
 * {@link JobLauncher} idempotent per key in every environment, and where an
 * execution writes its own start and end.
 */
export interface LaunchRecords {
  /**
   * The launch a start stands for: the one with its key requested within
   * `windowSeconds` before `now` that did not fail to launch, or a new one,
   * `requested`, when there is none. Two claims of one key are serialised, so
   * that only one of them is fresh.
   */
  claim(
    start: JobStart,
    now: Date,
    windowSeconds: number,
  ): Promise<{ readonly launchId: string; readonly fresh: boolean }>;
  /** The execution could not be started: a later claim of the key launches again. */
  launchFailed(launchId: string, failure: string, now: Date): Promise<void>;
  /** The execution says it started. */
  started(launchId: string, now: Date): Promise<void>;
  /** The execution says it ended, with its exit status. */
  finished(launchId: string, exitCode: number, now: Date): Promise<void>;
  byId(launchId: string): Promise<JobLaunchRecord | null>;
}
export const LAUNCH_RECORDS = Symbol('LaunchRecords');

/** The longest failure a record keeps. */
export const MAX_FAILURE_LENGTH = 2000;

export function clippedFailure(failure: string): string {
  return failure.length <= MAX_FAILURE_LENGTH
    ? failure
    : `${failure.slice(0, MAX_FAILURE_LENGTH - 1)}…`;
}
