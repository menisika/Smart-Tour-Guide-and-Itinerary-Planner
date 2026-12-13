import type { SqlDatabase } from '../../storage/sql-database';

/**
 * The log of the device check (S1.3-11): what the check reads after a walk.
 * It is a database file of its own, `outing-check.db`, beside the device
 * database and apart from it, so that the check build adds nothing to the
 * structure of the product's data. It stays on the phone until the person
 * exports it by hand.
 *
 * Nothing in it is a position: fixes are logged as the gaps between them and
 * a line a minute of how many came and how sure they were; Places by their
 * identifiers in the test area.
 */
export const CHECK_DATABASE_NAME = 'outing-check.db';

/**
 * What a line of the log is about:
 *
 * - `check` — the build and the settings, at each Start;
 * - `session` — the location session: started, refused, failed, stopped, and what it says;
 * - `app` — the application went behind the lock screen or came back;
 * - `fix-gap`, `fix-minute` — the stream of fixes;
 * - `trigger` — an event of the trigger rules, with whether the application was in front;
 * - `auto-start` — a Story the engine started by itself, and whether the player took it;
 * - `audio` — the player: playing, paused, finished, skipped, and its errors;
 * - `focus` — a change of the audio from outside the application;
 * - `battery` — the charge, every five minutes of fixes;
 * - `planner` — a timing of the planner;
 * - `person` — what the person pressed on the screen of the check.
 */
export type CheckKind =
  | 'check'
  | 'session'
  | 'app'
  | 'fix-gap'
  | 'fix-minute'
  | 'trigger'
  | 'auto-start'
  | 'audio'
  | 'focus'
  | 'battery'
  | 'planner'
  | 'person';

export type CheckValue = string | number | boolean | null | readonly string[] | readonly number[];

export interface CheckEntry {
  readonly atMs: number;
  readonly kind: CheckKind;
  readonly detail: Readonly<Record<string, CheckValue>>;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS check_entry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at_ms INTEGER NOT NULL,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS check_setting (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
`;

interface EntryRow {
  readonly at_ms: number;
  readonly kind: string;
  readonly detail: string;
}

export interface CheckLog {
  /** Adds a line; a line that cannot be written is said on the console, never thrown. */
  append(entry: CheckEntry): Promise<void>;
  /** The latest lines, newest first. */
  recent(count: number): Promise<CheckEntry[]>;
  /** How many lines the log holds. */
  count(): Promise<number>;
  /** Every line, oldest first: one JSON object a line, as it is exported. */
  exportText(): Promise<string>;
  /** Empties the log, before a new walk. */
  clear(): Promise<void>;
  /** A setting of the check, kept with its log. */
  setting(key: string): Promise<string | null>;
  keep(key: string, value: string): Promise<void>;
}

function entryOf(row: EntryRow): CheckEntry {
  return {
    atMs: row.at_ms,
    kind: row.kind as CheckKind,
    detail: JSON.parse(row.detail) as CheckEntry['detail'],
  };
}

/** One line of the exported log. */
export function lineOf(entry: CheckEntry): string {
  return JSON.stringify({
    at: new Date(entry.atMs).toISOString(),
    kind: entry.kind,
    ...entry.detail,
  });
}

/** The log over its database, which it brings to its structure first. */
export async function openCheckLog(database: SqlDatabase): Promise<CheckLog> {
  await database.execAsync(SCHEMA);

  return {
    append: async (entry) => {
      try {
        await database.runAsync('INSERT INTO check_entry (at_ms, kind, detail) VALUES (?, ?, ?)', [
          entry.atMs,
          entry.kind,
          JSON.stringify(entry.detail),
        ]);
      } catch (error) {
        console.warn('[outing-check] a line of the log was not written', error);
      }
    },
    recent: async (count) => {
      const rows = await database.getAllAsync<EntryRow>(
        'SELECT at_ms, kind, detail FROM check_entry ORDER BY id DESC LIMIT ?',
        [count],
      );
      return rows.map(entryOf);
    },
    count: async () => {
      const row = await database.getFirstAsync<{ readonly lines: number }>(
        'SELECT count(*) AS lines FROM check_entry',
        [],
      );
      return row?.lines ?? 0;
    },
    exportText: async () => {
      const rows = await database.getAllAsync<EntryRow>(
        'SELECT at_ms, kind, detail FROM check_entry ORDER BY id',
        [],
      );
      return rows.map((row) => `${lineOf(entryOf(row))}\n`).join('');
    },
    clear: async () => {
      await database.runAsync('DELETE FROM check_entry', []);
    },
    setting: async (key) => {
      const row = await database.getFirstAsync<{ readonly value: string }>(
        'SELECT value FROM check_setting WHERE key = ?',
        [key],
      );
      return row?.value ?? null;
    },
    keep: async (key, value) => {
      await database.runAsync(
        'INSERT INTO check_setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        [key, value],
      );
    },
  };
}
