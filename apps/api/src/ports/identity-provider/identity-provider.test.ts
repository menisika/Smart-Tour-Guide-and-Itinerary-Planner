import { randomBytes } from 'node:crypto';
import { Agent } from 'node:https';

import { getApps } from 'firebase-admin/app';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FirebaseIdentityProvider, refusalOf } from './firebase-identity-provider.adapter.ts';
import {
  IdentityProviderError,
  IdentityProviderTimeoutError,
  TokenRefusedError,
} from './identity-provider.port.ts';
import { FaultyIdentityProvider } from './testing/faulty-identity-provider.ts';
import { describeIdentityProviderContract } from './testing/identity-provider.contract.ts';
import { InMemoryIdentityProvider } from './testing/in-memory-identity-provider.ts';

const reasonOf = (verifying: Promise<unknown>) =>
  verifying.then(
    () => 'verified',
    (error: unknown) => (error instanceof TokenRefusedError ? error.reason : error),
  );

describe('the in-memory provider', () => {
  describeIdentityProviderContract(() => {
    const provider = new InMemoryIdentityProvider();
    return {
      provider,
      signInAnonymously: () => Promise.resolve(provider.signInAnonymously()),
      signInWithCustomToken: (customToken) =>
        Promise.resolve(provider.signInWithCustomToken(customToken)),
      expiredTokenOf: (personId) => {
        const token = provider.tokenOf(personId);
        provider.expire(token);
        return Promise.resolve(token);
      },
      forgedToken: () => Promise.resolve(`in-memory-token.1.${randomBytes(6).toString('hex')}`),
      freshAddress: () => `${randomBytes(6).toString('hex')}@example.test`,
      rolesInTokenOf: (personId) => Promise.resolve(provider.claimedRolesOf(personId)),
    };
  });

  it('refuses the tokens issued before the sessions of a user were ended, and accepts a later one', async () => {
    const provider = new InMemoryIdentityProvider();
    const guest = provider.signInAnonymously();

    provider.revokeTokensOf(guest.personId);

    expect(await reasonOf(provider.verifyToken(guest.token))).toBe('revoked');
    expect(await provider.verifyToken(provider.tokenOf(guest.personId))).toEqual({
      personId: guest.personId,
    });
  });

  it('refuses the token of a disabled user and of a deleted one', async () => {
    const provider = new InMemoryIdentityProvider();
    const disabled = provider.signInAnonymously();
    const deleted = provider.signInAnonymously();

    provider.disable(disabled.personId);
    await provider.deleteUser(deleted.personId);

    expect(await reasonOf(provider.verifyToken(disabled.token))).toBe('user-disabled');
    expect(await reasonOf(provider.verifyToken(deleted.token))).toBe('user-unknown');
    expect(provider.userCount).toBe(1);
  });

  it('shows the address a user was linked to', async () => {
    const provider = new InMemoryIdentityProvider();
    const guest = provider.signInAnonymously();

    expect(provider.addressOf(guest.personId)).toBeNull();
    await provider.link(guest.personId, { kind: 'email', address: 'someone@example.test' });

    expect(provider.addressOf(guest.personId)).toBe('someone@example.test');
  });
});

