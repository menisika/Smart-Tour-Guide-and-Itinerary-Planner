/**
 * The suite against a stand-in of the intake that keeps the contract's rules,
 * with the device's own sender: it passes, it injects every fault it names,
 * and it fails on one lost or one duplicated action — of the phone or of the
 * server. The suite against the API itself is `exactly-once.suite.ts`.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { journalAcknowledgementSchema } from '@promenade/contracts';
import { afterAll, describe, expect, it } from 'vitest';

import type { DeviceFault } from './device-protocol.ts';
import type { StoredRequest } from './entry-kind.ts';
import { type FakeIntake, startFakeIntake } from './fake-intake/fake-intake.ts';
import type { IntakeFault } from './fake-intake/intake-process.ts';
import { offeredGround } from './fake-intake/offered.ts';
import { unsignedPeople } from './people.ts';
import { entryKinds } from './registry.ts';
import { createRunner, type Runner } from './run-script.ts';
import {
  describeFailures,
  runScripts,
  savedThenKilledScript,
  type SuiteSettings,
} from './suite.ts';

/** Fewer scripts than against the API: this runs in `pnpm test`. */
const SCRIPTS = Number(process.env['JOURNAL_SUITE_SELF_TEST_SCRIPTS'] ?? 30);

const folders: string[] = [];
const closing: (() => Promise<void>)[] = [];

afterAll(async () => {
  for (const close of closing.reverse()) await close();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const requests: StoredRequest[] = [
  {
    requestId: randomUUID(),
    options: 3,
    grounds: [0, 1, 2].map(offeredGround),
    shared: { pageId: randomUUID(), versionId: randomUUID() },
  },
  { requestId: randomUUID(), options: 2, grounds: [0, 1].map(offeredGround) },
];

const settings = (scripts: number, firstSeed: number): SuiteSettings => ({
  firstSeed,
  scripts,
  kinds: entryKinds,
  requests,
  maxActions: 24,
  faultPercent: 30,
  serverKillPercent: 30,
  serverKillOffsets: [0, 3],
  firstInstant: 1_900_000_000,
});

async function environment(
  faults: { readonly device?: DeviceFault; readonly intake?: IntakeFault } = {},
): Promise<{ runner: Runner; intake: FakeIntake }> {
  const folder = mkdtempSync(join(tmpdir(), 'journal-suite-'));
  folders.push(folder);
  const intake = await startFakeIntake({ folder, requests, fault: faults.intake ?? null });
  const runner = await createRunner({
    server: intake,
    people: unsignedPeople(),
    kinds: entryKinds,
    folder,
    client: 'mobile/0.0.0',
    timeoutMilliseconds: 400,
    deviceFault: faults.device ?? null,
  });
  closing.push(
    () => runner.close(),
    () => intake.close(),
  );
  return { runner, intake };
}

describe('the exactly-once suite against a stand-in that keeps the rules', () => {
  it(`passes ${SCRIPTS} scripts with faults at random points, and injects every fault it names`, async () => {
    const { runner } = await environment();

    const result = await runScripts(runner, settings(SCRIPTS, 1));

    expect(describeFailures(result)).toBe('');
    expect(Object.keys(result.totals.faults).sort()).toEqual(
      [
        'cut-answer',
        'delay',
        'drop-request',
        'duplicate-request',
        'kill-device-after-answer',
        'kill-device-after-server',
        'kill-device-before-server',
        'kill-server-mid-batch',
        'stall',
      ].sort(),
    );
    expect(result.totals.deviceKills).toBeGreaterThan(0);
    expect(result.totals.serverKills).toBeGreaterThan(0);
    expect(result.totals.twoPhoneScripts).toBeGreaterThan(0);
  });

  it('runs again against the same server, as the suite run twice on one environment does', async () => {
    // A second run draws the same seeds; the Route it shares, and so its page, is its own.
    const sharedAgain: StoredRequest = {
      requestId: randomUUID(),
      options: 3,
      grounds: [0, 1, 2].map(offeredGround),
      shared: { pageId: randomUUID(), versionId: randomUUID() },
    };
    const folder = mkdtempSync(join(tmpdir(), 'journal-suite-'));
    folders.push(folder);
    const intake = await startFakeIntake({
      folder,
      requests: [...requests, sharedAgain],
      fault: null,
    });
    closing.push(() => intake.close());
    for (const run of [requests, [sharedAgain, ...requests.slice(1)]]) {
      // Each run has phones of its own, as each run of the suite does.
      const phones = mkdtempSync(join(tmpdir(), 'journal-suite-'));
      folders.push(phones);
      const runner = await createRunner({
        server: intake,
        people: unsignedPeople(),
        kinds: entryKinds,
        folder: phones,
        client: 'mobile/0.0.0',
        timeoutMilliseconds: 400,
        deviceFault: null,
      });
      closing.push(() => runner.close());
      const result = await runScripts(runner, { ...settings(10, 1), requests: run });
      expect(describeFailures(result)).toBe('');
    }
  });

  it('a Route saved on the phone, killed between send and acknowledgement, reaches the server exactly once', async () => {
    const { runner } = await environment();
    const [request] = requests;
    if (request === undefined) throw new Error('No stored request.');

    const verdict = await runner.run(savedThenKilledScript(entryKinds, request, 1_900_000_000));

    expect(verdict.discrepancies).toEqual([]);
    const [first] = verdict.exchanges;
    expect(first?.fault).toBe('kill-device-after-server');
    expect(first?.unread?.status).toBe(200);
    // The server had applied the save when the phone died.
    expect(
      journalAcknowledgementSchema.parse(JSON.parse(first?.unread?.body ?? '{}')).streams,
    ).toEqual([{ stream: 'routes', appliedThrough: 1, refused: null }]);
    expect(verdict.stats.deviceKills).toBe(1);
  });
});

describe('the exactly-once suite fails', () => {
  /** Runs scripts until one fails and returns what it found. */
  async function firstFailure(runner: Runner): Promise<string> {
    const result = await runScripts(runner, { ...settings(12, 100), stopAtFirstFailure: true });
    return describeFailures(result);
  }

  it('on a phone that removes a batch that had no answer: a loss', async () => {
    const { runner } = await environment({ device: 'remove-on-unreachable' });
    expect(await firstFailure(runner)).toMatch(/lost: /);
  });

  it('on a phone that writes an action twice: a duplicate', async () => {
    const { runner } = await environment({ device: 'append-twice' });
    expect(await firstFailure(runner)).toMatch(/duplicated: phone \d numbered/);
  });

  it('on a server that acknowledges one save and keeps nothing of it: a loss', async () => {
    const { runner } = await environment({ intake: 'lose-first-save' });
    const found = describeFailures(await runScripts(runner, settings(6, 100)));
    expect(found).toMatch(/lost: /);
    // One save only: every other script passes.
    expect(found.match(/^script /gm)).toHaveLength(1);
  });

  it('on a server that applies a save again: a duplicate', async () => {
    const { runner } = await environment({ intake: 'collect-again' });
    expect(await firstFailure(runner)).toMatch(/duplicated: /);
  });
});
