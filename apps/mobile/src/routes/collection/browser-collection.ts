import {
  currentRouteVersion,
  routeEntrySchema,
  routeVersionSchema,
  type RouteEntry,
  type RouteVersion,
} from '@promenade/contracts';

import type { RouteCollection } from './collection-type';
import {
  announceLinesTaken,
  lacksLines,
  linesFromServer,
  type ServerVersionRead,
  withServerLines,
} from './server-lines';
import {
  copiedEntry,
  deletedEntry,
  lastSavedFirst,
  renamedEntry,
  savedRouteOf,
  versionCreatedEntry,
  versionEditedEntry,
} from './saved-route';

/** The keys of the saved Routes and of what has not reached the server, in the local storage of the browser. */
export const ROUTES_STORAGE_KEY = 'promenade.routes';
export const ROUTES_PENDING_STORAGE_KEY = 'promenade.routes.pending';

/** The part of the browser's storage the collection uses. */
export interface KeptStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * How the server took an action sent straight to it (`routeActionEndpoint`):
 *
 * - `applied` — it is applied, or was already: the same action again changes nothing;
 * - `rejected` — the server will never apply it (the stored request it names is gone,
 *   the Route is unknown to it): kept, and every later action of that Route waits behind it;
 * - `later` — no answer, no person yet, too many requests: try again later.
 */
export type RouteActionAnswer = 'applied' | 'rejected' | 'later';

/** Sends one action to the server. It throws for nothing the network does. */
export type RouteActionSender = (entry: RouteEntry) => Promise<RouteActionAnswer>;

interface KeptRoute {
  readonly name: string | null;
  readonly renamedAt: number | null;
  readonly savedAt: number;
  readonly deletedAt: number | null;
}
interface Kept {
  readonly routes: Readonly<Record<string, KeptRoute>>;
  readonly versions: readonly RouteVersion[];
}
interface PendingAction {
  readonly id: number;
  readonly entry: RouteEntry;
  /** The server refused it for good: it is kept, and its Route's later actions wait behind it. */
  readonly held?: boolean;
}
type Pending = readonly PendingAction[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What lies under `ROUTES_STORAGE_KEY`; what does not hold to the contract is left out. */
function keptOf(value: unknown): Kept {
  if (!isRecord(value) || !isRecord(value.routes) || !Array.isArray(value.versions)) {
    return EMPTY;
  }
  const routes: Record<string, KeptRoute> = {};
  for (const [routeId, route] of Object.entries(value.routes)) {
    if (!isRecord(route)) continue;
    const { name, renamedAt, savedAt, deletedAt } = route;
    if (
      (typeof name === 'string' || name === null) &&
      (typeof renamedAt === 'number' || renamedAt === null) &&
      typeof savedAt === 'number' &&
      (typeof deletedAt === 'number' || deletedAt === null)
    ) {
      routes[routeId] = { name, renamedAt, savedAt, deletedAt };
    }
  }
  const versions = (value.versions as unknown[]).flatMap((one) => {
    const parsed = routeVersionSchema.safeParse(one);
    return parsed.success ? [parsed.data] : [];
  });
  return { routes, versions };
}

/** What lies under `ROUTES_PENDING_STORAGE_KEY`. */
function pendingOf(value: unknown): Pending {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).flatMap((one): PendingAction[] => {
    if (!isRecord(one) || typeof one.id !== 'number') return [];
    const entry = routeEntrySchema.safeParse(one.entry);
    if (!entry.success) return [];
    return [{ id: one.id, entry: entry.data, ...(one.held === true ? { held: true } : {}) }];
  });
}

const EMPTY: Kept = { routes: {}, versions: [] };

export interface BrowserCollectionParts {
  readonly storage: () => KeptStorage;
  /** Where saves, renames and deletes are sent; the web has no journal. */
  readonly send: RouteActionSender;
  /** Whole seconds since the Unix epoch. */
  readonly now?: () => number;
  /** Where a version is read from the server, to take in its walking lines; without it none is taken. */
  readonly read?: ServerVersionRead;
}

const secondsNow = () => Math.floor(Date.now() / 1000);

