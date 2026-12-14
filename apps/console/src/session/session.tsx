import {
  consoleMeEndpoint,
  type Endpoint,
  type InternalRole,
  type ResponseOf,
} from '@promenade/contracts';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { ApiFailure, type Asked, ask } from '../api/ask.ts';
import type { IdentityClient, SignedInPerson } from './firebase-sdk.ts';

/**
 * Where a person stands with the console (`ACC-9`; ADR-0019, point 6):
 *
 * - `starting` — the sign-in is being read;
 * - `unconfigured` — the build names no Firebase project: nobody can sign in;
 * - `signed-out` — the sign-in page; `failed` when the last attempt did not end;
 * - `checking` — signed in, and the API is asked which roles the person holds;
 * - `refused` — the person holds no internal role: the console shows nothing
 *   of the base, and the API logged the refusal at `at`;
 * - `unreachable` — the API did not answer;
 * - `open` — the roles the database gives the person: what the console opens.
 *
 * The token's claim names the roles too, mirrored from the database: it
 * chooses what is drawn while the API is asked, and nothing else.
 */
export type Access =
  | { readonly kind: 'starting' }
  | { readonly kind: 'unconfigured' }
  | { readonly kind: 'signed-out'; readonly failed: boolean }
  | { readonly kind: 'checking'; readonly person: SignedInPerson }
  | { readonly kind: 'refused'; readonly person: SignedInPerson; readonly at: Date }
  | { readonly kind: 'unreachable'; readonly person: SignedInPerson }
  | {
      readonly kind: 'open';
      readonly person: SignedInPerson;
      readonly roles: readonly InternalRole[];
    };

export interface Session {
  readonly access: Access;
  readonly signIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** Asks the API again after it did not answer. */
  readonly retry: () => void;
  /** Asks an endpoint as the person signed in. */
  readonly ask: <E extends Endpoint>(
    endpoint: E,
    asked?: Asked,
    signal?: AbortSignal,
  ) => Promise<ResponseOf<E>>;
}

const SessionContext = createContext<Session | null>(null);

/** The session of the console: who is signed in, and what the API opens to them. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === null) throw new Error('useSession() is used outside <SessionProvider>.');
  return session;
}

const sameRoles = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((role) => b.includes(role));

export function SessionProvider({
  identity,
  children,
}: {
  /** The identity client, `null` for a build with no Firebase project. */
  readonly identity: () => Promise<IdentityClient | null>;
  readonly children: ReactNode;
}) {
  const [access, setAccess] = useState<Access>({ kind: 'starting' });
  const [client, setClient] = useState<IdentityClient | null>(null);
  const [attempt, setAttempt] = useState(0);
  const failedRef = useRef(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let ended = false;
    void identity().then(
      (loaded) => {
        if (ended) return;
        if (loaded === null) {
          setAccess({ kind: 'unconfigured' });
          return;
        }
        setClient(loaded);
        stop = loaded.watch((person) => {
          setAccess(
            person === null
              ? { kind: 'signed-out', failed: failedRef.current }
              : { kind: 'checking', person },
          );
        });
      },
      () => {
        if (!ended) setAccess({ kind: 'unconfigured' });
      },
    );
    return () => {
      ended = true;
      stop?.();
    };
  }, [identity]);

  // Once a person is signed in, the API says which roles the database gives them.
  const checking = access.kind === 'checking' ? access.person : null;
  useEffect(() => {
    if (checking === null || client === null) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const me = await ask(consoleMeEndpoint, {}, await client.token(), controller.signal);
        // The claim catches up with the database at the next token.
        if (!sameRoles(me.roles, checking.claimedRoles)) await client.token(true);
        if (!controller.signal.aborted)
          setAccess({ kind: 'open', person: checking, roles: me.roles });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiFailure && error.code === 'access.refused') {
          setAccess({ kind: 'refused', person: checking, at: new Date() });
        } else if (error instanceof ApiFailure && error.code === 'access.unauthenticated') {
          await client.signOut();
        } else {
          setAccess({ kind: 'unreachable', person: checking });
        }
      }
    })();
    return () => {
      controller.abort();
    };
  }, [checking, client, attempt]);

  const signIn = useCallback(async () => {
    if (client === null) return;
    failedRef.current = false;
    try {
      await client.signInWithGoogle();
    } catch {
      failedRef.current = true;
      setAccess({ kind: 'signed-out', failed: true });
    }
  }, [client]);

  const signOut = useCallback(async () => {
    failedRef.current = false;
    await client?.signOut();
  }, [client]);

  const retry = useCallback(() => {
    setAccess((now) =>
      now.kind === 'unreachable' ? { kind: 'checking', person: now.person } : now,
    );
    setAttempt((count) => count + 1);
  }, []);

  const askAsPerson = useCallback(
    async <E extends Endpoint>(endpoint: E, asked: Asked = {}, signal?: AbortSignal) =>
      ask(endpoint, asked, (await client?.token()) ?? null, signal),
    [client],
  );

  const session = useMemo(
    () => ({ access, signIn, signOut, retry, ask: askAsPerson }),
    [access, signIn, signOut, retry, askAsPerson],
  );
  return <SessionContext value={session}>{children}</SessionContext>;
}

/** A fixed session, for a test or a page that shows a screen as it would stand. */
export function FixedSession({
  session,
  children,
}: {
  readonly session: Session;
  readonly children: ReactNode;
}) {
  return <SessionContext value={session}>{children}</SessionContext>;
}
