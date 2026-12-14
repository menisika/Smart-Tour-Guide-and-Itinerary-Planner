import { generateKeyPairSync, sign } from 'node:crypto';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { FirebaseIdentityProvider } from '../src/ports/identity-provider/firebase-identity-provider.adapter.ts';
import {
  IdentityProviderError,
  TokenRefusedError,
} from '../src/ports/identity-provider/identity-provider.port.ts';
import { describeIdentityProviderContract } from '../src/ports/identity-provider/testing/identity-provider.contract.ts';
import { emulatorDevice, emulatorHost, PROJECT_ID } from './identity-emulator.ts';

/**
 * The Firebase adapter against the Authentication emulator of the compose
 * environment: the promises of the port, and what is the adapter's own.
 *
 * The emulator signs nothing, so the check of a signature against Firebase's
 * keys is the one thing no test here can show; what the SDK does with a
 * token before it needs those keys is in
 * `src/ports/identity-provider/identity-provider.test.ts`.
 */
const device = emulatorDevice();
const provider = new FirebaseIdentityProvider({
  projectId: PROJECT_ID,
  emulatorHost,
});

const reasonOf = (token: string) =>
  provider.verifyToken(token).then(
    () => 'verified',
    (error: unknown) => (error instanceof TokenRefusedError ? error.reason : error),
  );

afterAll(async () => {
  await device.removeCreatedUsers();
});

describe('the Firebase adapter against the compose Authentication emulator', () => {
  describeIdentityProviderContract(() => ({
    provider,
    signInAnonymously: () => device.signInAnonymously(),
    signInWithCustomToken: (customToken) => device.signInWithCustomToken(customToken),
    expiredTokenOf: (personId) => Promise.resolve(device.expiredTokenOf(personId)),
    forgedToken: () => Promise.resolve(device.forgedToken()),
    freshAddress: () => device.freshAddress(),
    rolesInTokenOf: async (personId) =>
      device.claimsOf(
        (await device.signInWithCustomToken(await provider.createCustomToken(personId))).token,
      ).roles ?? [],
  }));

  describe('a token of somewhere else', () => {
    it('is refused when it was issued for another project', async () => {
      const guest = await device.signInAnonymously();

      const token = device.tokenWith(guest.personId, {
        aud: 'another-project',
        iss: 'https://securetoken.google.com/another-project',
      });

      expect(await reasonOf(token)).toBe('invalid');
    });

    it('is refused when another issuer made it', async () => {
      const guest = await device.signInAnonymously();

      expect(
        await reasonOf(
          device.tokenWith(guest.personId, { iss: 'https://issuer.example.test/project' }),
        ),
      ).toBe('invalid');
    });

    it('is refused when it is signed with a key of somebody else', async () => {
      const guest = await device.signInAnonymously();
      const [header, payload] = device.tokenWith(guest.personId).split('.');
      const signedHeader = Buffer.from(
        JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'a-key-of-somebody-else' }),
      ).toString('base64url');
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const signature = sign(
        'RSA-SHA256',
        Buffer.from(`${signedHeader}.${payload}`),
        privateKey,
      ).toString('base64url');

      expect(header).toBeDefined();
      expect(await reasonOf(`${signedHeader}.${payload}.${signature}`)).toBe('invalid');
    });
  });

  describe('a user changed in the provider', () => {
    it('whose sessions were ended is refused until the device signs in again', async () => {
      const guest = await device.signInAnonymously();
      const customToken = await provider.createCustomToken(guest.personId);

      // What "sign out everywhere" does, said to the emulator as the owner of the project.
      const response = await fetch(
        `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
          body: JSON.stringify({
            localId: guest.personId,
            validSince: String(Math.floor(Date.now() / 1000) + 1),
          }),
        },
      );
      expect(response.ok).toBe(true);

      expect(await reasonOf(guest.token)).toBe('revoked');
      // Sessions end at a whole second; a token issued after it is accepted.
      await new Promise((resolve) => setTimeout(resolve, 2100));
      const again = await device.signInWithCustomToken(customToken);
      expect(await reasonOf(again.token)).toBe('verified');
    });

    it('who was disabled is refused', async () => {
      const guest = await device.signInAnonymously();

      const response = await fetch(
        `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
          body: JSON.stringify({ localId: guest.personId, disableUser: true }),
        },
      );
      expect(response.ok).toBe(true);

      expect(await reasonOf(guest.token)).toBe('user-disabled');
    });
  });

  describe('the configuration decides which server is asked', () => {
    const ambient = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
    const nameEmulator = (host: string | undefined) => {
      if (host === undefined) delete process.env['FIREBASE_AUTH_EMULATOR_HOST'];
      else process.env['FIREBASE_AUTH_EMULATOR_HOST'] = host;
    };

    afterEach(() => {
      nameEmulator(ambient);
    });

    it('reaches the emulator it was given when the process names none', async () => {
      nameEmulator(undefined);
      const configured = new FirebaseIdentityProvider({ projectId: PROJECT_ID, emulatorHost });
      const guest = await device.signInAnonymously();

      expect(await configured.verifyToken(guest.token)).toEqual({ personId: guest.personId });
      expect(process.env['FIREBASE_AUTH_EMULATOR_HOST']).toBeUndefined();
    });

    it('reaches the emulator it was given when the process names another', async () => {
      nameEmulator('127.0.0.1:1');
      const configured = new FirebaseIdentityProvider({ projectId: PROJECT_ID, emulatorHost });
      const guest = await device.signInAnonymously();

      expect(await configured.verifyToken(guest.token)).toEqual({ personId: guest.personId });
      expect(process.env['FIREBASE_AUTH_EMULATOR_HOST']).toBe('127.0.0.1:1');
    });
  });

  describe('a provider that cannot be reached', () => {
    const unreachable = new FirebaseIdentityProvider({
      projectId: PROJECT_ID,
      // Nothing listens on the port of this address.
      emulatorHost: '127.0.0.1:1',
    });

    it('fails the verification of a token without calling the token refused', async () => {
      const guest = await device.signInAnonymously();

      const failed = await unreachable.verifyToken(guest.token).catch((error: unknown) => error);

      expect(failed).toBeInstanceOf(IdentityProviderError);
      expect(failed).not.toBeInstanceOf(TokenRefusedError);
      expect((failed as Error).message).not.toContain(guest.token);
    });

    it('fails the other operations as the provider, too', async () => {
      await expect(unreachable.deleteUser('someone')).rejects.toBeInstanceOf(IdentityProviderError);
      await expect(
        unreachable.link('someone', { kind: 'email', address: device.freshAddress() }),
      ).rejects.toBeInstanceOf(IdentityProviderError);
    });
  });
});
