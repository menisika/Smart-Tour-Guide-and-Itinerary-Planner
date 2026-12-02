/// <reference types="node" />
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrate } from '../storage/migrate';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { createDeviceDatabaseBinding } from './device-database-binding';
import { createDeviceKeeping, GUEST_IDENTITY_SETTING } from './device-keeping';
import type { FirebaseConfiguration } from './firebase-configuration';
import type { FirebaseSdk } from './firebase-sdk';
import { createGuestIdentity, type GuestIdentity } from './guest-identity';

/**
 * The Guest of a phone against the Authentication emulator of the compose
 * environment: the SDK is Firebase's own build for React Native, the store is
 * the device database in a real SQLite file, and the users are made in the
 * emulator. Each test removes the users it made.
 *
 * `pnpm test` needs nothing running, so these tests wait to be asked for:
 *
 *   PROMENADE_CLIENT_EMULATOR_TESTS=1 pnpm exec vitest run --project mobile apps/mobile/src/identity
 */
/** A variable of the environment the tests were started in; `undefined` when it is not set. */
function given(name: string): string | undefined {
  const value: unknown = process.env[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

const ASKED_FOR = given('PROMENADE_CLIENT_EMULATOR_TESTS') === '1';

const EMULATOR = `http://127.0.0.1:${given('PROMENADE_FIREBASE_AUTH_PORT') ?? '9099'}`;
const CONFIGURATION: FirebaseConfiguration = {
  // The emulator serves one project, the one the compose environment names.
  projectId: given('FIREBASE_PROJECT_ID') ?? 'demo-promenade',
  apiKey: 'client-emulator-test',
  authEmulatorUrl: EMULATOR,
};

/**
 * The SDK as a phone loads it. Node.js would pick the build for servers,
 * which has no store for React Native; the package itself says which file is
 * the build for React Native, and that file is loaded by its path.
 */
function sdkOfAPhone(): FirebaseSdk {
  const fromHere = createRequire(import.meta.url);
  const fromFirebase = createRequire(fromHere.resolve('firebase/app'));
  const entry = fromFirebase.resolve('@firebase/auth');
  const root = entry.slice(0, entry.lastIndexOf('/dist/'));
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    exports: { '.': { 'react-native': { default: string } } };
  };
  return {
    app: fromFirebase('@firebase/app') as FirebaseSdk['app'],
    auth: fromFirebase(
      join(root, manifest.exports['.']['react-native'].default),
    ) as FirebaseSdk['auth'],
  };
}

/** What a token says about its user. The emulator signs nothing; the claims are what is read. */
function claimsOf(token: string) {
  const payload = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
    readonly user_id: string;
    readonly aud: string;
    readonly firebase: { readonly sign_in_provider: string };
  };
}

interface KnownUser {
  readonly localId: string;
  readonly email?: string;
  readonly providerUserInfo?: readonly unknown[];
}

const accounts = (operation: string, token: string) =>
  fetch(`${EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:${operation}?key=any`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken: token }),
  });

/** The user of `token` as the emulator knows it; `null` when it knows none. */
async function userInEmulator(token: string): Promise<KnownUser | null> {
  const answer = await accounts('lookup', token);
  if (!answer.ok) return null;
  const { users } = (await answer.json()) as { users?: KnownUser[] };
  return users?.[0] ?? null;
}

