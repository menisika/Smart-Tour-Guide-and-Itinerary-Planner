import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TickDispatch, TickReport } from '@promenade/contracts';

import { JOB_LAUNCHER, type JobLauncher } from '../../ports/job-launcher/index.ts';
import { hourOf, isDue } from './periods.ts';
import { SchedulerRegistry } from './scheduler-registry.ts';
import { type TaskState, TICK_STORE, type TickStore } from './tick-store.ts';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The tick of the hour (ADR-0024, rule 3): the one endpoint the platform's
 * one scheduler job calls once an hour, which dispatches whatever is due.
 *
 * 1. **The hour is claimed first** (`platform.hourly_tick`): a call repeated
 *    or late within the hour does nothing at all, and says so.
 * 2. **Each task registered at an interval** that is due — never dispatched,
 *    or its period turned since — runs in the request, or has its job
 *    launched through the `JobLauncher` port under a key of the task and the
 *    hour; the tick never waits for a job. An hour that was missed is caught
 *    up by the next tick, once: a task is due by its own period, not by the
 *    number of ticks.
 * 3. **Each table of tasks** names its rows that are due, and each row's job
 *    is launched the same way; the module moves the row's next run.
 *
 * A launch that fails, or a task that throws, is recorded and stays due: the
 * next tick tries it again, and the others of this tick go on. On an idle
 * system a tick sends one statement to claim its hour, one to read the state
 * of the tasks, and one per table to find its rows due — and nothing else.
 */
@Injectable()
export class HourlyTick {
  private readonly logger = new Logger('HourlyTick');

  constructor(
    @Inject(SchedulerRegistry) private readonly registry: SchedulerRegistry,
    @Inject(TICK_STORE) private readonly store: TickStore,
    @Inject(JOB_LAUNCHER) private readonly launcher: JobLauncher,
  ) {}

  async tick(now: Date): Promise<TickReport> {
    const hour = hourOf(now);
    const hourText = hour.toISOString();
    if (!(await this.store.claimHour(hour, now))) {
      this.logger.log(`tick.already-ticked hour=${hourText}`);
      return { hour: hourText, outcome: 'already-ticked', dispatched: [] };
    }

    const dispatched: TickDispatch[] = [];
    const tasks = this.registry.tasks();
    const states: ReadonlyMap<string, TaskState> =
      tasks.length === 0 ? new Map() : await this.store.taskStates();
    for (const task of tasks) {
      if (!isDue(task.every, states.get(task.taskId)?.lastDispatchedAt ?? null, now)) continue;
      try {
        if (task.work.kind === 'in-request') {
          await task.work.run(now);
          await this.store.dispatched(task.taskId, null, now);
          dispatched.push({ taskId: task.taskId, outcome: 'ran', launchId: null });
        } else {
          const launch = await this.launcher.launch({
            target: task.work.target,
            idempotencyKey: `${task.taskId}@${hourText}`,
          });
          await this.store.dispatched(task.taskId, launch.launchId, now);
          dispatched.push({ taskId: task.taskId, outcome: 'launched', launchId: launch.launchId });
        }
      } catch (error) {
        await this.store.failed(task.taskId, messageOf(error), now);
        dispatched.push({
          taskId: task.taskId,
          outcome: task.work.kind === 'in-request' ? 'failed' : 'launch-failed',
          launchId: null,
        });
      }
    }

    for (const table of this.registry.tables()) {
      for (const row of await table.due(now)) {
        const taskId = `${table.tableId}:${row.rowId}`;
        try {
          const launch = await this.launcher.launch({
            target: row.target,
            idempotencyKey: `${taskId}@${hourText}`,
          });
          await table.launched(row.rowId, launch, now);
          dispatched.push({ taskId, outcome: 'launched', launchId: launch.launchId });
        } catch (error) {
          await table.launchFailed(row.rowId, messageOf(error), now);
          dispatched.push({ taskId, outcome: 'launch-failed', launchId: null });
        }
      }
    }

    this.logger.log(
      `tick.ticked hour=${hourText} ${
        dispatched.length === 0
          ? 'nothing was due'
          : dispatched.map((one) => `${one.taskId}=${one.outcome}`).join(' ')
      }`,
    );
    return { hour: hourText, outcome: 'ticked', dispatched };
  }
}
