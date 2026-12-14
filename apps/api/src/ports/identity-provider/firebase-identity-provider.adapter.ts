import type { Agent } from 'node:http';

import type { Auth } from 'firebase-admin/auth';

import {
  type IdentityProvider,
  IdentityProviderError,
  IdentityProviderTimeoutError,
  type LinkOutcome,
  type PermanentCredential,
  TokenRefusedError,
  type TokenRefusal,
  UnknownUserError,
  type VerifiedToken,
} from './identity-provider.port.ts';

export interface FirebaseIdentitySettings {
  /** The Firebase project whose tokens are accepted; a token of another project is refused. */
  readonly projectId: string;
  /**
   * The Authentication emulator, `host:port`, or `null` for Firebase itself.
   * The emulator signs nothing and accepts unsigned tokens, so it is named in
   * the local environment only.
   */
  readonly emulatorHost: string | null;
  /**
   * The agent of the requests to Firebase, for a proxy — and for a test that
   * must not reach the network.
   */
  readonly httpAgent?: Agent;
}

/** Every adapter is a Firebase app of its own, so that two never share a setting. */
let adapters = 0;

/**
 * The `IdentityProvider` over the Firebase Admin SDK (ADR-0019). One adapter
 * serves every environment: Firebase Authentication in the cloud and its
 * emulator locally, by configuration.
 *
 * - **Nothing is loaded or opened until the first call.** A request without a
 *   token never reaches this adapter, so an API that serves only such requests
 *   never loads the SDK, and its start pays nothing for it.
 * - **Verifying a token asks no server** once Firebase's public keys are
 *   known: the SDK fetches them on the first verification and keeps them for
 *   as long as their answer allows. Against the emulator the SDK checks no
 *   signature and asks the emulator whether the user exists instead.
 * - **The configuration decides, not the environment.** The SDK reads the
 *   emulator's address from a variable of the process; the adapter sets it
 *   from its own settings for the moment the SDK reads it, so an adapter
 *   configured for Firebase never talks to an emulator the process happens to
 *   name, and the reverse.
 *
 * In the cloud the SDK takes the credentials of the service it runs as.
 * Verifying a token needs none; `createCustomToken` needs the permission to
 * sign as the service account, and `link`, `deleteUser`, `setInternalRoles`
 * and `findPersonByAddress` the permission to administer users.
 */
export class FirebaseIdentityProvider implements IdentityProvider {
  private client: Promise<Auth> | null = null;

  constructor(private readonly settings: FirebaseIdentitySettings) {}

