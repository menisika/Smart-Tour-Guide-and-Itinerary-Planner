import type { JobExecution, JobExecutor } from '../job-launcher.port.ts';

/**
 * An executor that starts nothing and keeps what it was asked to start — or,
 * given `run`, runs the execution in the test's own process, not awaited by
 * the start, as a child process would run: the start resolves at once, and
 * {@link settled} waits for what was run.
 */
export class RecordingJobExecutor implements JobExecutor {
  readonly started: JobExecution[] = [];
  private readonly running: Promise<unknown>[] = [];

  constructor(private readonly run?: (execution: JobExecution) => Promise<unknown>) {}

  execute(execution: JobExecution): Promise<void> {
    this.started.push(execution);
    if (this.run !== undefined) {
      // Kept, so that a failure is seen by whoever waits for it, and nothing is left unhandled.
      this.running.push(this.run(execution).catch((error: unknown) => error));
    }
    return Promise.resolve();
  }

  /** What each execution run so far ended with: `undefined`, or what it threw. */
  async settled(): Promise<readonly unknown[]> {
    return Promise.all(this.running);
  }
}
