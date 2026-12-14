import {
  type IdentityProvider,
  type LinkOutcome,
  type PermanentCredential,
  TokenRefusedError,
  UnknownUserError,
  type VerifiedToken,
} from '../identity-provider.port.ts';

/** What a device holds after it signed in. */
export interface SignedIn {
  readonly personId: string;
  readonly token: string;
}

interface User {
  address: string | null;
  /** The internal roles mirrored into the user's tokens. */
  roles: readonly string[];
  disabled: boolean;
  /** Tokens issued before this moment of the provider's own clock are revoked. */
  validAfter: number;
}

interface Issued {
  readonly personId: string;
  readonly issuedAt: number;
  expired: boolean;
}

/**
 * An `IdentityProvider` that keeps its users in memory, for tests that must
 * run with nothing started. It keeps the promises of the port — the same
 * suite runs against it and against the Firebase adapter with the emulator
 * (`identity-provider.contract.ts`).
 *
 * Besides the port it does what a device and an operator do to a provider:
 *
 * ```ts
 * const identities = new InMemoryIdentityProvider();
 * const guest = identities.signInAnonymously();       // { personId, token }
 * identities.expire(guest.token);                     // the hour has passed
 * const fresh = identities.tokenOf(guest.personId);   // the device asked for another
 * ```
 *
 * Its tokens are opaque strings that mean something to it alone; any other
 * string is a forged token. It is stricter than Firebase in one thing: the
 * token of a deleted user is refused at once.
 */
export class InMemoryIdentityProvider implements IdentityProvider {
  private readonly users = new Map<string, User>();
  private readonly tokens = new Map<string, Issued>();
  private readonly customTokens = new Map<string, string>();
  /** The provider's clock: one tick for everything it issues or changes. */
  private clock = 0;

  // ── What a device does ────────────────────────────────────────────────────

  /** A new anonymous user — a Guest — and a token of it. */
  signInAnonymously(): SignedIn {
    const personId = `person-${this.tick()}`;
    this.users.set(personId, { address: null, roles: [], disabled: false, validAfter: 0 });
    return { personId, token: this.tokenOf(personId) };
  }

  /**
   * A user signed in through a provider that gives an address — Google — as
   * an account of the console's person is: permanent, with that address.
   */
  signInWithAddress(address: string): SignedIn {
    const personId = `person-${this.tick()}`;
    this.users.set(personId, {
      address: address.toLowerCase(),
      roles: [],
      disabled: false,
      validAfter: 0,
    });
    return { personId, token: this.tokenOf(personId) };
  }

  /** Exchanges a custom token for an ordinary one. A user not yet known is created, as Firebase does. */
  signInWithCustomToken(customToken: string): SignedIn {
    const personId = this.customTokens.get(customToken);
    if (personId === undefined) throw new Error('Not a custom token of this provider.');

    if (!this.users.has(personId)) {
      this.users.set(personId, { address: null, roles: [], disabled: false, validAfter: 0 });
    }
    return { personId, token: this.tokenOf(personId) };
  }

  /** Another token of the user, as a device gets one every hour. */
  tokenOf(personId: string): string {
    const issuedAt = this.tick();
    const token = `in-memory-token.${issuedAt}.${personId}`;
    this.tokens.set(token, { personId, issuedAt, expired: false });
    return token;
  }

  // ── What time and an operator do ──────────────────────────────────────────

  /** The hour of the token has passed. */
  expire(token: string): void {
    const issued = this.tokens.get(token);
    if (issued === undefined) throw new Error('Not a token of this provider.');
    issued.expired = true;
  }

  /** Ends the user's sessions: every token issued so far is refused. */
  revokeTokensOf(personId: string): void {
    this.known(personId).validAfter = this.tick();
  }

  disable(personId: string): void {
    this.known(personId).disabled = true;
  }

  /** The address linked to the user, in lower case, or `null` for one that is still anonymous or is gone. */
  addressOf(personId: string): string | null {
    return this.users.get(personId)?.address ?? null;
  }

  /** The roles mirrored into the user's claims; none for a user that is gone. */
  claimedRolesOf(personId: string): readonly string[] {
    return this.users.get(personId)?.roles ?? [];
  }

  /** How many users the provider keeps. */
  get userCount(): number {
    return this.users.size;
  }

  // ── The port ──────────────────────────────────────────────────────────────

  verifyToken(token: string): Promise<VerifiedToken> {
    return attempt(() => {
      const issued = this.tokens.get(token);
      if (issued === undefined) throw new TokenRefusedError('invalid');
      if (issued.expired) throw new TokenRefusedError('expired');

      const user = this.users.get(issued.personId);
      if (user === undefined) throw new TokenRefusedError('user-unknown');
      if (user.disabled) throw new TokenRefusedError('user-disabled');
      if (issued.issuedAt < user.validAfter) throw new TokenRefusedError('revoked');

      return { personId: issued.personId };
    });
  }

  createCustomToken(personId: string): Promise<string> {
    return attempt(() => {
      const customToken = `in-memory-custom-token.${this.tick()}.${personId}`;
      this.customTokens.set(customToken, personId);
      return customToken;
    });
  }

  link(personId: string, credential: PermanentCredential): Promise<LinkOutcome> {
    return attempt((): LinkOutcome => {
      const user = this.users.get(personId);
      if (user === undefined) throw new UnknownUserError();

      // An address is one address however it is capitalised, as Firebase holds it.
      const address = credential.address.toLowerCase();
      for (const [ownerId, owner] of this.users) {
        if (ownerId !== personId && owner.address === address) {
          return { outcome: 'belongs-to-another', personId: ownerId };
        }
      }
      user.address = address;
      return { outcome: 'linked' };
    });
  }

  deleteUser(personId: string): Promise<void> {
    return attempt(() => {
      this.users.delete(personId);
    });
  }

  setInternalRoles(personId: string, roles: readonly string[]): Promise<void> {
    return attempt(() => {
      const user = this.users.get(personId);
      if (user === undefined) throw new UnknownUserError();
      user.roles = [...roles];
    });
  }

  findPersonByAddress(address: string): Promise<string | null> {
    return attempt(() => {
      const wanted = address.toLowerCase();
      for (const [personId, user] of this.users) if (user.address === wanted) return personId;
      return null;
    });
  }

  private known(personId: string): User {
    const user = this.users.get(personId);
    if (user === undefined) throw new Error(`No user ${personId} in this provider.`);
    return user;
  }

  private tick(): number {
    this.clock += 1;
    return this.clock;
  }
}

/** Inside a promise, so that a refusal rejects as it does with a real provider. */
function attempt<Answer>(work: () => Answer): Promise<Answer> {
  return new Promise((resolve) => {
    resolve(work());
  });
}