describe('the fault-injecting double', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('passes everything through when nothing is injected', async () => {
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();

    expect(await provider.verifyToken(guest.token)).toEqual({ personId: guest.personId });
    await provider.deleteUser(guest.personId);

    expect(provider.calls).toEqual(['verifyToken', 'deleteUser']);
    expect(inner.userCount).toBe(0);
  });

  it('fails the next call only, and the provider behind it is not touched', async () => {
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();
    provider.inject('deleteUser', { kind: 'fail' });

    await expect(provider.deleteUser(guest.personId)).rejects.toBeInstanceOf(IdentityProviderError);
    expect(inner.userCount).toBe(1);

    await provider.deleteUser(guest.personId);
    expect(inner.userCount).toBe(0);
  });

  it('a failure is not a refusal of the token', async () => {
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();
    provider.inject('verifyToken', { kind: 'fail' });

    const failed = await provider.verifyToken(guest.token).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(IdentityProviderError);
    expect(failed).not.toBeInstanceOf(TokenRefusedError);
    expect((failed as Error).message).not.toContain(guest.token);
  });

  it('fails with the error it was given, as the cause', async () => {
    const provider = new FaultyIdentityProvider(new InMemoryIdentityProvider());
    const refused = new Error('quota exceeded');
    provider.inject('createCustomToken', { kind: 'fail', error: refused });

    await expect(provider.createCustomToken('person-1')).rejects.toMatchObject({ cause: refused });
  });

  it('times out: no answer, then a timeout error', async () => {
    vi.useFakeTimers();
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();
    provider.inject('verifyToken', { kind: 'time-out', afterMs: 30_000 });

    let settled = false;
    const outcome = provider
      .verifyToken(guest.token)
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toBeInstanceOf(IdentityProviderTimeoutError);
  });

  it('answers slowly: the right answer, late', async () => {
    vi.useFakeTimers();
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();
    provider.inject('verifyToken', { kind: 'slow', delayMs: 2_000 });

    let answered = false;
    const verified = provider.verifyToken(guest.token).then((token) => {
      answered = true;
      return token;
    });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await verified).toEqual({ personId: guest.personId });
  });

  it('keeps a fault for as many calls as asked, or for all operations until cleared', async () => {
    const inner = new InMemoryIdentityProvider();
    const provider = new FaultyIdentityProvider(inner);
    const guest = inner.signInAnonymously();

    provider.inject('verifyToken', { kind: 'fail' }, 2);
    await expect(provider.verifyToken(guest.token)).rejects.toThrow(IdentityProviderError);
    await expect(provider.verifyToken(guest.token)).rejects.toThrow(IdentityProviderError);
    expect(await provider.verifyToken(guest.token)).toEqual({ personId: guest.personId });

    provider.injectAll({ kind: 'fail' });
    await expect(provider.verifyToken(guest.token)).rejects.toThrow(IdentityProviderError);
    await expect(provider.createCustomToken(guest.personId)).rejects.toThrow(IdentityProviderError);
    await expect(
      provider.link(guest.personId, { kind: 'email', address: 'someone@example.test' }),
    ).rejects.toThrow(IdentityProviderError);
    await expect(provider.deleteUser(guest.personId)).rejects.toThrow(IdentityProviderError);

    provider.clear();
    expect(await provider.verifyToken(guest.token)).toEqual({ personId: guest.personId });
  });
});

// ── The Firebase adapter, as far as it goes with nothing running ─────────────
//
// Against Firebase itself — no emulator — the SDK reads a token before it
// asks any server, so what is wrong with the token on its face is refused
// without the network. What needs Firebase's keys is cut off by an agent that
// connects nowhere. The rest of the adapter is proven against the emulator,
// in `integration/identity-provider.test.ts`.

const PROJECT = 'demo-adapter-test';

const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token in the shape Firebase issues, signed by nobody. */
function tokenWith(header: object, claims: object = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: 'someone',
    user_id: 'someone',
    iat: now - 60,
    exp: now + 3600,
    auth_time: now - 60,
    firebase: { identities: {}, sign_in_provider: 'anonymous' },
    ...claims,
  };
  return `${base64Url(header)}.${base64Url(payload)}.${Buffer.from('no signature').toString('base64url')}`;
}

/** Refuses every connection, so that a test which would reach Firebase fails at once instead. */
function noNetwork(): { agent: Agent; attempts: () => number } {
  let attempts = 0;
  const agent = new Agent();
  agent.createConnection = () => {
    attempts += 1;
    throw new Error('no network in this test');
  };
  return { agent, attempts: () => attempts };
}

