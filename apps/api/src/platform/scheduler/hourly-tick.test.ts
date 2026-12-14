import { describe, expect, it } from 'vitest';

import { IdempotentJobLauncher } from '../../ports/job-launcher/idempotent-job-launcher.ts';
import { FaultyJobExecutor } from '../../ports/job-launcher/testing/faulty-job-executor.ts';
import { InMemoryLaunchRecords } from '../../ports/job-launcher/testing/in-memory-launch-records.ts';
import { RecordingJobExecutor } from '../../ports/job-launcher/testing/recording-job-executor.ts';
import type { Database } from '../database/index.ts';
import type { SqlQuery } from '../database/sql.ts';
import { HourlyTick } from './hourly-tick.ts';
import { isDue, periodOf } from './periods.ts';
import { type DueRow, SchedulerRegistry } from './scheduler-registry.ts';
import { InMemoryTickStore } from './testing/in-memory-tick-store.ts';
import { SqlTickStore } from './tick-store.ts';

const at = (instant: string) => new Date(instant);

function tickWith(registry: SchedulerRegistry, clock: { now: number }) {
  const store = new InMemoryTickStore();
  const executions = new RecordingJobExecutor();
  const faulty = new FaultyJobExecutor(executions);
  const launcher = new IdempotentJobLauncher(new InMemoryLaunchRecords(), faulty, () => clock.now);
  return { tick: new HourlyTick(registry, store, launcher), store, executions, faulty };
}

describe('the periods of the tick', () => {
  it('tells the hour, the day, the ISO week and the month in UTC', () => {
    expect(periodOf('hourly', at('2030-01-07T10:59:59Z'))).toBe('2030-01-07T10');
    expect(periodOf('daily', at('2030-01-07T23:59:59Z'))).toBe('2030-01-07');
    // 6 January 2030 is a Sunday, 7 January a Monday.
    expect(periodOf('weekly', at('2030-01-06T23:00:00Z'))).not.toBe(
      periodOf('weekly', at('2030-01-07T00:00:00Z')),
    );
    expect(periodOf('weekly', at('2030-01-07T00:00:00Z'))).toBe(
      periodOf('weekly', at('2030-01-13T23:59:59Z')),
    );
    expect(periodOf('monthly', at('2030-01-31T23:00:00Z'))).toBe('2030-01');
  });

  it('a task is due when never dispatched, and once its period has turned', () => {
    expect(isDue('daily', null, at('2030-01-07T10:00:00Z'))).toBe(true);
    expect(isDue('daily', at('2030-01-07T00:10:00Z'), at('2030-01-07T23:10:00Z'))).toBe(false);
    expect(isDue('daily', at('2030-01-07T23:10:00Z'), at('2030-01-08T00:10:00Z'))).toBe(true);
    expect(isDue('monthly', at('2030-01-31T00:10:00Z'), at('2030-02-01T00:10:00Z'))).toBe(true);
  });
});