  async verifyToken(token: string): Promise<VerifiedToken> {
    const auth = await this.auth();
    try {
      const decoded = await auth.verifyIdToken(token);
      return { personId: decoded.uid };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal !== null) throw new TokenRefusedError(refusal);
      throw failure('verify a token', error);
    }
  }

  async createCustomToken(personId: string): Promise<string> {
    const auth = await this.auth();
    try {
      return await auth.createCustomToken(personId);
    } catch (error) {
      throw failure('create a custom token', error);
    }
  }

  async link(personId: string, credential: PermanentCredential): Promise<LinkOutcome> {
    const auth = await this.auth();
    try {
      await auth.updateUser(personId, { email: credential.address, emailVerified: true });
      return { outcome: 'linked' };
    } catch (error) {
      switch (codeOf(error)) {
        case 'auth/user-not-found':
          throw new UnknownUserError();
        case 'auth/email-already-exists':
          return { outcome: 'belongs-to-another', personId: await this.ownerOf(auth, credential) };
        default:
          throw failure('link a credential', error);
      }
    }
  }

  async deleteUser(personId: string): Promise<void> {
    const auth = await this.auth();
    try {
      await auth.deleteUser(personId);
    } catch (error) {
      // Already gone: the deletion of an account is retried until it is whole.
      if (codeOf(error) === 'auth/user-not-found') return;
      throw failure('delete a user', error);
    }
  }

  async setInternalRoles(personId: string, roles: readonly string[]): Promise<void> {
    const auth = await this.auth();
    try {
      // The claims are replaced whole: the roles are the only claim we set.
      await auth.setCustomUserClaims(personId, roles.length === 0 ? null : { roles: [...roles] });
    } catch (error) {
      if (codeOf(error) === 'auth/user-not-found') throw new UnknownUserError();
      throw failure('set the claims of a user', error);
    }
  }

  async findPersonByAddress(address: string): Promise<string | null> {
    const auth = await this.auth();
    try {
      return (await auth.getUserByEmail(address)).uid;
    } catch (error) {
      if (codeOf(error) === 'auth/user-not-found') return null;
      throw failure('find a user by address', error);
    }
  }

  private async ownerOf(auth: Auth, credential: PermanentCredential): Promise<string> {
    try {
      return (await auth.getUserByEmail(credential.address)).uid;
    } catch (error) {
      throw failure('find the user a credential belongs to', error);
    }
  }

  private auth(): Promise<Auth> {
    this.client ??= this.open().catch((error: unknown) => {
      // Not kept: the next call tries again.
      this.client = null;
      throw failure('start', error);
    });
    return this.client;
  }

  private async open(): Promise<Auth> {
    const [{ initializeApp }, { getAuth }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/auth'),
    ]);

    adapters += 1;
    const app = initializeApp(
      {
        projectId: this.settings.projectId,
        ...(this.settings.httpAgent === undefined ? {} : { httpAgent: this.settings.httpAgent }),
      },
      `promenade-identity-${adapters}`,
    );
    // The SDK learns of the emulator from a variable of the process alone, and
    // reads it once, while it creates the service of the app.
    return withEmulatorVariable(this.settings.emulatorHost, () => getAuth(app));
  }
}

/** Runs `work` with the variable set to `host`, or unset for `null`, and puts it back. */
function withEmulatorVariable<Result>(host: string | null, work: () => Result): Result {
  const before = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
  setEmulatorVariable(host ?? undefined);
  try {
    return work();
  } finally {
    setEmulatorVariable(before);
  }
}

function setEmulatorVariable(value: string | undefined): void {
  if (value === undefined) delete process.env['FIREBASE_AUTH_EMULATOR_HOST'];
  else process.env['FIREBASE_AUTH_EMULATOR_HOST'] = value;
}

/** The code of an error of the SDK, `auth/…` or `app/…`; `null` for anything else. */
function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return typeof error.code === 'string' ? error.code : null;
}

/**
 * What the SDK says of a token it has read and found wanting. Each begins one
 * of its messages for the code `auth/argument-error`, which the SDK also gives
 * to a failure to fetch Firebase's public keys — and that one says nothing of
 * the token.
 */
const TOKEN_VERDICTS = [
  'Firebase ID token has ',
  'Decoding Firebase ID token failed',
  'verifyIdToken() expects ',
];

/**
 * Why the SDK refused the token, or `null` when its error is not a verdict on
 * the token: the provider could not be asked.
 *
 * Exported for its test only.
 */
export function refusalOf(error: unknown): TokenRefusal | null {
  switch (codeOf(error)) {
    case 'auth/id-token-expired':
      return 'expired';
    case 'auth/id-token-revoked':
      return 'revoked';
    case 'auth/user-disabled':
      return 'user-disabled';
    case 'auth/user-not-found':
      return 'user-unknown';
    case 'auth/argument-error': {
      const message = error instanceof Error ? error.message : '';
      return TOKEN_VERDICTS.some((verdict) => message.startsWith(verdict)) ? 'invalid' : null;
    }
    default:
      return null;
  }
}

function failure(operation: string, error: unknown): IdentityProviderError {
  if (error instanceof IdentityProviderError) return error;
  return codeOf(error) === 'app/network-timeout'
    ? new IdentityProviderTimeoutError(operation)
    : new IdentityProviderError(operation, error);
}
