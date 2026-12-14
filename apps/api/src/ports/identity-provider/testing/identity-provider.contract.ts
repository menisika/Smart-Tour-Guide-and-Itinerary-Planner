import { describe, expect, it } from 'vitest';

import {
  type IdentityProvider,
  TokenRefusedError,
  UnknownUserError,
} from '../identity-provider.port.ts';
import type { SignedIn } from './in-memory-identity-provider.ts';

/**
 * A provider under test with what only a device or time can do to it: the
 * port itself creates no anonymous user and expires no token.
 */
export interface IdentityBench {
  readonly provider: IdentityProvider;
  /** A new anonymous user, as a device creates one at the first remembered action. */
  signInAnonymously(): Promise<SignedIn>;
  /** Exchanges a custom token for an ordinary one, as a device does. */
  signInWithCustomToken(customToken: string): Promise<SignedIn>;
  /** A token of the user whose hour has passed. */
  expiredTokenOf(personId: string): Promise<string>;
  /** A token made up by someone else: it names a user the provider never created. */
  forgedToken(): Promise<string>;
  /** An address nobody has, different on every call. */
  freshAddress(): string;
  /** The internal roles the claims of a new token of the user name, as the console reads them. */
  rolesInTokenOf(personId: string): Promise<readonly string[]>;
}

/**
 * What every `IdentityProvider` promises, whichever service is behind it. The
 * same suite runs against the in-memory provider in `pnpm test` and against
 * the Firebase adapter with the Authentication emulator of the compose
 * environment in `pnpm test:integration`.
 */
