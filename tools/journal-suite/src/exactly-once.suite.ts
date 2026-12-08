/**
 * The exactly-once suite against the API of the compose environment
 * (S1.2-01; ADR-0017, points 1 and 2; `OUT-16`, `NFR-9`).
 *
 * The device's own sender, in processes of its own, sends to the API through
 * a proxy that drops, delays, cuts and repeats; the phones are killed with
 * SIGKILL at points of the exchange, and the API's container is killed while
 * it handles a batch and started again. Over every script the server must
 * hold each action exactly once: the suite fails on one loss or one
 * duplicate.
 *
 *     docker compose up --build --wait
 *     docker compose run --rm job fixed-city
 *     pnpm test:journal
 *
 * `JOURNAL_SUITE_SCRIPTS` (200) and `JOURNAL_SUITE_SEED` (1) choose the
 * scripts — a failed script is repeated with its seed and `JOURNAL_SUITE_SCRIPTS=1`;
 * `JOURNAL_SUITE_SERVER_KILL_PERCENT` (10) is how many scripts in a hundred
 * kill the API; `JOURNAL_SUITE_COMPOSE` is the command that runs Compose
 * (`docker compose`). The ports are those of the environment,
 * `PROMENADE_API_PORT` and `PROMENADE_FIREBASE_AUTH_PORT`.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { journalAcknowledgementSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './device.ts';
import type { StoredRequest } from './entry-kind.ts';
import { emulatorPeople, type People } from './people.ts';
import { entryKinds } from './registry.ts';
import { createRunner, type Runner } from './run-script.ts';
import { composeServer, type ServerUnderTest, waitUntilLive } from './server.ts';
import { shareRoute, storeRouteRequests } from './stored-requests.ts';
import { describeFailures, runScripts, savedThenKilledScript } from './suite.ts';

const environment = (name: string, fallback: string) => process.env[name] ?? fallback;

const API = `http://127.0.0.1:${environment('PROMENADE_API_PORT', '8080')}`;
const AUTH = `127.0.0.1:${environment('PROMENADE_FIREBASE_AUTH_PORT', '9099')}`;
const COMPOSE = environment('JOURNAL_SUITE_COMPOSE', 'docker compose').split(/\s+/).filter(Boolean);
const SCRIPTS = Number(environment('JOURNAL_SUITE_SCRIPTS', '200'));
const FIRST_SEED = Number(environment('JOURNAL_SUITE_SEED', '1'));
const SERVER_KILL_PERCENT = Number(environment('JOURNAL_SUITE_SERVER_KILL_PERCENT', '10'));

/** The phone of this commit, as it names itself to the API. */
const CLIENT = `mobile/${
  (
    JSON.parse(readFileSync(join(repositoryRoot, 'apps/mobile/app.json'), 'utf8')) as {
      expo: { version: string };
    }
  ).expo.version
}`;

let folder: string;
let server: ServerUnderTest;
let people: People;
let requests: StoredRequest[];
let runner: Runner;

beforeAll(async () => {
  await waitUntilLive(API, 60);
  folder = mkdtempSync(join(tmpdir(), 'journal-suite-'));
  server = composeServer({ baseUrl: API, compose: COMPOSE, service: 'api' });
  people = emulatorPeople(AUTH);
  requests = await storeRouteRequests(API, CLIENT, 3);
  // A Route another person shared, which the scripts take copies of.
  const [first, ...rest] = requests;
  if (first !== undefined)
    requests = [await shareRoute(API, CLIENT, await people.create(), first), ...rest];
  runner = await createRunner({
    server,
    people,
    kinds: entryKinds,
    folder,
    client: CLIENT,
    timeoutMilliseconds: 2000,
  });
});

afterAll(async () => {
  await runner.close();
  await server.restartIfKilled();
  await people.removeAll();
  rmSync(folder, { recursive: true, force: true });
});

describe('the journal against the API of the compose environment', () => {
  it('a Route saved on the phone, killed between send and acknowledgement, reaches the server exactly once', async () => {
    const [request] = requests;
    if (request === undefined) throw new Error('No stored Route request.');

    const verdict = await runner.run(
      savedThenKilledScript(entryKinds, request, Math.floor(Date.now() / 1000)),
    );

    expect(verdict.discrepancies).toEqual([]);
    const [first] = verdict.exchanges;
    expect(first?.fault).toBe('kill-device-after-server');
    // The server had applied the save when the phone died, and the phone never read that it had.
    expect(first?.unread?.status).toBe(200);
    expect(
      journalAcknowledgementSchema.parse(JSON.parse(first?.unread?.body ?? '{}')).streams,
    ).toEqual([{ stream: 'routes', appliedThrough: 1, refused: null }]);
    expect(verdict.stats.deviceKills).toBe(1);
  });

  it(`over ${SCRIPTS} scripts with faults at random points, the server holds each action exactly once`, async () => {
    const result = await runScripts(runner, {
      firstSeed: FIRST_SEED,
      scripts: SCRIPTS,
      kinds: entryKinds,
      requests,
      maxActions: 24,
      faultPercent: 30,
      serverKillPercent: SERVER_KILL_PERCENT,
      serverKillOffsets: server.killOffsets,
      firstInstant: Math.floor(Date.now() / 1000),
    });

    console.info(
      `journal suite: scripts ${FIRST_SEED}–${FIRST_SEED + SCRIPTS - 1}, ${JSON.stringify(result.totals)}`,
    );
    expect(describeFailures(result)).toBe('');
    expect(result.totals.deviceKills).toBeGreaterThan(0);
    if (SCRIPTS >= 100) expect(result.totals.serverKills).toBeGreaterThan(0);
  });
});
