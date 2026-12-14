import { type InternalRole, rolesOfClaims } from '@promenade/contracts';

import type { FirebaseConfiguration } from './firebase-config.ts';

/** The person signed in to the console, as Firebase holds them. */
export interface SignedInPerson {
  /** The identifier of the account: the person's identity on the server, which records of theirs name. */
  readonly personId: string;
  /** What the account calls itself: its display name, else its address. */
  readonly name: string;
  /** The address of the account; `null` for one that has none. */
  readonly address: string | null;
  /** The roles the claims of the token name: they shape what the console shows, and nothing else (ADR-0019, point 6). */
  readonly claimedRoles: readonly InternalRole[];
}

/** What the console does with Firebase Authentication: no screen names the SDK. */
export interface IdentityClient {
  /** Calls back with the person signed in, or `null`, at once and on every change; answers how to stop. */
  watch(listener: (person: SignedInPerson | null) => void): () => void;
  /** Signs in through Google in a window of its own; rejects when the person closes it. */
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  /** A token good to send, fetched again when `fresh`; `null` when nobody is signed in. */
  token(fresh?: boolean): Promise<string | null>;
}

/**
 * Firebase Authentication over its own SDK, loaded only when the console
 * starts: the components page and the tests never load it.
 */
export async function firebaseIdentity(
  configuration: FirebaseConfiguration,
): Promise<IdentityClient> {
  const [{ initializeApp }, auth] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
  ]);
  const app = initializeApp(
    {
      projectId: configuration.projectId,
      apiKey: configuration.apiKey,
      authDomain: `${configuration.projectId}.firebaseapp.com`,
    },
    'promenade-console',
  );
  const client = auth.getAuth(app);
  if (configuration.emulatorUrl !== null) {
    auth.connectAuthEmulator(client, configuration.emulatorUrl, { disableWarnings: true });
  }

  const personOf = async (user: import('firebase/auth').User): Promise<SignedInPerson> => {
    const result = await auth.getIdTokenResult(user);
    return {
      personId: user.uid,
      name: user.displayName ?? user.email ?? '',
      address: user.email,
      claimedRoles: rolesOfClaims(result.claims),
    };
  };

  return {
    watch: (listener) =>
      auth.onIdTokenChanged(client, (user) => {
        if (user === null) listener(null);
        else {
          void personOf(user).then(listener, () => {
            listener(null);
          });
        }
      }),
    signInWithGoogle: async () => {
      await auth.signInWithPopup(client, new auth.GoogleAuthProvider());
    },
    signOut: () => auth.signOut(client),
    token: async (fresh = false) =>
      client.currentUser === null ? null : client.currentUser.getIdToken(fresh),
  };
}
