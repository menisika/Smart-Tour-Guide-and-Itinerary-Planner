/**
 * The `IdentityProvider` port (ADR-0019): the one place the API asks who a
 * token names, and the only thing that knows which service keeps the users.
 *
 * - **A person is a user of the provider**, anonymous or not, and is known by
 *   the identifier the provider gave it. A Guest is an anonymous user;
 *   registration upgrades the same user in place, so the identifier never
 *   changes (ADR-0019, points 1 and 2).
 * - **The provider holds credentials and nothing of ours.** Whether a person
 *   is registered, and every role, is recorded in our database and read from
 *   there, never inferred from what the provider says of a user.
 * - **No password passes through**: there are none.
 *
 * The adapter speaks to Firebase Authentication; locally the same adapter
 * speaks to its emulator, by configuration.
 */
export const IDENTITY_PROVIDER = Symbol('IdentityProvider');

/** What a verified token says. */
export interface VerifiedToken {
  /** The identifier of the user the token names: the person's identity on the server. */
  readonly personId: string;
}

/**
 * A credential that makes a user permanent. Only the e-mail address our own
 * one-time-code module has verified is attached through the port; Google and
 * Apple are linked on the device by the provider's own linking (ADR-0019,
 * points 3 and 4).
 */
export interface PermanentCredential {
  readonly kind: 'email';
  /** The address, already verified by the code sent to it. Capitals make no difference. */
  readonly address: string;
}

export type LinkOutcome =
  /** The credential now belongs to the user. Linking it again changes nothing. */
  | { readonly outcome: 'linked' }
  /**
   * The credential already belongs to another user, who is named: the person
   * is signed in to that account and offered the merge (ADR-0019, points 4
   * and 5). Nothing was changed.
   */
  | { readonly outcome: 'belongs-to-another'; readonly personId: string };

export interface IdentityProvider {
  /**
   * Who the token names. A token that is not one, is forged, has expired, was
   * issued for another project or names a user who is disabled is refused with
   * a {@link TokenRefusedError}; a provider that could not be asked fails with
   * an {@link IdentityProviderError}, which is not a statement about the token.
   *
   * It is a check of the token itself: where the provider's keys are already
   * known it asks no server. So a token issued before its user was deleted
   * may still verify until it expires, within the hour.
   */
  verifyToken(token: string): Promise<VerifiedToken>;

  /**
   * A token with which a device signs in as the given user — what the
   * one-time-code module issues once the code is right (ADR-0019, point 4).
   * It is exchanged on the device for an ordinary token; it is not itself
   * accepted by {@link verifyToken}.
   */
  createCustomToken(personId: string): Promise<string>;

  /**
   * Attaches a permanent credential to the user, in place: the identifier
   * stays, so everything recorded under it stays attached (ADR-0019, point 2).
   * A user the provider does not know fails with an {@link UnknownUserError}.
   */
  link(personId: string, credential: PermanentCredential): Promise<LinkOutcome>;

  /**
   * Removes the user and its credentials — a step of the deletion of an
   * account (ADR-0019, point 8). Removing a user that is not there is not an
   * error.
   */
  deleteUser(personId: string): Promise<void>;

  /**
   * Mirrors the internal roles of the user into the claims of its tokens
   * (ADR-0019, point 6): `{ "roles": [...] }`, none for an empty list. The
   * user's next token carries them; they shape what the console shows and
   * nothing else — the API reads roles from its database, never from a
   * token. A user the provider does not know fails with an
   * {@link UnknownUserError}.
   */
  setInternalRoles(personId: string, roles: readonly string[]): Promise<void>;

  /**
   * The user whose account has this e-mail address — the address of the
   * account the person signs in with, Google's or one our code verified — or
   * `null` when no user has it. The one-off job that grants the first roles
   * names a person by their account this way, since our database keeps no
   * address (ADR-0019; S1.3-05).
   */
  findPersonByAddress(address: string): Promise<string | null>;
}

/** Why a token was refused. For the log and for developers; clients get one code for all. */
export type TokenRefusal =
  /** Not a token of this project at all: unreadable, forged, or issued for another project. */
  | 'invalid'
  /** A real token whose hour has passed; the device gets a fresh one. */
  | 'expired'
  /** The user's sessions were ended after the token was issued. */
  | 'revoked'
  /** The user is disabled. */
  | 'user-disabled'
  /** The user the token names does not exist. */
  | 'user-unknown';

/**
 * The token does not prove who is asking. The message never carries the token
 * or anything read from it.
 */
export class TokenRefusedError extends Error {
  constructor(readonly reason: TokenRefusal) {
    super(`The token was refused: ${reason}.`);
    this.name = 'TokenRefusedError';
  }
}

/** The provider knows no user with the identifier it was given. */
export class UnknownUserError extends Error {
  constructor() {
    super('The identity provider knows no such user.');
    this.name = 'UnknownUserError';
  }
}

/** The provider could not be reached or refused the operation; `cause` holds what it said. */
export class IdentityProviderError extends Error {
  constructor(operation: string, cause: unknown) {
    super(
      `The identity provider failed to ${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = 'IdentityProviderError';
  }
}

/** The provider did not answer in time. */
export class IdentityProviderTimeoutError extends IdentityProviderError {
  constructor(operation: string) {
    super(operation, new Error('no answer in time'));
    this.name = 'IdentityProviderTimeoutError';
  }
}