export function describeIdentityProviderContract(makeBench: () => IdentityBench): void {
  describe('the promises of the IdentityProvider port', () => {
    const bench = makeBench();
    const { provider } = bench;

    const refusalOf = (token: string) =>
      provider.verifyToken(token).then(
        () => 'verified',
        (error: unknown) => (error instanceof TokenRefusedError ? error.reason : error),
      );

    describe('verifying a token', () => {
      it('names the anonymous user the token was issued to', async () => {
        const guest = await bench.signInAnonymously();

        expect(await provider.verifyToken(guest.token)).toEqual({ personId: guest.personId });
      });

      it('tells two Guests apart', async () => {
        const first = await bench.signInAnonymously();
        const second = await bench.signInAnonymously();

        expect(first.personId).not.toBe(second.personId);
        expect((await provider.verifyToken(second.token)).personId).toBe(second.personId);
      });

      it.each(['not-a-token', 'a.b.c', 'Bearer abc', ''])(
        'refuses "%s", which is not a token',
        async (token) => {
          expect(await refusalOf(token)).toBe('invalid');
        },
      );

      it('refuses a forged token: one that names a user the provider never created', async () => {
        expect(['invalid', 'user-unknown']).toContain(await refusalOf(await bench.forgedToken()));
      });

      it('refuses a token whose hour has passed, and says so', async () => {
        const guest = await bench.signInAnonymously();

        expect(await refusalOf(await bench.expiredTokenOf(guest.personId))).toBe('expired');
        expect(await refusalOf(guest.token)).toBe('verified');
      });

      it('says nothing of the token in the refusal', async () => {
        const forged = await bench.forgedToken();

        const refusal = await provider.verifyToken(forged).catch((error: unknown) => error);

        expect(refusal).toBeInstanceOf(TokenRefusedError);
        expect((refusal as Error).message).not.toContain(forged);
        expect(String((refusal as Error).stack)).not.toContain(forged);
      });
    });

    describe('a custom token', () => {
      it('signs a device in as the user it was made for', async () => {
        const guest = await bench.signInAnonymously();

        const customToken = await provider.createCustomToken(guest.personId);
        const signedIn = await bench.signInWithCustomToken(customToken);

        expect(signedIn.personId).toBe(guest.personId);
        expect(await provider.verifyToken(signedIn.token)).toEqual({ personId: guest.personId });
      });

      it('is not itself accepted as a token', async () => {
        const guest = await bench.signInAnonymously();

        expect(await refusalOf(await provider.createCustomToken(guest.personId))).toBe('invalid');
      });
    });

    describe('linking a permanent credential', () => {
      it('upgrades the user in place: the identifier stays', async () => {
        const guest = await bench.signInAnonymously();

        const outcome = await provider.link(guest.personId, {
          kind: 'email',
          address: bench.freshAddress(),
        });

        // Not the Guest's old token: the Authentication emulator moves the
        // user's `validSince` to the current second on a change of e-mail, and
        // the SDK always checks revocation against the emulator, so that token
        // is refused whenever the link falls in a later second than the
        // sign-in. A sign-in after the link is accepted everywhere.
        const after = await bench.signInWithCustomToken(
          await provider.createCustomToken(guest.personId),
        );
        expect(outcome).toEqual({ outcome: 'linked' });
        expect(after.personId).toBe(guest.personId);
        expect(await provider.verifyToken(after.token)).toEqual({ personId: guest.personId });
      });

      it('linking the same credential again changes nothing', async () => {
        const guest = await bench.signInAnonymously();
        const credential = { kind: 'email' as const, address: bench.freshAddress() };

        await provider.link(guest.personId, credential);

        expect(await provider.link(guest.personId, credential)).toEqual({ outcome: 'linked' });
      });

      it('names the owner of a credential that belongs to another user, and changes nothing', async () => {
        const owner = await bench.signInAnonymously();
        const other = await bench.signInAnonymously();
        const credential = { kind: 'email' as const, address: bench.freshAddress() };
        await provider.link(owner.personId, credential);

        expect(await provider.link(other.personId, credential)).toEqual({
          outcome: 'belongs-to-another',
          personId: owner.personId,
        });
        // The owner still holds it: linking it to the owner again is a no-op.
        expect(await provider.link(owner.personId, credential)).toEqual({ outcome: 'linked' });
      });

      it('takes an address that differs in capitals only for the same address', async () => {
        const owner = await bench.signInAnonymously();
        const other = await bench.signInAnonymously();
        const address = bench.freshAddress();
        await provider.link(owner.personId, { kind: 'email', address: address.toLowerCase() });

        expect(
          await provider.link(other.personId, { kind: 'email', address: address.toUpperCase() }),
        ).toEqual({ outcome: 'belongs-to-another', personId: owner.personId });
      });

      it('fails for a user the provider does not know', async () => {
        const guest = await bench.signInAnonymously();
        await provider.deleteUser(guest.personId);

        await expect(
          provider.link(guest.personId, { kind: 'email', address: bench.freshAddress() }),
        ).rejects.toBeInstanceOf(UnknownUserError);
      });
    });

    describe('mirroring the internal roles into the claims', () => {
      it('puts them into the next token of the user, and takes them out again', async () => {
        const person = await bench.signInAnonymously();

        await provider.setInternalRoles(person.personId, ['curator', 'administrator']);
        expect(await bench.rolesInTokenOf(person.personId)).toEqual(['curator', 'administrator']);

        await provider.setInternalRoles(person.personId, []);
        expect(await bench.rolesInTokenOf(person.personId)).toEqual([]);
      });

      it('fails for a user the provider does not know', async () => {
        const guest = await bench.signInAnonymously();
        await provider.deleteUser(guest.personId);

        await expect(provider.setInternalRoles(guest.personId, ['curator'])).rejects.toBeInstanceOf(
          UnknownUserError,
        );
      });
    });

    describe('finding a user by the address of its account', () => {
      it('names the user the address belongs to, whatever its capitals', async () => {
        const person = await bench.signInAnonymously();
        const address = bench.freshAddress();
        await provider.link(person.personId, { kind: 'email', address });

        expect(await provider.findPersonByAddress(address)).toBe(person.personId);
        expect(await provider.findPersonByAddress(address.toUpperCase())).toBe(person.personId);
      });

      it('finds nobody for an address nobody has', async () => {
        expect(await provider.findPersonByAddress(bench.freshAddress())).toBeNull();
      });
    });

    describe('deleting a user', () => {
      it('frees its credential for another user', async () => {
        const leaving = await bench.signInAnonymously();
        const staying = await bench.signInAnonymously();
        const credential = { kind: 'email' as const, address: bench.freshAddress() };
        await provider.link(leaving.personId, credential);

        await provider.deleteUser(leaving.personId);

        expect(await provider.link(staying.personId, credential)).toEqual({ outcome: 'linked' });
      });

      it('is not an error for a user that is already gone', async () => {
        const guest = await bench.signInAnonymously();

        await provider.deleteUser(guest.personId);

        await expect(provider.deleteUser(guest.personId)).resolves.toBeUndefined();
      });
    });
  });
}
