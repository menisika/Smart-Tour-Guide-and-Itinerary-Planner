import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DbosWorkflowStarter } from '../src/platform/workflows/dbos-workflow-starter.ts';
import { migrateWorkflowTables, type WorkflowStart } from '../src/platform/workflows/index.ts';
import {
  expectedOutputs,
  TEST_STEPS,
  TEST_TABLES,
  TEST_WORKFLOW,
} from '../src/platform/workflows/testing/five-step-workflow.ts';
import {
  defaultJobLauncherSettings,
  IdempotentJobLauncher,
} from '../src/ports/job-launcher/index.ts';
import { InMemoryLaunchRecords } from '../src/ports/job-launcher/testing/in-memory-launch-records.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * Durable workflows and the worker (S1.3-08; ADR-0012, points 1–4, 7, 8;
 * ADR-0027, point 7), against the Postgres of the compose environment: the
 * library's tables migrated as `migrate` migrates them, workflows enqueued
 * through the starter the API uses, and the worker's own drain run in
 * processes of its own (`testing/test-worker.ts`) that the harness kills.
 */
const testWorker = join(import.meta.dirname, '../src/platform/workflows/testing/test-worker.ts');

let scratch: ScratchDatabase;
let probe: Client;

/** Connections to the scratch database other than the probe's own. */
async function otherConnections(): Promise<number> {
  const found = await probe.query<{ n: string }>(
    `select count(*) as n from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid()`,
  );
  return Number(found.rows[0]?.n ?? 0);
}

/** Waits for the connections of processes that ended to be gone: at most three seconds. */
async function connectionsSettled(): Promise<number> {
  let count = await otherConnections();
  for (let attempt = 0; attempt < 30 && count > 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    count = await otherConnections();
  }
  return count;
}

interface RunningWorker {
  readonly child: ChildProcess;
  readonly lines: string[];
  /** Resolves with the first line that starts with `prefix`. */
  waitFor(prefix: string): Promise<string>;
  /** Resolves with the exit code, or the signal that ended it. */
  readonly ended: Promise<number | string>;
}

