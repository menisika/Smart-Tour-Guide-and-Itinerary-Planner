import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { type JobLaunchRecord, jobLaunchSchema } from '@promenade/contracts';

import { Database, sql, UnitOfWork } from '../../platform/database/index.ts';
import type { JobStart } from './job-launcher.port.ts';
import { clippedFailure, type LaunchRecords } from './launch-records.ts';

interface LaunchRow {
  launch_id: string;
  idempotency_key: string;
  target: unknown;
  state: string;
  requested_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  exit_code: number | null;
  failure: string | null;
}

/** The launches in `platform.job_launch`, with the clock of the caller, never the database's. */
@Injectable()
export class SqlLaunchRecords implements LaunchRecords {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(UnitOfWork) private readonly unitOfWork: Pick<UnitOfWork, 'run'>,
  ) {}

  claim(
    start: JobStart,
    now: Date,
    windowSeconds: number,
  ): Promise<{ readonly launchId: string; readonly fresh: boolean }> {
    const since = new Date(now.getTime() - windowSeconds * 1000);
    return this.unitOfWork.run(async (tx) => {
      // Two claims of one key wait for each other here, until the first commits.
      await tx.query(
        sql`select pg_advisory_xact_lock(hashtextextended(${start.idempotencyKey}, 0))`,
      );
      const standing = await tx.query<{ launch_id: string }>(sql`
        select launch_id::text as launch_id
          from platform.job_launch
         where idempotency_key = ${start.idempotencyKey}
           and state <> 'launch-failed'
           and requested_at > ${since}
         order by requested_at desc
         limit 1
      `);
      const [found] = standing.rows;
      if (found !== undefined) return { launchId: found.launch_id, fresh: false };

      const launchId = randomUUID();
      await tx.query(sql`
        insert into platform.job_launch (launch_id, idempotency_key, target, requested_at)
        values (${launchId}, ${start.idempotencyKey}, ${JSON.stringify(start.target)}::jsonb, ${now})
      `);
      return { launchId, fresh: true };
    });
  }

  async launchFailed(launchId: string, failure: string, now: Date): Promise<void> {
    await this.database.query(sql`
      update platform.job_launch
         set state = 'launch-failed', failure = ${clippedFailure(failure)}, finished_at = ${now}
       where launch_id = ${launchId} and state = 'requested'
    `);
  }

  async started(launchId: string, now: Date): Promise<void> {
    await this.database.query(sql`
      update platform.job_launch
         set state = 'started', started_at = ${now}
       where launch_id = ${launchId} and state = 'requested'
    `);
  }

  async finished(launchId: string, exitCode: number, now: Date): Promise<void> {
    await this.database.query(sql`
      update platform.job_launch
         set state = ${exitCode === 0 ? 'succeeded' : 'failed'},
             exit_code = ${exitCode},
             started_at = coalesce(started_at, ${now}),
             finished_at = ${now}
       where launch_id = ${launchId} and state in ('requested', 'started')
    `);
  }

  async byId(launchId: string): Promise<JobLaunchRecord | null> {
    const found = await this.database.query<LaunchRow>(sql`
      select launch_id::text as launch_id, idempotency_key, target, state, requested_at,
             started_at, finished_at, exit_code, failure
        from platform.job_launch
       where launch_id = ${launchId}
    `);
    const [row] = found.rows;
    return row === undefined ? null : recordOf(row);
  }
}

function recordOf(row: LaunchRow): JobLaunchRecord {
  return jobLaunchSchema.parse({
    launchId: row.launch_id,
    target: row.target,
    idempotencyKey: row.idempotency_key,
    state: row.state,
    requestedAt: row.requested_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    finishedAt: row.finished_at?.toISOString() ?? null,
    exitCode: row.exit_code,
    failure: row.failure,
  });
}
