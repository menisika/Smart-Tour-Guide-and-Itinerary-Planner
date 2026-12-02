import type * as FirebaseApp from 'firebase/app';
import type * as FirebaseAuth from 'firebase/auth';

/** The two modules of the Firebase SDK the identity calls. */
export interface FirebaseSdk {
  readonly app: typeof FirebaseApp;
  readonly auth: typeof FirebaseAuth;
}

/**
 * Loads the SDK at the moment it is first needed. The imports above are types
 * and load nothing; these two are the only place the application names the
 * SDK, so a page that was only opened — and a page rendered on the server —
 * never evaluates it.
 */
export async function loadFirebaseSdk(): Promise<FirebaseSdk> {
  const [app, auth] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  return { app, auth };
}
