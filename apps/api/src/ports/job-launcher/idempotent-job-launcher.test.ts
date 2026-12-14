import { describe, expect, it } from 'vitest';

import { IdempotentJobLauncher } from './idempotent-job-launcher.ts';
import { type JobStart, JobLaunchError } from './job-launcher.port.ts';
import { FaultyJobExecutor } from './testing/faulty-job-executor.ts';
import { InMemoryLaunchRecords } from './testing/in-memory-launch-records.ts';
import { RecordingJobExecutor } from './testing/recording-job-executor.ts';

const START: JobStart = {
  target: { kind: 'job', name: 'environment-report', args: [] },
  idempotencyKey: 'places.freshness-check:map@2030-01-07T10:00:00.000Z',
};

function launcherAt(clock: { now: number }) {
  const records = new InMemoryLaunchRecords();
  const executions = new RecordingJobExecutor();
  const faulty = new FaultyJobExecutor(executions);
  const launcher = new IdempotentJobLauncher(records, faulty, () => clock.now, {
    windowSeconds: 3600,
    startTimeoutMs: 50,
  });
  return { records, executions, faulty, launcher };
}

describe('the job launcher (S1.3-07)', () => {
  it('launches one execution for two starts with the same key within the window', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, executions } = launcherAt(clock);

    const first = await launcher.launch(START);
    clock.now += 20 * 60 * 1000;
    const second = await launcher.launch(START);

    expect(first.launched).toBe(true);
    expect(second).toEqual({ launchId: first.launchId, launched: false });
    expect(executions.started).toEqual([{ launchId: first.launchId, target: START.target }]);
  });

  it('launches one execution for two starts with the same key at the same moment', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, executions } = launcherAt(clock);

    const [one, other] = await Promise.all([launcher.launch(START), launcher.launch(START)]);

    expect([one.launched, other.launched].sort()).toEqual([false, true]);
    expect(one.launchId).toBe(other.launchId);
    expect(executions.started).toHaveLength(1);
  });

  it('launches again once the window has passed, and for another key at once', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, executions } = launcherAt(clock);

    await launcher.launch(START);
    await launcher.launch({ ...START, idempotencyKey: 'another' });
    clock.now += 3600 * 1000 + 1;
    const later = await launcher.launch(START);

    expect(later.launched).toBe(true);
    expect(executions.started).toHaveLength(3);
  });

  it('records a launch the platform refused, rejects it, and launches it at the next start', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, faulty, records, executions } = launcherAt(clock);
    faulty.inject({ kind: 'fail' });

    const refused = await launcher.launch(START).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(JobLaunchError);
    const [failed] = [...records.launches.values()];
    expect(failed).toMatchObject({ state: 'launch-failed', idempotencyKey: START.idempotencyKey });
    expect(failed?.failure).toMatch(/refused/);

    const retried = await launcher.launch(START);
    expect(retried.launched).toBe(true);
    expect(retried.launchId).not.toBe(failed?.launchId);
    expect(executions.started).toHaveLength(1);
  });

  it('gives up a start that does not answer, as a launch that failed', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, faulty, records } = launcherAt(clock);
    faulty.inject({ kind: 'time-out' });

    const timedOut = await launcher.launch(START).catch((error: unknown) => error);

    expect(timedOut).toBeInstanceOf(JobLaunchError);
    expect(String(timedOut)).toMatch(/did not start within 50 ms/);
    expect([...records.launches.values()].map((launch) => launch.state)).toEqual(['launch-failed']);
  });

  it('tells a launch as it stands, the execution recording its own start and end', async () => {
    const clock = { now: Date.parse('2030-01-07T10:00:05Z') };
    const { launcher, records } = launcherAt(clock);

    const { launchId } = await launcher.launch(START);
    expect((await launcher.launchOf(launchId))?.state).toBe('requested');
    await records.started(launchId, new Date(clock.now + 1000));
    await records.finished(launchId, 3, new Date(clock.now + 5000));

    expect(await launcher.launchOf(launchId)).toMatchObject({
      state: 'failed',
      exitCode: 3,
      startedAt: '2030-01-07T10:00:06.000Z',
      finishedAt: '2030-01-07T10:00:10.000Z',
    });
    expect(await launcher.launchOf('00000000-0000-4000-8000-000000000000')).toBeNull();
  });
});