describe('the hourly tick (S1.3-07; ADR-0024, rule 3)', () => {
  it('runs a registered task once in its hour, however often it is called', async () => {
    const registry = new SchedulerRegistry();
    const runs: Date[] = [];
    registry.registerTask({
      taskId: 'test.task',
      every: 'hourly',
      work: {
        kind: 'in-request',
        run: (now) => {
          runs.push(now);
          return Promise.resolve();
        },
      },
    });
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { tick } = tickWith(registry, clock);

    const first = await tick.tick(new Date(clock.now));
    const again = await tick.tick(new Date(clock.now + 30 * 60 * 1000));

    expect(first).toEqual({
      hour: '2030-01-07T10:00:00.000Z',
      outcome: 'ticked',
      dispatched: [{ taskId: 'test.task', outcome: 'ran', launchId: null }],
    });
    expect(again).toEqual({
      hour: '2030-01-07T10:00:00.000Z',
      outcome: 'already-ticked',
      dispatched: [],
    });
    expect(runs).toHaveLength(1);
  });

  it('launches a daily job once a day, catches a missed day up once, and runs nothing between calls', async () => {
    const registry = new SchedulerRegistry();
    registry.registerTask({
      taskId: 'places.city-refresh',
      every: 'daily',
      work: { kind: 'job', target: { kind: 'job', name: 'city-refresh', args: [] } },
    });
    const clock = { now: Date.parse('2030-01-07T00:05:00Z') };
    const { tick, executions } = tickWith(registry, clock);

    const hours = ['2030-01-07T00:05:00Z', '2030-01-07T01:05:00Z', '2030-01-07T23:05:00Z'];
    for (const hour of hours) {
      clock.now = Date.parse(hour);
      await tick.tick(new Date(clock.now));
    }
    expect(executions.started).toHaveLength(1);

    // Two days with no tick at all: nothing ran in between, and the next tick catches up once.
    clock.now = Date.parse('2030-01-09T15:05:00Z');
    expect(executions.started).toHaveLength(1);
    const caughtUp = await tick.tick(new Date(clock.now));
    clock.now = Date.parse('2030-01-09T16:05:00Z');
    const after = await tick.tick(new Date(clock.now));

    expect(caughtUp.dispatched.map((one) => one.outcome)).toEqual(['launched']);
    expect(after.dispatched).toEqual([]);
    expect(executions.started.map((one) => one.target)).toEqual([
      { kind: 'job', name: 'city-refresh', args: [] },
      { kind: 'job', name: 'city-refresh', args: [] },
    ]);
  });

  it('records a launch that failed, and the next tick launches it rather than losing it', async () => {
    const registry = new SchedulerRegistry();
    registry.registerTask({
      taskId: 'places.city-refresh',
      every: 'daily',
      work: { kind: 'job', target: { kind: 'job', name: 'city-refresh', args: [] } },
    });
    const clock = { now: Date.parse('2030-01-07T00:05:00Z') };
    const { tick, executions, faulty, store } = tickWith(registry, clock);
    faulty.inject({ kind: 'fail' });

    const failed = await tick.tick(new Date(clock.now));
    expect(failed.dispatched).toEqual([
      { taskId: 'places.city-refresh', outcome: 'launch-failed', launchId: null },
    ]);
    expect(store.states.get('places.city-refresh')).toMatchObject({
      lastDispatchedAt: null,
      failure: expect.stringMatching(/refused/) as unknown,
    });
    expect(executions.started).toHaveLength(0);

    clock.now = Date.parse('2030-01-07T01:05:00Z');
    const retried = await tick.tick(new Date(clock.now));

    expect(retried.dispatched.map((one) => one.outcome)).toEqual(['launched']);
    expect(executions.started).toHaveLength(1);
  });

  it('a task that throws stays due and does not stop the others', async () => {
    const registry = new SchedulerRegistry();
    let attempts = 0;
    registry.registerTask({
      taskId: 'test.failing',
      every: 'hourly',
      work: {
        kind: 'in-request',
        run: () => {
          attempts += 1;
          return attempts === 1 ? Promise.reject(new Error('down')) : Promise.resolve();
        },
      },
    });
    registry.registerTask({
      taskId: 'test.other',
      every: 'hourly',
      work: { kind: 'in-request', run: () => Promise.resolve() },
    });
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { tick } = tickWith(registry, clock);

    const first = await tick.tick(new Date(clock.now));
    clock.now = Date.parse('2030-01-07T11:00:05Z');
    const second = await tick.tick(new Date(clock.now));

    expect(first.dispatched.map((one) => `${one.taskId} ${one.outcome}`)).toEqual([
      'test.failing failed',
      'test.other ran',
    ]);
    expect(second.dispatched.map((one) => one.outcome)).toEqual(['ran', 'ran']);
  });

  it('launches the due rows of a table, and tells the table what became of each', async () => {
    const registry = new SchedulerRegistry();
    const told: string[] = [];
    const rows: DueRow[] = [
      { rowId: 'map', target: { kind: 'job', name: 'freshness-check', args: ['map'] } },
      { rowId: 'wikidata', target: { kind: 'job', name: 'freshness-check', args: ['wikidata'] } },
    ];
    registry.registerTable({
      tableId: 'places.freshness-check',
      due: () => Promise.resolve(rows),
      launched: (rowId, launch) => {
        told.push(`${rowId} launched ${String(launch.launched)}`);
        return Promise.resolve();
      },
      launchFailed: (rowId) => {
        told.push(`${rowId} failed`);
        return Promise.resolve();
      },
    });
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { tick, executions, faulty } = tickWith(registry, clock);
    faulty.inject({ kind: 'fail' });

    const report = await tick.tick(new Date(clock.now));

    expect(report.dispatched.map((one) => `${one.taskId} ${one.outcome}`)).toEqual([
      'places.freshness-check:map launch-failed',
      'places.freshness-check:wikidata launched',
    ]);
    expect(told).toEqual(['map failed', 'wikidata launched true']);
    expect(executions.started.map((one) => one.target)).toEqual([rows[1]?.target]);
  });

  it('on an idle system issues only the statements that find due work', async () => {
    const statements: string[] = [];
    const database = {
      query: (query: SqlQuery) => {
        statements.push(query.text.replace(/\s+/g, ' ').trim());
        return Promise.resolve(
          query.text.includes('insert into platform.hourly_tick')
            ? { rows: [], rowCount: 1 }
            : {
                rows: [
                  {
                    task_id: 'places.city-refresh',
                    last_dispatched_at: at('2030-01-07T00:05:00Z'),
                  },
                ],
                rowCount: 1,
              },
        );
      },
    };
    const registry = new SchedulerRegistry();
    registry.registerTask({
      taskId: 'places.city-refresh',
      every: 'daily',
      work: { kind: 'job', target: { kind: 'job', name: 'city-refresh', args: [] } },
    });
    let tableAsked = 0;
    registry.registerTable({
      tableId: 'places.freshness-check',
      due: () => {
        tableAsked += 1;
        return Promise.resolve([]);
      },
      launched: () => Promise.reject(new Error('nothing is due')),
      launchFailed: () => Promise.reject(new Error('nothing is due')),
    });
    const executions = new RecordingJobExecutor();
    const tick = new HourlyTick(
      registry,
      new SqlTickStore(database as unknown as Pick<Database, 'query'>),
      new IdempotentJobLauncher(new InMemoryLaunchRecords(), executions, () => 0),
    );

    const report = await tick.tick(at('2030-01-07T15:00:05Z'));

    expect(report.dispatched).toEqual([]);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^insert into platform\.hourly_tick/);
    expect(statements[1]).toMatch(
      /^select task_id, last_dispatched_at from platform\.scheduled_task$/,
    );
    expect(tableAsked).toBe(1);
    expect(executions.started).toEqual([]);
  });

  it('refuses a task or a table registered twice', () => {
    const registry = new SchedulerRegistry();
    registry.registerTask({
      taskId: 'test.task',
      every: 'hourly',
      work: { kind: 'in-request', run: () => Promise.resolve() },
    });

    expect(() => {
      registry.registerTable({
        tableId: 'test.task',
        due: () => Promise.resolve([]),
        launched: () => Promise.resolve(),
        launchFailed: () => Promise.resolve(),
      });
    }).toThrow(/twice/);
  });

  it('launches over the API the worker and the jobs registered for it, and no other', () => {
    const registry = new SchedulerRegistry();
    registry.allowLaunch('environment-report');

    expect(registry.launches({ kind: 'worker' })).toBe(true);
    expect(registry.launches({ kind: 'job', name: 'environment-report', args: [] })).toBe(true);
    expect(registry.launches({ kind: 'job', name: 'grant-roles', args: ['someone'] })).toBe(false);
  });
});
