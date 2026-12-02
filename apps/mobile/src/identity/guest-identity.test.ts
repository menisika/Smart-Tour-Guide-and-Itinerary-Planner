import { describe, expect, it, vi } from 'vitest';

import type { FirebaseConfiguration } from './firebase-configuration';
import type { FirebaseSdk } from './firebase-sdk';
import { createGuestIdentity, GuestUnavailableError } from './guest-identity';
import type { GuestKeeping } from './guest-keeping-type';

const CONFIGURATION: FirebaseConfiguration = {
  projectId: 'demo-test',
  apiKey: 'test-key',
  authEmulatorUrl: null,
};

interface UserDouble {
  readonly uid: string;
  readonly getIdToken: () => Promise<string>;
}

const userDouble = (uid: string): UserDouble => ({
  uid,
  getIdToken: () => Promise.resolve(`token-of-${uid}`),
});

/** Firebase as the identity calls it: what was asked of it is counted, nothing leaves the test. */
function firebaseDouble(held: UserDouble | null = null) {
  const auth = {
    currentUser: held,
    authStateReady: vi.fn(() => Promise.resolve()),
  };
  const app = { name: 'the application' };
  const sdk = {
    app: { initializeApp: vi.fn(() => app) },
    auth: {
      initializeAuth: vi.fn(() => auth),
      getAuth: vi.fn(() => auth),
      connectAuthEmulator: vi.fn(),
      // As Firebase does it: the user is there only once the answer has arrived.
      signInAnonymously: vi.fn(() =>
        Promise.resolve().then(() => {
          auth.currentUser = userDouble(`made-${sdk.auth.signInAnonymously.mock.calls.length}`);
          return { user: auth.currentUser };
        }),
      ),
    },
  };
  const loadSdk = vi.fn(() => Promise.resolve(sdk as unknown as FirebaseSdk));
  return { sdk, auth, app, loadSdk };
}

/** Where the person is kept, as the identity asks it: a mark that can be read without Firebase. */
function keepingDouble(marked = false) {
  const state = { marked };
  const keeping = {
    present: vi.fn(() => true),
    mayHoldPerson: vi.fn(() => Promise.resolve(state.marked)),
    persistence: vi.fn(() => 'the persistence' as never),
    note: vi.fn((holdsPerson: boolean) => {
      state.marked = holdsPerson;
      return Promise.resolve();
    }),
  } satisfies GuestKeeping;
  return { keeping, state };
}

function identityOver(
  firebase: ReturnType<typeof firebaseDouble>,
  kept: ReturnType<typeof keepingDouble>,
  configuration: FirebaseConfiguration | null = CONFIGURATION,
) {
  return createGuestIdentity({
    configuration: () => configuration,
    keeping: kept.keeping,
    loadSdk: firebase.loadSdk,
  });
}

