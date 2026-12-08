import {
  currentRouteVersion,
  routeVersionSchema,
  type AppendJournalEntry,
  type JournalEntryDraft,
  type RouteEntry,
  type RouteVersion,
} from '@promenade/contracts';

import type { SqlDatabase } from '../../storage/sql-database';
import type { RouteCollection } from './collection-type';
import {
  copiedEntry,
  type CopySource,
  deletedEntry,
  lastSavedFirst,
  renamedEntry,
  savedRouteOf,
  STREAM,
  versionCreatedEntry,
  versionEditedEntry,
} from './saved-route';

interface RouteRow {
  readonly route_id: string;
  readonly name: string | null;
  readonly renamed_at: number | null;
  readonly saved_at: number;
  readonly current_version_id: string;
  readonly deleted_at: number | null;
}

interface VersionRow {
  readonly body: string;
}

export interface DeviceCollectionParts {
  readonly database: SqlDatabase;
  /** Writes an entry to the journal of the device, inside the transaction it is called in. */
  readonly append: AppendJournalEntry;
  /** Told after an action and its entry are kept: the journal's sender may run. It must not throw. */
  readonly written?: () => void;
  /** Whole seconds since the Unix epoch. */
  readonly now?: () => number;
}

const secondsNow = () => Math.floor(Date.now() / 1000);

function draftOf(entry: RouteEntry): JournalEntryDraft {
  return {
    stream: STREAM,
    outingId: null,
    type: entry.type,
    version: entry.version,
    payload: entry.payload,
  };
}

function versionOf(row: VersionRow): RouteVersion | null {
  try {
    const parsed = routeVersionSchema.safeParse(JSON.parse(row.body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Keeps saved Routes in the device database (`EDT-6`, `ACC-2`): the tables
 * `route_version` and `saved_route` of migration 4. An action and its one
 * journal entry are written in one transaction, so that a saved Route is its
 * rows and its entry or nothing, and the sender delivers the entry later,
 * exactly once (ADR-0017). Nothing here asks the network for anything.
 */
export function deviceCollection({
  database,
  append,
  written = () => undefined,
  now = secondsNow,
}: DeviceCollectionParts): RouteCollection {
  async function versionsOf(routeId: string): Promise<RouteVersion[]> {
    const rows = await database.getAllAsync<VersionRow>(
      'SELECT body FROM route_version WHERE route_id = ? ORDER BY created_at, version_id',
      [routeId],
    );
    return rows.flatMap((row) => {
      const version = versionOf(row);
      return version === null ? [] : [version];
    });
  }

  async function rowOf(routeId: string): Promise<RouteRow | null> {
    return database.getFirstAsync<RouteRow>('SELECT * FROM saved_route WHERE route_id = ?', [
      routeId,
    ]);
  }

  /** Runs `change` and writes `entry` with it, or neither. */
  async function kept(task: () => Promise<boolean>, entry: () => RouteEntry): Promise<boolean> {
    const outcome = { changed: false };
    await database.withTransactionAsync(async () => {
      outcome.changed = await task();
      if (outcome.changed) await append(database, draftOf(entry()));
    });
    if (outcome.changed) written();
    return outcome.changed;
  }

  /** Keeps a version, and with it the Route when this is its first, and writes `entry` with it; once. */
  async function keepVersion(version: RouteVersion, entry: () => RouteEntry): Promise<void> {
    await kept(async () => {
      const known = await database.getFirstAsync<{ version_id: string }>(
        'SELECT version_id FROM route_version WHERE version_id = ?',
        [version.versionId],
      );
      if (known !== null) return false;
      await database.runAsync(
        `INSERT INTO route_version (version_id, route_id, parent_version_id, created_at, body)
         VALUES (?, ?, ?, ?, ?)`,
        [
          version.versionId,
          version.routeId,
          version.parentVersionId,
          version.createdAt,
          JSON.stringify(version),
        ],
      );
      const all = await versionsOf(version.routeId);
      const current = currentRouteVersion(all) ?? version;
      if ((await rowOf(version.routeId)) === null) {
        await database.runAsync(
          `INSERT INTO saved_route (route_id, name, renamed_at, saved_at, current_version_id, deleted_at)
           VALUES (?, NULL, NULL, ?, ?, NULL)`,
          [version.routeId, Math.min(...all.map((one) => one.createdAt)), current.versionId],
        );
      } else {
        await database.runAsync(
          'UPDATE saved_route SET current_version_id = ? WHERE route_id = ?',
          [current.versionId, version.routeId],
        );
      }
      return true;
    }, entry);
  }

  return {
    save(version, edit) {
      return keepVersion(version, () =>
        edit === undefined ? versionCreatedEntry(version) : versionEditedEntry(version, edit),
      );
    },

    copy(version, from: CopySource) {
      return keepVersion(version, () => copiedEntry(version, from));
    },

    async collection() {
      const rows = await database.getAllAsync<RouteRow>(
        'SELECT * FROM saved_route WHERE deleted_at IS NULL',
        [],
      );
      const routes = [];
      for (const row of rows) {
        const saved = savedRouteOf(
          row.route_id,
          row.name,
          row.saved_at,
          await versionsOf(row.route_id),
        );
        if (saved !== null) routes.push(saved);
      }
      return { routes: routes.sort(lastSavedFirst) };
    },

    async open(routeId) {
      const row = await rowOf(routeId);
      if (row === null) return null;
      if (row.deleted_at !== null) return null;
      const body = await database.getFirstAsync<VersionRow>(
        'SELECT body FROM route_version WHERE version_id = ?',
        [row.current_version_id],
      );
      return body === null ? null : versionOf(body);
    },

    versions: versionsOf,

    async rename(routeId, name) {
      const row = await rowOf(routeId);
      if (row === null) return 'unknown';
      if (row.deleted_at !== null) return 'unknown';
      if (row.name === name) return 'unchanged';
      // The name with the latest time stands: a rename here is never earlier than the name it replaces.
      const renamedAt = Math.max(now(), row.renamed_at ?? 0);
      await kept(
        async () => {
          await database.runAsync(
            'UPDATE saved_route SET name = ?, renamed_at = ? WHERE route_id = ?',
            [name, renamedAt, routeId],
          );
          return true;
        },
        () => renamedEntry(routeId, name, renamedAt),
      );
      return 'renamed';
    },

    async remove(routeId) {
      const row = await rowOf(routeId);
      if (row === null) return 'unknown';
      if (row.deleted_at !== null) return 'unknown';
      const deletedAt = now();
      await kept(
        async () => {
          // The versions stay: Outings are bound to them (§4.6).
          await database.runAsync('UPDATE saved_route SET deleted_at = ? WHERE route_id = ?', [
            deletedAt,
            routeId,
          ]);
          return true;
        },
        () => deletedEntry(routeId, deletedAt),
      );
      return 'deleted';
    },
  };
}
