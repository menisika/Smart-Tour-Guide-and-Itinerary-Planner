import { randomBytes } from 'node:crypto';

/**
 * The Authentication emulator of the compose environment (`docker compose up
 * --wait firebase-auth`), as a device sees it: what the integration tests of
 * identity need besides the `IdentityProvider` port, which creates no
 * anonymous user and expires no token.
 *
 * The emulator is shared with the developer's own environment, so a test
 * removes the users it created — {@link EmulatorDevice.removeCreatedUsers} —
 * and touches no other.
 */
export const emulatorHost =
  process.env['PROMENADE_TEST_FIREBASE_AUTH_HOST'] ??
  `127.0.0.1:${process.env['PROMENADE_FIREBASE_AUTH_PORT'] ?? '9099'}`;

/** The project of the local environment (`compose.yaml`); `demo-` never reaches a real one. */
export const PROJECT_ID = 'demo-promenade';

/** The emulator accepts any key; a real one is never needed here. */
const API = `http://${emulatorHost}/identitytoolkit.googleapis.com/v1`;
const KEY = 'key=emulator';

export interface SignedIn {
  readonly personId: string;
  readonly token: string;
}

export interface EmulatorDevice {
  /** A new anonymous user, as the application creates one at the first remembered action. */
  signInAnonymously(): Promise<SignedIn>;
  /** Exchanges a custom token for an ordinary one. */
  signInWithCustomToken(customToken: string): Promise<SignedIn>;
  /** A token in the emulator's own shape, for the given user, with other claims as given. */
  tokenWith(personId: string, claims?: Record<string, unknown>): string;
  /** A token of the user whose hour has passed. */
  expiredTokenOf(personId: string): string;
  /** A token that names a user the emulator never created. */
  forgedToken(): string;
  /** An address nobody has, different on every call. */
  freshAddress(): string;
  /** The claims a token of the emulator carries, read without verifying anything. */
  claimsOf(token: string): { readonly roles?: readonly string[] };
  /** Removes from the emulator every user this device created, and no other. */
  removeCreatedUsers(): Promise<void>;
}

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(
      `The integration tests of identity need the Authentication emulator of the compose environment at ${emulatorHost} (docker compose up --wait firebase-auth). Could not connect: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (!response.ok) {
    throw new Error(
      `The emulator answered ${path} with ${response.status}: ${await response.text()}`,
    );
  }
  return (await response.json()) as Record<string, unknown>;
}

const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** The user a token names, read without verifying anything: the token came from the emulator. */
function subjectOf(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
  ) as { sub?: unknown };
  if (typeof payload.sub !== 'string') throw new Error('The emulator issued a token with no user.');
  return payload.sub;
}

export function emulatorDevice(): EmulatorDevice {
  const created = new Set<string>();

  const signedIn = (answer: Record<string, unknown>): SignedIn => {
    const token = answer['idToken'];
    if (typeof token !== 'string') throw new Error('The emulator issued no token.');
    const personId = subjectOf(token);
    created.add(personId);
    return { personId, token };
  };

  const tokenWith = (personId: string, claims: Record<string, unknown> = {}): string => {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID,
      sub: personId,
      user_id: personId,
      iat: now - 60,
      exp: now + 3600,
      auth_time: now - 60,
      provider_id: 'anonymous',
      firebase: { identities: {}, sign_in_provider: 'anonymous' },
      ...claims,
    };
    // The emulator signs nothing: its tokens end with an empty signature.
    return `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url(payload)}.`;
  };

  return {
    signInAnonymously: async () =>
      signedIn(await post(`/accounts:signUp?${KEY}`, { returnSecureToken: true })),

    signInWithCustomToken: async (customToken) =>
      signedIn(
        await post(`/accounts:signInWithCustomToken?${KEY}`, {
          token: customToken,
          returnSecureToken: true,
        }),
      ),

    tokenWith,

    expiredTokenOf: (personId) => {
      const now = Math.floor(Date.now() / 1000);
      return tokenWith(personId, { iat: now - 7200, auth_time: now - 7200, exp: now - 3600 });
    },

    forgedToken: () => tokenWith(`forged-${randomBytes(8).toString('hex')}`),

    freshAddress: () => `${randomBytes(8).toString('hex')}@example.test`,

    claimsOf: (token) =>
      JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
        roles?: readonly string[];
      },

    removeCreatedUsers: async () => {
      for (const personId of created) {
        // As the owner of the project, which is how the emulator's own tools speak to it.
        await post(
          `/projects/${PROJECT_ID}/accounts:delete`,
          { localId: personId },
          { authorization: 'Bearer owner' },
        ).catch((error: unknown) => {
          // Already removed by the test itself.
          if (!String(error).includes('USER_NOT_FOUND')) throw error;
        });
      }
      created.clear();
    },
  };
}
