import { type JobExecution, type JobExecutor, JobLaunchError } from '../job-launcher.port.ts';

/** What the double does to a start instead of passing it on. */
export type JobLaunchFault =
  /** Reject with a `JobLaunchError`, as when the platform refuses or is down. */
  | { readonly kind: 'fail' }
  /** Never answer: the launcher's deadline is what ends the start. */
  | { readonly kind: 'time-out' };

/**
 * A fault-injecting double of the `JobExecutor` (ADR-0027, point 6): it wraps
 * another executor — usually a {@link RecordingJobExecutor} — and can be told
 * to fail or to never answer, for the next starts or until cleared.
 *
 * ```ts
 * const executor = new FaultyJobExecutor(new RecordingJobExecutor());
 * executor.inject({ kind: 'fail' });          // the next start fails
 * executor.inject({ kind: 'time-out' }, Infinity);
 * ```
 */
export class FaultyJobExecutor implements JobExecutor {
  private readonly planted: { fault: JobLaunchFault; remaining: number }[] = [];
  /** Every start asked of the double, let through or not. */
  readonly calls: JobExecution[] = [];

  constructor(private readonly inner: JobExecutor) {}

  /** Applies `fault` to the next `times` starts (once by default). */
  inject(fault: JobLaunchFault, times = 1): void {
    this.planted.push({ fault, remaining: times });
  }

  clear(): void {
    this.planted.length = 0;
  }

  execute(execution: JobExecution): Promise<void> {
    this.calls.push(execution);
    const planted = this.planted[0];
    if (planted === undefined) return this.inner.execute(execution);
    planted.remaining -= 1;
    if (planted.remaining <= 0) this.planted.shift();
    if (planted.fault.kind === 'fail') {
      return Promise.reject(new JobLaunchError('The platform refused to start the execution.'));
    }
    return new Promise<void>(() => undefined);
  }
}
