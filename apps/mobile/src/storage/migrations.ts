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
  {
    version: 3,
    name: 'the journal',
    // Every action is written here first and sent from here, in order, until
    // the server acknowledges it (ADR-0017, points 1 and 2); the sender is
    // `apps/mobile/src/journal`, and the interface it keeps is
    // `JournalSqlDatabase` of `@promenade/contracts`.
    //
    // - `journal_device` holds the identifier of this installation, a UUID
    //   made here, with the table, so that no entry can exist without it.
    // - `journal_stream` holds the last sequence number given in each stream,
    //   which outlives the entries it numbered: numbers are never reused.
    // - `journal_entry` holds the envelope of each entry not yet
    //   acknowledged; `payload` is its JSON. `refused_code` is the code the
    //   server last refused it with, kept while the entry waits.
    sql: `
      CREATE TABLE journal_device (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        device_id TEXT NOT NULL CHECK (length(device_id) = 36)
      ) STRICT;

      INSERT INTO journal_device (id, device_id) VALUES (
        1,
        lower(hex(randomblob(4))) || '-' ||
        lower(hex(randomblob(2))) || '-4' ||
        substr(lower(hex(randomblob(2))), 2) || '-' ||
        substr('89ab', 1 + (random() & 3), 1) ||
        substr(lower(hex(randomblob(2))), 2) || '-' ||
        lower(hex(randomblob(6)))
      );

      CREATE TABLE journal_stream (
        stream TEXT PRIMARY KEY NOT NULL,
        last_sequence INTEGER NOT NULL CHECK (last_sequence >= 1)
      ) STRICT, WITHOUT ROWID;

      CREATE TABLE journal_entry (
        stream TEXT NOT NULL,
        sequence INTEGER NOT NULL CHECK (sequence >= 1),
        device_id TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        entry_version INTEGER NOT NULL CHECK (entry_version >= 1),
        outing_id TEXT,
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        written_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        refused_code TEXT,
        PRIMARY KEY (stream, sequence)
      ) STRICT, WITHOUT ROWID;
    `,
  },
  {
    version: 4,
    name: 'saved Routes',
    // A saved Route opens from here with no network (`ACC-2`).
    //
    // - `route_version` holds every version of a Route this device has made
    //   or read, as `RouteVersion` of `@promenade/contracts` writes it in
    //   `body`; a field a later step adds to a version needs no new step here.
    //   `parent_version_id` names a version that may not be on this device.
    // - `saved_route` holds one row per Route this device knows. The
    //   collection is the rows whose `deleted_at` is null: a deleted Route
    //   leaves it and keeps its versions (`EDT-6`, §4.6). `name` is null for a
    //   Route the person has not named; `renamed_at` is when the name was
    //   given, so that the later of two renames stands. `current_version_id`
    //   is the version the Route opens as (`currentRouteVersion`).
    //
    // Times are whole seconds since the Unix epoch, as in the entries.
    sql: `
      CREATE TABLE route_version (
        version_id TEXT PRIMARY KEY NOT NULL,
        route_id TEXT NOT NULL,
        parent_version_id TEXT,
        created_at INTEGER NOT NULL CHECK (created_at >= 0),
        body TEXT NOT NULL CHECK (json_valid(body))
      ) STRICT;

      CREATE INDEX route_version_by_route ON route_version (route_id);

      CREATE TABLE saved_route (
        route_id TEXT PRIMARY KEY NOT NULL,
        name TEXT,
        renamed_at INTEGER CHECK (renamed_at >= 0),
        saved_at INTEGER NOT NULL CHECK (saved_at >= 0),
        current_version_id TEXT NOT NULL,
        deleted_at INTEGER CHECK (deleted_at >= 0)
      ) STRICT, WITHOUT ROWID;
    `,
  },
];
