import type { Auth } from 'firebase/auth';

import type { FirebaseConfiguration } from './firebase-configuration';
import type { FirebaseSdk } from './firebase-sdk';
import type { GuestKeeping } from './guest-keeping-type';

/**
 * Why a Guest could not be made:
 *
 * - `not-configured` — this build names no Firebase project;
 * - `not-on-device` — a page is being rendered on the server, where nobody acts;
 * - `unreachable` — Firebase did not answer: the action can be tried again later;
 * - `failed` — Firebase answered and refused, or could not be loaded; `cause` says which.
 */
export type GuestUnavailableReason = 'not-configured' | 'not-on-device' | 'unreachable' | 'failed';

/** The action that needed a Guest cannot be remembered by the server now. */
export class GuestUnavailableError extends Error {
  constructor(
    readonly reason: GuestUnavailableReason,
    options?: ErrorOptions,
  ) {
    super(`A Guest cannot be made: ${reason}.`, options);
    this.name = 'GuestUnavailableError';
  }
}

export interface GuestIdentity {
  /**
   * Called right before the first action the server must remember — a saved
   * Route, a Correction, an answer to an Invitation — and before every such
   * action after it. Makes the anonymous user when the device holds none and
   * gives a token that is good to send now.
   *
   * @throws {GuestUnavailableError}
   */
  ensureGuest(): Promise<string>;
  /**
   * The token of the user the device already holds, for the header of a
   * request; `null` when it holds none, or when its token cannot be had now.
   * It never makes a user and never throws: a request that needs no person is
   * sent without a token, and one that does is refused by the API.
   */
  currentToken(): Promise<string | null>;
}

export interface GuestIdentityParts {
  readonly configuration: () => FirebaseConfiguration | null;
  readonly keeping: GuestKeeping;
  readonly loadSdk: () => Promise<FirebaseSdk>;
}

interface Started {
  readonly sdk: FirebaseSdk;
  readonly auth: Auth;
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

function unavailable(error: unknown): GuestUnavailableError {
  if (error instanceof GuestUnavailableError) return error;
  const reason = codeOf(error) === 'auth/network-request-failed' ? 'unreachable' : 'failed';
  return new GuestUnavailableError(reason, { cause: error });
}

/** Loads Firebase, starts its Authentication over `keeping` and waits for the user it kept. */
async function startFirebase(
  configuration: FirebaseConfiguration,
  keeping: GuestKeeping,
  loadSdk: () => Promise<FirebaseSdk>,
): Promise<Started> {
  const sdk = await loadSdk();
  // Gives back the application that is running when the options are the same.
  const app = sdk.app.initializeApp({
    projectId: configuration.projectId,
    apiKey: configuration.apiKey,
  });

  let auth: Auth;
  try {
    auth = sdk.auth.initializeAuth(app, { persistence: keeping.persistence(sdk.auth) });
  } catch (error) {
    // In development this module is evaluated again when a file changes, while
    // Firebase keeps running: its Authentication is the one started before.
    if (codeOf(error) !== 'auth/already-initialized') throw error;
    auth = sdk.auth.getAuth(app);
  }
  if (configuration.authEmulatorUrl !== null) {
    // Without the option the SDK draws a banner of its own over the page.
    sdk.auth.connectAuthEmulator(auth, configuration.authEmulatorUrl, { disableWarnings: true });
  }

  await auth.authStateReady();
  return { sdk, auth };
}

/**
 * The Guest of this device (ADR-0019, point 1): an anonymous Firebase user
 * that comes into being at the first action the server must remember, and at
 * no moment before it. Nothing here runs until one of the two functions is
 * called, and `currentToken` does not even load Firebase on a device that
 * holds nobody — so opening the application or a page creates nothing to
 * store and nothing to limit (ADR-0028, point 5).
 */
export function createGuestIdentity({
  configuration,
  keeping,
  loadSdk,
}: GuestIdentityParts): GuestIdentity {
  let started: Promise<Started> | null = null;
  let making: Promise<string> | null = null;
  let noted: boolean | null = null;

  const start = (configured: FirebaseConfiguration): Promise<Started> => {
    started ??= startFirebase(configured, keeping, loadSdk).catch((error: unknown) => {
      // A start that failed is tried again by the next call.
      started = null;
      throw error;
    });
    return started;
  };

  const note = async (holdsPerson: boolean): Promise<void> => {
    if (noted === holdsPerson) return;
    noted = holdsPerson;
    await keeping.note(holdsPerson);
  };

  const make = async (): Promise<string> => {
    if (!keeping.present()) throw new GuestUnavailableError('not-on-device');
    const configured = configuration();
    if (configured === null) throw new GuestUnavailableError('not-configured');

    try {
      const { sdk, auth } = await start(configured);
      const user = auth.currentUser ?? (await sdk.auth.signInAnonymously(auth)).user;
      await note(true);
      return await user.getIdToken();
    } catch (error) {
      throw unavailable(error);
    }
  };

  return {
    ensureGuest() {
      // Two actions at the same moment share one sign-in: two would make two users.
      making ??= make().finally(() => {
        making = null;
      });
      return making;
    },

    async currentToken() {
      try {
        if (making !== null) return await making;

        const configured = configuration();
        if (configured === null || !keeping.present()) return null;
        // Before Firebase has started, the device itself says whether it is worth starting.
        if (started === null && !(await keeping.mayHoldPerson())) return null;

        const { auth } = await start(configured);
        const user = auth.currentUser;
        await note(user !== null);
        return user === null ? null : await user.getIdToken();
      } catch {
        return null;
      }
    },
  };
}