describe.runIf(ASKED_FOR)('the Guest of a phone, against the Authentication emulator', () => {
  let directory: string;
  let sdk: FirebaseSdk;
  /** Tokens of the users this test made, to remove them afterwards. */
  let made: string[];
  let requests: string[];

  /** Closes the application: Firebase stops, the file of the database is closed. */
  let close: () => Promise<void>;

  /** One run of the application on the device whose database is the file `name`. */
  async function open(name = 'promenade.db') {
    const database = openNodeDatabase(join(directory, name));
    await migrate(database);
    const binding = createDeviceDatabaseBinding();
    binding.bind({ status: 'ready', database, schemaVersion: 1 });

    const loadSdk = vi.fn(() => Promise.resolve(sdk));
    const evaluate = (): GuestIdentity =>
      createGuestIdentity({
        configuration: () => CONFIGURATION,
        keeping: createDeviceKeeping(binding),
        loadSdk,
      });

    close = async () => {
      await Promise.all(sdk.app.getApps().map((app) => sdk.app.deleteApp(app)));
      database.close();
      close = () => Promise.resolve();
    };
    return { identity: evaluate(), evaluate, database, loadSdk };
  }

  const remembering = async (token: Promise<string>) => {
    made.push(await token);
    return claimsOf(await token);
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'promenade-guest-'));
    sdk = sdkOfAPhone();
    made = [];
    requests = [];
    close = () => Promise.resolve();

    const send = globalThis.fetch;
    vi.stubGlobal('fetch', (...call: Parameters<typeof fetch>) => {
      const input = call[0];
      requests.push(new URL(input instanceof Request ? input.url : input).pathname);
      return send(...call);
    });
  });

  afterEach(async () => {
    await close();
    vi.unstubAllGlobals();
    await Promise.all(made.map((token) => accounts('delete', token)));
    rmSync(directory, { recursive: true, force: true });
  });

  it('holds nobody on a new device: no token, no request, and Firebase is not loaded', async () => {
    const { identity, loadSdk } = await open();

    expect(await identity.currentToken()).toBeNull();

    expect(loadSdk).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it('makes one anonymous user at the first remembered action', async () => {
    const { identity, database } = await open();

    const tokens = await Promise.all([
      identity.ensureGuest(),
      identity.ensureGuest(),
      identity.ensureGuest(),
    ]);
    const guest = await remembering(identity.ensureGuest());

    expect(new Set(tokens.map((token) => claimsOf(token).user_id))).toEqual(
      new Set([guest.user_id]),
    );
    expect(guest.aud).toBe(CONFIGURATION.projectId);
    expect(guest.firebase.sign_in_provider).toBe('anonymous');
    expect(requests.filter((path) => path.endsWith('accounts:signUp'))).toHaveLength(1);

    // The server knows the user, and nothing about the person.
    const known = await userInEmulator(tokens[0]);
    expect(known?.localId).toBe(guest.user_id);
    expect(known?.email).toBeUndefined();
    expect(known?.providerUserInfo ?? []).toEqual([]);

    // The device keeps it in its database, as one setting.
    expect(await database.getAllAsync('SELECT key FROM device_setting', [])).toEqual([
      { key: GUEST_IDENTITY_SETTING },
    ]);
    expect(claimsOf((await identity.currentToken()) ?? '').user_id).toBe(guest.user_id);
  });

  it('is the same Guest after the application was closed and opened again', async () => {
    const before = await open();
    const guest = await remembering(before.identity.ensureGuest());
    await close();
    requests.length = 0;

    const after = await open();
    const read = await after.identity.currentToken();
    const ensured = await after.identity.ensureGuest();

    expect(claimsOf(read ?? '').user_id).toBe(guest.user_id);
    expect(claimsOf(ensured).user_id).toBe(guest.user_id);
    expect(requests.filter((path) => path.endsWith('accounts:signUp'))).toEqual([]);
  });

  it('is the same Guest when the module is evaluated again while Firebase runs', async () => {
    const { identity, evaluate } = await open();
    const guest = await remembering(identity.ensureGuest());

    // What a change of a file does in development: new module, same Firebase.
    const again = evaluate();

    expect(claimsOf((await again.currentToken()) ?? '').user_id).toBe(guest.user_id);
    expect(claimsOf(await again.ensureGuest()).user_id).toBe(guest.user_id);
    expect(requests.filter((path) => path.endsWith('accounts:signUp'))).toHaveLength(1);
  });

  it('is another Guest on another device', async () => {
    const one = await open('one.db');
    const first = await remembering(one.identity.ensureGuest());
    await close();

    const other = await open('other.db');
    expect(await other.identity.currentToken()).toBeNull();
    const second = await remembering(other.identity.ensureGuest());

    expect(second.user_id).not.toBe(first.user_id);
  });

  it('drops a Guest the server no longer knows, and makes a new one at the next action', async () => {
    const before = await open();
    const token = await before.identity.ensureGuest();
    await close();
    // The emulator keeps its users in memory: a restart of it does this to every phone.
    expect((await accounts('delete', token)).ok).toBe(true);

    const after = await open();
    expect(await after.identity.currentToken()).toBeNull();
    expect(await after.database.getAllAsync('SELECT key FROM device_setting', [])).toEqual([]);

    const next = await remembering(after.identity.ensureGuest());
    expect(next.user_id).not.toBe(claimsOf(token).user_id);
  });
});