/**
 * Keeps saved Routes in the browser, as the Profile is kept (the owner's
 * decision of 4 December 2026): the public web has no device database
 * (ADR-0007, point 1), so the collection lies in the local storage and a saved
 * Route opens with the network off (`ACC-2`).
 *
 * Each action is kept first, and then sent straight to the server. What could
 * not be sent stays in a list beside the collection and goes again when the
 * collection is read — the server applies the same action once however often
 * it arrives. Nothing is dropped without the server's word. Once the server
 * has applied a version an edit made here, the version is read back and takes
 * in the walking lines the server drew for its legs (ADR-0009, point 5).
 */
export function browserCollection({
  storage,
  send,
  now = secondsNow,
  read: fromServer,
}: BrowserCollectionParts): RouteCollection & {
  /** Sends what has not reached the server, in order. Never throws. */
  readonly flush: () => Promise<void>;
  /** How many actions wait to be sent. */
  readonly pendingCount: () => number;
} {
  function read(): Kept {
    const text = storage().getItem(ROUTES_STORAGE_KEY);
    if (text === null) return EMPTY;
    return keptOf(JSON.parse(text));
  }

  function readPending(): Pending {
    const text = storage().getItem(ROUTES_PENDING_STORAGE_KEY);
    if (text === null) return [];
    return pendingOf(JSON.parse(text));
  }

  /** Keeps both at once, or throws before either is changed. */
  function write(kept: Kept, pending: Pending): void {
    const store = storage();
    const before = store.getItem(ROUTES_STORAGE_KEY);
    store.setItem(ROUTES_STORAGE_KEY, JSON.stringify(kept));
    try {
      store.setItem(ROUTES_PENDING_STORAGE_KEY, JSON.stringify(pending));
    } catch (error) {
      // An action kept without its sending would never reach the server.
      if (before !== null) store.setItem(ROUTES_STORAGE_KEY, before);
      throw error;
    }
  }

  const versionsOf = (kept: Kept, routeId: string) =>
    kept.versions
      .filter((version) => version.routeId === routeId)
      .sort((a, b) => a.createdAt - b.createdAt || (a.versionId < b.versionId ? -1 : 1));

  let sending: Promise<void> | null = null;

  /** Sends what waits, in order, until the network fails or nothing is left; whether the server applied any. */
  async function drain(): Promise<boolean> {
    let applied = false;
    for (;;) {
      const waiting = readPending();
      // A Route the server refused for good keeps its later actions behind it.
      const held = new Set(
        waiting.filter((item) => item.held === true).map((item) => item.entry.payload.routeId),
      );
      const next = waiting.find((item) => !held.has(item.entry.payload.routeId));
      if (next === undefined) return applied;
      let answer: RouteActionAnswer;
      try {
        answer = await send(next.entry);
      } catch {
        answer = 'later';
      }
      if (answer === 'later') return applied;
      if (answer === 'applied') applied = true;
      const rest = readPending();
      write(
        read(),
        answer === 'applied'
          ? rest.filter((item) => item.id !== next.id)
          : rest.map((item) => (item.id === next.id ? { ...item, held: true } : item)),
      );
    }
  }

  let again = false;
  /** Whether a call was made while the pass ran. */
  const asked = () => again;

  /** Sends what waits, one pass at a time; a call made during a pass makes it look once more before it ends. */
  function flush(): Promise<void> {
    if (sending !== null) {
      again = true;
      return sending;
    }
    sending = (async () => {
      let applied = false;
      do {
        again = false;
        if (await drain().catch(() => false)) applied = true;
      } while (asked());
      // The server holds a version it did not hold: its lines may now be had.
      if (applied) await takeLines();
    })().finally(() => {
      sending = null;
    });
    return sending;
  }

  /** The versions whose action waits to be sent, or was refused for good: the server does not hold them. */
  function waitingVersions(): ReadonlySet<string> {
    return new Set(
      readPending().flatMap((item) =>
        'versionId' in item.entry.payload ? [item.entry.payload.versionId] : [],
      ),
    );
  }

  async function takeLines(routeId?: string): Promise<readonly RouteVersion[]> {
    if (fromServer === undefined) return [];
    try {
      const kept = read();
      const waiting = waitingVersions();
      const lacking = kept.versions.filter(
        (version) =>
          (routeId === undefined || version.routeId === routeId) &&
          kept.routes[version.routeId]?.deletedAt === null &&
          lacksLines(version) &&
          !waiting.has(version.versionId),
      );
      if (lacking.length === 0) return [];
      const drawn = await linesFromServer(lacking, fromServer);
      // Kept over what the storage holds now: an action kept meanwhile stays.
      const now = read();
      const taken: RouteVersion[] = [];
      const versions = now.versions.map((version) => {
        const lines = drawn.find((one) => one.versionId === version.versionId);
        const merged = lines === undefined ? null : withServerLines(version, lines);
        if (merged === null) return version;
        taken.push(merged);
        return merged;
      });
      if (taken.length === 0) return [];
      storage().setItem(ROUTES_STORAGE_KEY, JSON.stringify({ ...now, versions }));
      announceLinesTaken(taken);
      return taken;
    } catch {
      // A storage the browser refuses takes nothing in now; the next call asks again.
      return [];
    }
  }

  /** Keeps a change and its action; the sending is not waited for. */
  function keep(kept: Kept, entry: RouteEntry): void {
    const pending = readPending();
    const id = pending.reduce((last, item) => Math.max(last, item.id), 0) + 1;
    write(kept, [...pending, { id, entry }]);
    void flush();
  }

  /** Keeps a version, and with it the Route when this is its first, and its action; once. */
  function keepVersion(version: RouteVersion, entry: RouteEntry): void {
    const kept = read();
    if (kept.versions.some((one) => one.versionId === version.versionId)) return;
    const known = kept.routes[version.routeId];
    keep(
      {
        routes: {
          ...kept.routes,
          [version.routeId]: known ?? {
            name: null,
            renamedAt: null,
            savedAt: version.createdAt,
            deletedAt: null,
          },
        },
        versions: [...kept.versions, version],
      },
      entry,
    );
  }

  return {
    save(version, edit) {
      return run(() => {
        keepVersion(
          version,
          edit === undefined ? versionCreatedEntry(version) : versionEditedEntry(version, edit),
        );
      });
    },

    copy(version, from) {
      return run(() => {
        keepVersion(version, copiedEntry(version, from));
      });
    },

    collection() {
      return run(() => {
        void flush();
        const kept = read();
        const routes = [];
        for (const [routeId, route] of Object.entries(kept.routes)) {
          if (route.deletedAt !== null) continue;
          const saved = savedRouteOf(routeId, route.name, route.savedAt, versionsOf(kept, routeId));
          if (saved !== null) routes.push(saved);
        }
        return { routes: routes.sort(lastSavedFirst) };
      });
    },

    open(routeId) {
      return run(() => {
        const kept = read();
        const route = kept.routes[routeId];
        if (route === undefined) return null;
        if (route.deletedAt !== null) return null;
        return currentRouteVersion(versionsOf(kept, routeId));
      });
    },

    versions(routeId) {
      return run(() => versionsOf(read(), routeId));
    },

    rename(routeId, name) {
      return run(() => {
        const kept = read();
        const route = kept.routes[routeId];
        if (route === undefined) return 'unknown';
        if (route.deletedAt !== null) return 'unknown';
        if (route.name === name) return 'unchanged';
        const renamedAt = Math.max(now(), route.renamedAt ?? 0);
        keep(
          { ...kept, routes: { ...kept.routes, [routeId]: { ...route, name, renamedAt } } },
          renamedEntry(routeId, name, renamedAt),
        );
        return 'renamed';
      });
    },

    remove(routeId) {
      return run(() => {
        const kept = read();
        const route = kept.routes[routeId];
        if (route === undefined) return 'unknown';
        if (route.deletedAt !== null) return 'unknown';
        const deletedAt = now();
        keep(
          { ...kept, routes: { ...kept.routes, [routeId]: { ...route, deletedAt } } },
          deletedEntry(routeId, deletedAt),
        );
        return 'deleted';
      });
    },

    takeLines,
    flush,
    pendingCount: () => readPending().length,
  };
}

/** Runs a step that may throw, as a promise: a browser that refuses its storage fails the action. */
function run<Result>(step: () => Result): Promise<Result> {
  try {
    return Promise.resolve(step());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}
