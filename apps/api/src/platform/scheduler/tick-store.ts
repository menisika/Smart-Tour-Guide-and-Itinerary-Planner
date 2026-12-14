import { Inject, Injectable } from '@nestjs/common';

import { Database, sql } from '../database/index.ts';

/** What the tick keeps of a task registered at an interval. */
export interface TaskState {
  readonly lastDispatchedAt: Date | null;
}

/** What the tick reads and writes of its own: its hours, and the state of the tasks at an interval. */
export interface TickStore {
  /** Claims the hour; `false` when it had its tick already. */
  claimHour(hour: Date, now: Date): Promise<boolean>;
  /** The state of every task the tick has dispatched or failed to, by task. */
  taskStates(): Promise<ReadonlyMap<string, TaskState>>;
  dispatched(taskId: string, launchId: string | null, now: Date): Promise<void>;
  failed(taskId: string, failure: string, now: Date): Promise<void>;
}
export const TICK_STORE = Symbol('TickStore');

/** `platform.hourly_tick` and `platform.scheduled_task`. */
@Injectable()
export class SqlTickStore implements TickStore {
  constructor(@Inject(Database) private readonly database: Pick<Database, 'query'>) {}

  async claimHour(hour: Date, now: Date): Promise<boolean> {
    const claimed = await this.database.query(sql`
      insert into platform.hourly_tick (hour_start, ticked_at)
      values (${hour}, ${now})
      on conflict (hour_start) do nothing
    `);
    return claimed.rowCount > 0;
  }

  async taskStates(): Promise<ReadonlyMap<string, TaskState>> {
    const found = await this.database.query<{
      task_id: string;
      last_dispatched_at: Date | null;
    }>(sql`select task_id, last_dispatched_at from platform.scheduled_task`);
    return new Map(
      found.rows.map((row) => [row.task_id, { lastDispatchedAt: row.last_dispatched_at }]),
    );
  }

  async dispatched(taskId: string, launchId: string | null, now: Date): Promise<void> {
    await this.database.query(sql`
      insert into platform.scheduled_task (task_id, last_dispatched_at, last_launch_id)
      values (${taskId}, ${now}, ${launchId})
      on conflict (task_id) do update
        set last_dispatched_at = excluded.last_dispatched_at,
            last_launch_id = excluded.last_launch_id
    `);
  }

  async failed(taskId: string, failure: string, now: Date): Promise<void> {
    const clipped = failure.length <= 2000 ? failure : failure.slice(0, 2000);
    await this.database.query(sql`
      insert into platform.scheduled_task (task_id, last_failure_at, last_failure)
      values (${taskId}, ${now}, ${clipped})
      on conflict (task_id) do update
        set last_failure_at = excluded.last_failure_at,
            last_failure = excluded.last_failure
    `);
  }
}
