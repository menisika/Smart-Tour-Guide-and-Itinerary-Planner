import { Injectable } from '@nestjs/common';
import type { JobTarget } from '@promenade/contracts';

import type { JobLaunch } from '../../ports/job-launcher/index.ts';

/** How often a task registered with the tick is due: once in each period, in UTC. */
export type Every = 'hourly' | 'daily' | 'weekly' | 'monthly';

/**
 * A task due once in each period: run inside the tick's request — it must be
 * short, and done when the request ends (ADR-0024, rule 2) — or a job the
 * tick launches through the `JobLauncher` port and does not wait for.
 */
export interface ScheduledTask {
  /** `<module>.<what>`: `places.city-refresh`. */
  readonly taskId: string;
  readonly every: Every;
  readonly work:
    | { readonly kind: 'in-request'; run(now: Date): Promise<void> }
    | { readonly kind: 'job'; readonly target: JobTarget };
}

/** A row of a table of tasks that is due: what to launch for it. */
export interface DueRow {
  readonly rowId: string;
  readonly target: JobTarget;
}

/**
 * A table of tasks a module keeps, each row with its own next run — the
 * Freshness Checks of ADR-0031, point 15. The tick asks the module which
 * rows are due, in one statement, launches each, and tells the module what
 * became of it; the module moves the row's next run.
 */
export interface ScheduledTable {
  /** `<module>.<table>`: `places.freshness-check`. */
  readonly tableId: string;
  /** The rows due at `now`. One statement: it runs at every tick. */
  due(now: Date): Promise<readonly DueRow[]>;
  /** The row's job was launched — or a launch with its key stood already. */
  launched(rowId: string, launch: JobLaunch, now: Date): Promise<void>;
  /** The row's job could not be launched: it stays due, for the next tick. */
  launchFailed(rowId: string, failure: string, now: Date): Promise<void>;
}

/** A task or a table is registered twice. */
export class DuplicateScheduledTaskError extends Error {
  constructor(id: string) {
    super(`"${id}" is registered with the tick twice.`);
    this.name = 'DuplicateScheduledTaskError';
  }
}

/**
 * What the hourly tick dispatches (ADR-0024, rule 3): a module registers its
 * tasks and its tables of tasks here when it starts (`onModuleInit`), and the
 * jobs the API may launch for whoever operates it. Nothing here runs by
 * itself: the tick reads the registry when it is called, and only then.
 */
@Injectable()
export class SchedulerRegistry {
  private readonly taskList: ScheduledTask[] = [];
  private readonly tableList: ScheduledTable[] = [];
  /** The jobs the API launches on request, by name; the worker always. */
  private readonly launchable = new Set<string>();

  registerTask(task: ScheduledTask): void {
    this.refuseTwice(task.taskId);
    this.taskList.push(task);
    if (task.work.kind === 'job' && task.work.target.kind === 'job') {
      this.launchable.add(task.work.target.name);
    }
  }

  registerTable(table: ScheduledTable): void {
    this.refuseTwice(table.tableId);
    this.tableList.push(table);
  }

  /** A job the API may launch when it is asked to, by whoever holds the scheduler's credential. */
  allowLaunch(jobName: string): void {
    this.launchable.add(jobName);
  }

  tasks(): readonly ScheduledTask[] {
    return this.taskList;
  }

  tables(): readonly ScheduledTable[] {
    return this.tableList;
  }

  /** Whether the API launches this target when it is asked to. */
  launches(target: JobTarget): boolean {
    return target.kind === 'worker' || this.launchable.has(target.name);
  }

  private refuseTwice(id: string): void {
    if (
      this.taskList.some((task) => task.taskId === id) ||
      this.tableList.some((table) => table.tableId === id)
    ) {
      throw new DuplicateScheduledTaskError(id);
    }
  }
}