describe('ensureGuest', () => {
  it('makes the anonymous user at the first call and gives its token', async () => {
    const firebase = firebaseDouble();
    const kept = keepingDouble();
    const identity = identityOver(firebase, kept);

    expect(await identity.ensureGuest()).toBe('token-of-made-1');

    expect(firebase.sdk.app.initializeApp).toHaveBeenCalledExactlyOnceWith({
      projectId: 'demo-test',
      apiKey: 'test-key',
    });
    expect(firebase.sdk.auth.initializeAuth).toHaveBeenCalledExactlyOnceWith(firebase.app, {
      persistence: 'the persistence',
    });
    expect(firebase.sdk.auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(kept.state.marked).toBe(true);
  });

  it('makes no second user: the next call gives the token of the same one', async () => {
    const firebase = firebaseDouble();
    const identity = identityOver(firebase, keepingDouble());

    await identity.ensureGuest();
    expect(await identity.ensureGuest()).toBe('token-of-made-1');

    expect(firebase.loadSdk).toHaveBeenCalledTimes(1);
    expect(firebase.sdk.auth.initializeAuth).toHaveBeenCalledTimes(1);
    expect(firebase.sdk.auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('makes one user for calls made at the same moment', async () => {
    const firebase = firebaseDouble();
    const identity = identityOver(firebase, keepingDouble());

    const tokens = await Promise.all([
      identity.ensureGuest(),
      identity.ensureGuest(),
      identity.ensureGuest(),
    ]);

    expect(tokens).toEqual(['token-of-made-1', 'token-of-made-1', 'token-of-made-1']);
    expect(firebase.sdk.auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('keeps the user the device already holds', async () => {
    const firebase = firebaseDouble(userDouble('kept'));
    const identity = identityOver(firebase, keepingDouble(true));

    expect(await identity.ensureGuest()).toBe('token-of-kept');
    expect(firebase.sdk.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('waits until Firebase has read what the device keeps before it decides', async () => {
    const firebase = firebaseDouble();
    // The stored user appears only once Firebase has read its store.
    firebase.auth.authStateReady.mockImplementation(() => {
      firebase.auth.currentUser = userDouble('kept');
      return Promise.resolve();
    });
    const identity = identityOver(firebase, keepingDouble(true));

    expect(await identity.ensureGuest()).toBe('token-of-kept');
    expect(firebase.sdk.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('talks to the emulator when the configuration names one, and to the cloud otherwise', async () => {
    const local = firebaseDouble();
    await identityOver(local, keepingDouble(), {
      ...CONFIGURATION,
      authEmulatorUrl: 'http://emulator.test:9099',
    }).ensureGuest();
    expect(local.sdk.auth.connectAuthEmulator).toHaveBeenCalledExactlyOnceWith(
      local.auth,
      'http://emulator.test:9099',
      { disableWarnings: true },
    );

    const cloud = firebaseDouble();
    await identityOver(cloud, keepingDouble()).ensureGuest();
    expect(cloud.sdk.auth.connectAuthEmulator).not.toHaveBeenCalled();
  });

  it('refuses without loading Firebase when no project is configured', async () => {
    const firebase = firebaseDouble();
    const identity = identityOver(firebase, keepingDouble(), null);

    await expect(identity.ensureGuest()).rejects.toMatchObject({
      name: 'GuestUnavailableError',
      reason: 'not-configured',
    });
    expect(firebase.loadSdk).not.toHaveBeenCalled();
  });

  it('refuses without loading Firebase where a page is rendered and nobody acts', async () => {
    const firebase = firebaseDouble();
    const kept = keepingDouble();
    kept.keeping.present.mockReturnValue(false);
    const identity = identityOver(firebase, kept);

    await expect(identity.ensureGuest()).rejects.toMatchObject({ reason: 'not-on-device' });
    expect(firebase.loadSdk).not.toHaveBeenCalled();
  });

  it('says that Firebase could not be reached, and tries again at the next call', async () => {
    const firebase = firebaseDouble();
    const offline = Object.assign(new Error('no network'), {
      code: 'auth/network-request-failed',
    });
    firebase.sdk.auth.signInAnonymously.mockRejectedValueOnce(offline);
    const kept = keepingDouble();
    const identity = identityOver(firebase, kept);

    const refused: unknown = await identity.ensureGuest().catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(GuestUnavailableError);
    expect(refused).toMatchObject({ reason: 'unreachable', cause: offline });
    expect(kept.state.marked).toBe(false);

    expect(await identity.ensureGuest()).toBe('token-of-made-2');
    expect(firebase.sdk.auth.initializeAuth).toHaveBeenCalledTimes(1);
  });

  it('says that Firebase refused, with what it said', async () => {
    const firebase = firebaseDouble();
    const disabled = Object.assign(new Error('switched off'), {
      code: 'auth/operation-not-allowed',
    });
    firebase.sdk.auth.signInAnonymously.mockRejectedValueOnce(disabled);
    const identity = identityOver(firebase, keepingDouble());

    await expect(identity.ensureGuest()).rejects.toMatchObject({
      reason: 'failed',
      cause: disabled,
    });
  });

  it('loads Firebase again after a load that failed', async () => {
    const firebase = firebaseDouble();
    firebase.loadSdk.mockRejectedValueOnce(new Error('the file did not arrive'));
    const identity = identityOver(firebase, keepingDouble());

    await expect(identity.ensureGuest()).rejects.toMatchObject({ reason: 'failed' });
    expect(await identity.ensureGuest()).toBe('token-of-made-1');
  });

  it('takes the running Firebase when this module was evaluated again beside it', async () => {
    const firebase = firebaseDouble(userDouble('kept'));
    firebase.sdk.auth.initializeAuth.mockImplementation(() => {
      throw Object.assign(new Error('started before'), { code: 'auth/already-initialized' });
    });
    const identity = identityOver(firebase, keepingDouble(true));

    expect(await identity.ensureGuest()).toBe('token-of-kept');
    expect(firebase.sdk.auth.getAuth).toHaveBeenCalledExactlyOnceWith(firebase.app);
  });
});

describe('currentToken', () => {
  it('is null, with Firebase not even loaded, on a device that holds nobody', async () => {
    const firebase = firebaseDouble();
    const kept = keepingDouble(false);
    const identity = identityOver(firebase, kept);

    expect(await identity.currentToken()).toBeNull();
    expect(await identity.currentToken()).toBeNull();

    expect(firebase.loadSdk).not.toHaveBeenCalled();
    expect(firebase.sdk.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('gives the token of the user the device holds, and makes none', async () => {
    const firebase = firebaseDouble(userDouble('kept'));
    const identity = identityOver(firebase, keepingDouble(true));

    expect(await identity.currentToken()).toBe('token-of-kept');
    expect(firebase.sdk.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('never makes a user, even when the device was marked and holds nobody', async () => {
    const firebase = firebaseDouble();
    const kept = keepingDouble(true);
    const identity = identityOver(firebase, kept);

    expect(await identity.currentToken()).toBeNull();

    expect(firebase.sdk.auth.signInAnonymously).not.toHaveBeenCalled();
    // The mark is corrected, so the next start does not load Firebase for nothing.
    expect(kept.state.marked).toBe(false);
  });

  it('gives the token of the Guest once one was made, whatever the mark says', async () => {
    const firebase = firebaseDouble();
    const kept = keepingDouble();
    // A browser that refuses to keep the mark.
    kept.keeping.note.mockImplementation(() => Promise.resolve());
    const identity = identityOver(firebase, kept);

    await identity.ensureGuest();

    expect(await identity.currentToken()).toBe('token-of-made-1');
  });

  it('waits for a Guest that is being made at that moment', async () => {
    const firebase = firebaseDouble();
    const identity = identityOver(firebase, keepingDouble());

    const [made, read] = await Promise.all([identity.ensureGuest(), identity.currentToken()]);

    expect(read).toBe(made);
    expect(firebase.sdk.auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('is null when no project is configured or a page is being rendered', async () => {
    const unconfigured = firebaseDouble(userDouble('kept'));
    expect(await identityOver(unconfigured, keepingDouble(true), null).currentToken()).toBeNull();
    expect(unconfigured.loadSdk).not.toHaveBeenCalled();

    const rendering = firebaseDouble(userDouble('kept'));
    const kept = keepingDouble(true);
    kept.keeping.present.mockReturnValue(false);
    expect(await identityOver(rendering, kept).currentToken()).toBeNull();
    expect(rendering.loadSdk).not.toHaveBeenCalled();
  });

  it('is null, and does not throw, when the token cannot be had', async () => {
    const expired = userDouble('kept');
    const firebase = firebaseDouble({
      ...expired,
      getIdToken: () => Promise.reject(new Error('no network')),
    });
    const kept = keepingDouble(true);
    const identity = identityOver(firebase, kept);

    expect(await identity.currentToken()).toBeNull();
    // The user is still held: a token that could not be refreshed is not a lost Guest.
    expect(kept.state.marked).toBe(true);
  });
});