function startWorker(stop?: string): RunningWorker {
  const child = spawn(process.execPath, [testWorker], {
    env: {
      ...process.env,
      PROMENADE_TEST_DATABASE: scratch.url,
      ...(stop === undefined ? {} : { PROMENADE_TEST_STOP: stop }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines: string[] = [];
  const waiting: { prefix: string; resolve: (line: string) => void }[] = [];
  let partial = '';
  const read = (chunk: Buffer): void => {
    partial += chunk.toString('utf8');
    const complete = partial.split('\n');
    partial = complete.pop() ?? '';
    for (const line of complete) {
      lines.push(line);
      for (const one of waiting.filter((wait) => line.startsWith(wait.prefix))) {
        waiting.splice(waiting.indexOf(one), 1);
        one.resolve(line);
      }
    }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  const ended = new Promise<number | string>((resolve) => {
    child.once('exit', (code, signal) => {
      resolve(code ?? signal ?? 'unknown');
    });
  });
  return {
    child,
    lines,
    ended,
    waitFor: (prefix) =>
      new Promise((resolve, reject) => {
        const found = lines.find((line) => line.startsWith(prefix));
        if (found !== undefined) {
          resolve(found);
          return;
        }
        waiting.push({ prefix, resolve });
        void ended.then((how) => {
          reject(
            new Error(`The worker ended (${String(how)}) before "${prefix}":\n${lines.join('\n')}`),
          );
        });
      }),
  };
}

const startOf = (label: string): WorkflowStart => ({
  ...TEST_WORKFLOW,
  workflowId: label,
  input: { label },
});

function starterWith(executor: RecordingJobExecutor, now: Date): DbosWorkflowStarter {
  const launcher = new IdempotentJobLauncher(
    new InMemoryLaunchRecords(),
    executor,
    () => now.getTime(),
    defaultJobLauncherSettings,
  );
  return new DbosWorkflowStarter({ databaseUrl: scratch.url, launcher, now: () => now });
}

async function workflowState(workflowId: string): Promise<{
  readonly status: string | null;
  readonly steps: number;
}> {
  const status = await probe.query<{ status: string }>(
    'select status from workflows.workflow_status where workflow_uuid = $1',
    [workflowId],
  );
  const steps = await probe.query<{ n: string }>(
    'select count(*) as n from workflows.operation_outputs where workflow_uuid = $1',
    [workflowId],
  );
  return { status: status.rows[0]?.status ?? null, steps: Number(steps.rows[0]?.n ?? 0) };
}

async function outputsOf(label: string): Promise<readonly string[]> {
  const found = await probe.query<{ hash: string }>(
    'select hash from workflow_test.output where label = $1 order by step',
    [label],
  );
  return found.rows.map((row) => row.hash);
}

/** How many times each step was attempted, by step. */
async function attemptsOf(label: string): Promise<readonly number[]> {
  const found = await probe.query<{ step: number; n: string }>(
    'select step, count(*) as n from workflow_test.attempt where label = $1 group by step order by step',
    [label],
  );
  return Array.from({ length: TEST_STEPS }, (_unused, index) =>
    Number(found.rows.find((row) => row.step === index + 1)?.n ?? 0),
  );
}

beforeAll(async () => {
  scratch = await createScratchDatabase();
  await migrateWorkflowTables(scratch.url);
  // Applied twice, the library's migration changes nothing (ADR-0026, point 5).
  await migrateWorkflowTables(scratch.url);
  probe = new Client({ connectionString: scratch.url });
  await probe.connect();
  await probe.query(TEST_TABLES);
});

afterAll(async () => {
  await probe.end();
  await scratch.drop();
});

describe('durable workflows and the worker (S1.3-08)', () => {
  it('on an empty queue, a worker starts, finds nothing and exits with 0, leaving no connection behind', async () => {
    const worker = startWorker();

    expect(await worker.ended).toBe(0);
    expect(worker.lines.find((line) => line.startsWith('report '))).toBe(
      'report {"queues":["testing"],"succeeded":0,"failed":0,"stranded":0}',
    );
    // It exited, so it makes no query any more; and it left no connection open.
    expect(await connectionsSettled()).toBe(0);
  });

  it(
    'ten concurrent starts with one identifier enqueue one execution and launch one worker, which runs each step once; the starter keeps no connection',
    { timeout: 60_000 },
    async () => {
      const executor = new RecordingJobExecutor();
      const starter = starterWith(executor, new Date('2030-01-07T10:05:00Z'));

      const started = await Promise.all(
        Array.from({ length: 10 }, () => starter.enqueueAndStart([startOf('ten-at-once')])),
      );

      expect(new Set(started.flatMap((one) => one.workflowIds))).toEqual(new Set(['ten-at-once']));
      expect(started.filter((one) => one.launch.launched)).toHaveLength(1);
      expect(executor.started.map((one) => one.target)).toEqual([{ kind: 'worker' }]);
      expect(await workflowState('ten-at-once')).toEqual({ status: 'ENQUEUED', steps: 0 });
      // The API holds no connection to the queue once the start has returned.
      expect(await connectionsSettled()).toBe(0);

      const worker = startWorker();
      expect(await worker.ended).toBe(0);

      expect(await workflowState('ten-at-once')).toEqual({ status: 'SUCCESS', steps: TEST_STEPS });
      expect(await outputsOf('ten-at-once')).toEqual(expectedOutputs('ten-at-once'));
      expect(await attemptsOf('ten-at-once')).toEqual([1, 1, 1, 1, 1]);
      expect(await connectionsSettled()).toBe(0);
    },
  );

  it(
    'a worker killed at each of the five steps and started again finishes the workflow with no output duplicated or corrupted',
    { timeout: 180_000 },
    async () => {
      for (let step = 1; step <= TEST_STEPS; step += 1) {
        const label = `killed-at-${String(step)}`;
        const executor = new RecordingJobExecutor();
        await starterWith(executor, new Date(`2030-01-07T10:0${String(step)}:00Z`)).enqueueAndStart(
          [startOf(label)],
        );

        const killed = startWorker(`${label}:${String(step)}:kill`);
        await killed.waitFor(`stop ${label} ${String(step)}`);
        killed.child.kill('SIGKILL');
        expect(await killed.ended).toBe('SIGKILL');
        // Killed after the step wrote its output and before the library recorded the step.
        expect(await workflowState(label)).toEqual({ status: 'PENDING', steps: step - 1 });

        const again = startWorker();
        expect(await again.ended).toBe(0);

        expect(await workflowState(label)).toEqual({ status: 'SUCCESS', steps: TEST_STEPS });
        expect(await outputsOf(label)).toEqual(expectedOutputs(label));
        // The step it was killed in ran again; no other step did.
        expect(await attemptsOf(label)).toEqual(
          Array.from({ length: TEST_STEPS }, (_unused, index) => (index + 1 === step ? 2 : 1)),
        );
      }
      expect(await connectionsSettled()).toBe(0);
    },
  );

  it(
    'two workers started at once run one after the other: each step once, and the second drains what is left',
    { timeout: 60_000 },
    async () => {
      const executor = new RecordingJobExecutor();
      const starter = starterWith(executor, new Date('2030-01-07T11:00:00Z'));
      await starter.enqueueAndStart([startOf('overlap')]);

      const first = startWorker('overlap:3:hold');
      await first.waitFor('stop overlap 3');
      const second = startWorker();
      // Enqueued while the first is busy: the second, waiting for the first, runs it.
      await starter.enqueueAndStart([startOf('overlap-later')]);

      expect(await first.ended).toBe(0);
      expect(await second.ended).toBe(0);
      expect(await attemptsOf('overlap')).toEqual([1, 1, 1, 1, 1]);
      expect(await attemptsOf('overlap-later')).toEqual([1, 1, 1, 1, 1]);
      expect(await outputsOf('overlap')).toEqual(expectedOutputs('overlap'));
      expect(await outputsOf('overlap-later')).toEqual(expectedOutputs('overlap-later'));
      expect(await workflowState('overlap-later')).toEqual({
        status: 'SUCCESS',
        steps: TEST_STEPS,
      });
    },
  );
});
