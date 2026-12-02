/**
 * One step of the structure of the device database.
 *
 * Forward only: a step that has shipped is never edited, reordered or removed,
 * because phones in the field have already applied it. A mistake is corrected
 * by the next step. There is no way down: an application older than the data
 * it finds refuses to open it (`migrate`).
 */
export interface Migration {
  /** 1, 2, 3… with no gaps: the value of `PRAGMA user_version` once applied. */
  readonly version: number;
  /** What the step does, for the log and for the reader. */
  readonly name: string;
  readonly sql: string;
}

export const migrations: readonly Migration[] = [
  {
    version: 1,
    name: 'device settings',
    sql: `
      CREATE TABLE device_setting (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT, WITHOUT ROWID;
    `,
  },
  {
    version: 2,
    name: 'the Profile of the device',
    // One row: the device has one person. No row means the set-up of the
    // first launch has not been finished or skipped yet. A theme, a
    // Dealbreaker, a pace and the code of a language are open strings here
    // (`I18N-3`): a change of a list changes no structure, and what a newer
    // list no longer has is dropped when the row is read.
    sql: `
      CREATE TABLE profile (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        set_up TEXT NOT NULL,
        interests TEXT NOT NULL,
        dealbreakers TEXT NOT NULL,
        pace TEXT NOT NULL,
        story_language TEXT,
        updated_at TEXT NOT NULL
      ) STRICT;
    `,
  },
];
