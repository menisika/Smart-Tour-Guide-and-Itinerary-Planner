import { describe, expect, it } from 'vitest';

import {
  defaultJobLauncherSettings,
  IdempotentJobLauncher,
  type JobExecutor,
  type JobLauncher,
} from '../../ports/job-launcher/index.ts';
import { FaultyJobExecutor } from '../../ports/job-launcher/testing/faulty-job-executor.ts';
import { InMemoryLaunchRecords } from '../../ports/job-launcher/testing/in-memory-launch-records.ts';
import { RecordingJobExecutor } from '../../ports/job-launcher/testing/recording-job-executor.ts';
import {
  DbosWorkflowStarter,
  WorkflowStartRefusedError,
  type WorkflowQueueClient,
} from './dbos-workflow-starter.ts';
import { DuplicateWorkflowError, WorkflowRegistry } from './workflow-registry.ts';
import type { WorkflowDefinition, WorkflowStart } from './workflows.api.ts';
import { workerLaunchKey } from './workflows-settings.ts';

const start = (workflowId: string, workflow = 'website-check'): WorkflowStart => ({
  module: 'places',
  workflow,
  workflowId,
  input: { workflowId },
});

const definition = (module: string, workflow: string): WorkflowDefinition => ({
  module,
  workflow,
  run: () => Promise.resolve(),
});

/** A client of the queue that keeps what happened, in order. */
function recordingClient(events: string[], failOn?: string): () => Promise<WorkflowQueueClient> {
  return () => {
    events.push('open');
    return Promise.resolve({
      enqueue: (one) => {
        events.push(`enqueue ${one.workflowId}`);
        return one.workflowId === failOn
          ? Promise.reject(new Error('the queue refused'))
          : Promise.resolve(one.workflowId);
      },
      close: () => {
        events.push('close');
        return Promise.resolve();
      },
    });
  };
}

function launcherOver(executor: JobExecutor, events?: string[]) {
  const launcher = new IdempotentJobLauncher(
    new InMemoryLaunchRecords(),
    executor,
    () => Date.parse('2030-01-07T10:05:00Z'),
    defaultJobLauncherSettings,
  );
  const recorded: JobLauncher = {
    launch: (one) => {
      events?.push(`launch ${one.idempotencyKey}`);
      return launcher.launch(one);
    },
    launchOf: (launchId) => launcher.launchOf(launchId),
  };
  return recorded;
}

describe('the key of the worker launched for a start (ADR-0012, point 2)', () => {
  const now = new Date('2030-01-07T10:05:42Z');

  it('is one for the same workflows within a minute, whatever their order', () => {
    expect(workerLaunchKey([start('a'), start('b')], now)).toBe(
      workerLaunchKey([start('b'), start('a'), start('a')], new Date('2030-01-07T10:05:01Z')),
    );
    expect(workerLaunchKey([start('a')], now)).toMatch(/^workflows:[0-9a-f]{16}@2030-01-07T10:05$/);
  });

  it('differs for other workflows, and for the same ones a minute later', () => {
    const key = workerLaunchKey([start('a')], now);

    expect(workerLaunchKey([start('b')], now)).not.toBe(key);
    expect(workerLaunchKey([start('a', 'preparation')], now)).not.toBe(key);
    expect(workerLaunchKey([start('a')], new Date('2030-01-07T10:06:00Z'))).not.toBe(key);
  });
});

describe('the registry of workflows', () => {
  it('lists what the modules registered and refuses a name twice', () => {
    const registry = new WorkflowRegistry();
    registry.register(definition('places', 'website-check'));
    registry.register(definition('knowledge', 'preparation'));

    expect(registry.definitions().map((one) => `${one.module}.${one.workflow}`)).toEqual([
      'places.website-check',
      'knowledge.preparation',
    ]);
    expect(() => {
      registry.register(definition('places', 'website-check'));
    }).toThrow(DuplicateWorkflowError);
  });
});

describe('the starter of workflows (ADR-0012, points 3 and 4)', () => {
  it('enqueues every start, closes its client, and only then launches the worker once', async () => {
    const events: string[] = [];
    const executor = new RecordingJobExecutor();
    const starter = new DbosWorkflowStarter({
      databaseUrl: 'postgres://pooled',
      launcher: launcherOver(executor, events),
      now: () => new Date('2030-01-07T10:05:00Z'),
      connect: recordingClient(events),
    });

    const started = await starter.enqueueAndStart([start('a'), start('b')]);

    expect(started.workflowIds).toEqual(['a', 'b']);
    expect(started.launch.launched).toBe(true);
    expect(events).toEqual([
      'open',
      'enqueue a',
      'enqueue b',
      'close',
      `launch ${workerLaunchKey([start('a'), start('b')], new Date('2030-01-07T10:05:00Z'))}`,
    ]);
    expect(executor.started.map((one) => one.target)).toEqual([{ kind: 'worker' }]);
  });

  it('closes its client when an enqueue fails, and launches no worker', async () => {
    const events: string[] = [];
    const executor = new RecordingJobExecutor();
    const starter = new DbosWorkflowStarter({
      databaseUrl: 'postgres://pooled',
      launcher: launcherOver(executor, events),
      connect: recordingClient(events, 'b'),
    });

    await expect(starter.enqueueAndStart([start('a'), start('b')])).rejects.toThrow(
      'the queue refused',
    );
    expect(events).toEqual(['open', 'enqueue a', 'enqueue b', 'close']);
    expect(executor.started).toEqual([]);
  });

  it('rejects when the worker cannot be launched: what was enqueued waits for the next start', async () => {
    const events: string[] = [];
    const executor = new FaultyJobExecutor(new RecordingJobExecutor());
    executor.inject({ kind: 'fail' });
    const starter = new DbosWorkflowStarter({
      databaseUrl: 'postgres://pooled',
      launcher: launcherOver(executor),
      connect: recordingClient(events),
    });

    await expect(starter.enqueueAndStart([start('a')])).rejects.toThrow();
    expect(events).toEqual(['open', 'enqueue a', 'close']);
  });

  it('refuses to start nothing, and to start where no worker can be launched', async () => {
    const events: string[] = [];
    const nothing = new DbosWorkflowStarter({
      databaseUrl: 'postgres://pooled',
      launcher: launcherOver(new RecordingJobExecutor()),
      connect: recordingClient(events),
    });
    const nowhere = new DbosWorkflowStarter({
      databaseUrl: 'postgres://pooled',
      launcher: null,
      connect: recordingClient(events),
    });

    await expect(nothing.enqueueAndStart([])).rejects.toThrow(WorkflowStartRefusedError);
    await expect(nowhere.enqueueAndStart([start('a')])).rejects.toThrow(WorkflowStartRefusedError);
    expect(events).toEqual([]);
  });
});