describe('the Firebase adapter with nothing running', () => {
  const ambient = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
  const nameEmulator = (host: string | undefined) => {
    if (host === undefined) delete process.env['FIREBASE_AUTH_EMULATOR_HOST'];
    else process.env['FIREBASE_AUTH_EMULATOR_HOST'] = host;
  };

  afterEach(() => {
    nameEmulator(ambient);
  });

  it('opens nothing until the first call', async () => {
    const before = getApps().length;
    const { agent, attempts } = noNetwork();

    const provider = new FirebaseIdentityProvider({
      projectId: PROJECT,
      emulatorHost: null,
      httpAgent: agent,
    });
    expect(getApps().length).toBe(before);

    await provider.verifyToken('not-a-token').catch(() => undefined);
    await provider.verifyToken('not-a-token').catch(() => undefined);

    expect(getApps().length).toBe(before + 1);
    expect(attempts()).toBe(0);
  });

  it.each([
    ['a string that is not a token', 'not-a-token'],
    ['a token signed by nobody', tokenWith({ alg: 'none', typ: 'JWT' })],
    ['a token of another project', tokenWith({ alg: 'RS256', kid: 'k' }, { aud: 'another' })],
    [
      'a token another issuer made',
      tokenWith({ alg: 'RS256', kid: 'k' }, { iss: 'https://issuer.example.test/x' }),
    ],
    ['a token that names nobody', tokenWith({ alg: 'RS256', kid: 'k' }, { sub: '' })],
    ['a token signed with a shared secret', tokenWith({ alg: 'HS256', kid: 'k' })],
  ])('refuses %s without asking any server', async (_what, token) => {
    const { agent, attempts } = noNetwork();
    const provider = new FirebaseIdentityProvider({
      projectId: PROJECT,
      emulatorHost: null,
      httpAgent: agent,
    });

    expect(await reasonOf(provider.verifyToken(token))).toBe('invalid');
    expect(attempts()).toBe(0);
  });

  it('when the keys of Firebase cannot be fetched, fails without calling the token refused', async () => {
    const { agent, attempts } = noNetwork();
    const provider = new FirebaseIdentityProvider({
      projectId: PROJECT,
      emulatorHost: null,
      httpAgent: agent,
    });
    const token = tokenWith({ alg: 'RS256', kid: 'unknown-key', typ: 'JWT' });

    const failed = await provider.verifyToken(token).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(IdentityProviderError);
    expect(failed).not.toBeInstanceOf(TokenRefusedError);
    expect((failed as Error).message).not.toContain(token);
    expect(attempts()).toBeGreaterThan(0);
  });

  it('obeys its settings, not the environment: configured for Firebase, it ignores an emulator the process names', async () => {
    nameEmulator('127.0.0.1:1');
    const { agent, attempts } = noNetwork();
    const provider = new FirebaseIdentityProvider({
      projectId: PROJECT,
      emulatorHost: null,
      httpAgent: agent,
    });

    // An emulator would take this unsigned token and go on to ask whether the user exists.
    expect(await reasonOf(provider.verifyToken(tokenWith({ alg: 'none', typ: 'JWT' })))).toBe(
      'invalid',
    );
    expect(attempts()).toBe(0);
    expect(process.env['FIREBASE_AUTH_EMULATOR_HOST']).toBe('127.0.0.1:1');
  });

  it('leaves the environment as it found it when it is configured for an emulator', async () => {
    nameEmulator(undefined);
    const provider = new FirebaseIdentityProvider({
      projectId: PROJECT,
      emulatorHost: '127.0.0.1:1',
    });

    expect(await reasonOf(provider.verifyToken('not-a-token'))).toBe('invalid');
    expect(process.env['FIREBASE_AUTH_EMULATOR_HOST']).toBeUndefined();
  });
});

describe('what the SDK says of a token', () => {
  const sdkError = (code: string, message: string) => Object.assign(new Error(message), { code });

  it.each([
    ['auth/id-token-expired', 'Firebase ID token has expired.', 'expired'],
    ['auth/id-token-revoked', 'The Firebase ID token has been revoked.', 'revoked'],
    ['auth/user-disabled', 'The user record is disabled.', 'user-disabled'],
    ['auth/user-not-found', 'There is no user record.', 'user-unknown'],
    ['auth/argument-error', 'Firebase ID token has invalid signature.', 'invalid'],
    ['auth/argument-error', 'Firebase ID token has "kid" claim which does not…', 'invalid'],
    ['auth/argument-error', 'Decoding Firebase ID token failed. Make sure…', 'invalid'],
    ['auth/argument-error', 'verifyIdToken() expects an ID token, but was given…', 'invalid'],
  ])('%s "%s" is the refusal %s', (code, message, refusal) => {
    expect(refusalOf(sdkError(code, message))).toBe(refusal);
  });

  it.each([
    ['auth/argument-error', 'Error fetching public keys for Google certs: unavailable'],
    ['auth/argument-error', 'Error while making request: getaddrinfo ENOTFOUND'],
    ['auth/internal-error', 'An internal error has occurred.'],
    ['auth/invalid-credential', 'Must initialize app with a cert credential…'],
    ['app/network-error', 'Error while making request.'],
  ])('%s "%s" is not a verdict on the token', (code, message) => {
    expect(refusalOf(sdkError(code, message))).toBeNull();
  });

  it('nor is anything that is not an error of the SDK', () => {
    expect(refusalOf(new Error('Firebase ID token has expired.'))).toBeNull();
    expect(refusalOf('auth/id-token-expired')).toBeNull();
    expect(refusalOf(null)).toBeNull();
  });
});
