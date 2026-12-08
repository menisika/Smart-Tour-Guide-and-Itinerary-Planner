/**
 * A stand-in for the API's journal intake and its saved Routes, for the
 * suite's own tests: the same endpoints and the same rules as the contract
 * gives them — a high-water mark per person, device and stream, advanced in
 * the transaction that applies the entries above it; the entries of saved
 * Routes applied idempotently — over a SQLite file, in a process the
 * tests kill with SIGKILL.
 *
 * It proves the suite, not the API: the suite must pass against it, and fail
 * against it when it is told to break one rule (`IntakeFault`).
 *
 * Started as `node --conditions=@promenade/source intake-process.ts <settings as JSON>`.
 */
import { DatabaseSync } from 'node:sqlite';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import {
  currentRouteVersion,
  editResultOf,
  journalBatchSchema,
  type JournalEnvelope,
  type KnownJournalEntry,
  readJournalEntry,
  type RouteVersion,
  sameEditResult,
  type SavedRoute,
} from '@promenade/contracts';
import { sampleRouteVersions } from '@promenade/contracts/testing';
import { applyLocalEdit } from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

import type { OfferedGround, StoredRequest } from '../entry-kind.ts';

/**
 * A rule the stand-in breaks when told to:
 *
 * - `lose-first-save` — the first Route saved is acknowledged and never kept;
 * - `collect-again` — a save applied again adds the Route to the collection
 *   once more, and the high-water mark of saved Routes is not kept.
 */
export type IntakeFault = 'lose-first-save' | 'collect-again';

export interface IntakeSettings {
  readonly port: number;
  readonly databasePath: string;
  readonly requests: readonly StoredRequest[];
  readonly fault: IntakeFault | null;
}

const settingsArgument = process.argv[2];
if (settingsArgument === undefined) throw new Error('Usage: intake-process.ts <settings as JSON>');
const settings = JSON.parse(settingsArgument) as IntakeSettings;

const database = new DatabaseSync(settings.databasePath);
database.exec(`
  CREATE TABLE IF NOT EXISTS mark (
    person TEXT NOT NULL, device TEXT NOT NULL, stream TEXT NOT NULL, applied INTEGER NOT NULL,
    PRIMARY KEY (person, device, stream)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS route (
    person TEXT NOT NULL, route_id TEXT NOT NULL, saved_at INTEGER NOT NULL,
    name TEXT, renamed_at INTEGER, deleted_at INTEGER,
    PRIMARY KEY (person, route_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS collection (person TEXT NOT NULL, route_id TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS version (
    person TEXT NOT NULL, version_id TEXT NOT NULL, route_id TEXT NOT NULL, parent_version_id TEXT,
    created_at INTEGER NOT NULL, request_id TEXT NOT NULL, option_number INTEGER NOT NULL,
    ground TEXT,
    PRIMARY KEY (person, version_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS fault_spent (fault TEXT PRIMARY KEY NOT NULL) STRICT;
`);

/** What every version reads as, besides what an entry says. */
const TEMPLATE: RouteVersion = (() => {
  const template = sampleRouteVersions(11, 20).find(
    (version) => version.route.origin === 'planner',
  );
  if (template === undefined) throw new Error('No sampled version was made by the planner.');
  return template;
})();

interface VersionRow {
  readonly version_id: string;
  readonly route_id: string;
  readonly parent_version_id: string | null;
  readonly created_at: number;
  readonly request_id: string;
  readonly option_number: number;
  /** The Route of the version and what its edits are computed with, as JSON; `null` where unknown. */
  readonly ground: string | null;
}

interface RouteRow {
  readonly route_id: string;
  readonly saved_at: number;
  readonly name: string | null;
  readonly renamed_at: number | null;
  readonly deleted_at: number | null;
}

function groundOfRow(row: VersionRow): OfferedGround | null {
  return row.ground === null ? null : (JSON.parse(row.ground) as OfferedGround);
}

function versionBody(row: VersionRow): RouteVersion {
  const ground = groundOfRow(row);
  // The Route the version holds where it is known; no line is drawn here.
  const route =
    ground === null
      ? {}
      : {
          route: ground.route,
          legLines: ground.route.legs.map(() => null),
          violations: [],
          places: [],
          breaks: [],
        };
  return {
    ...TEMPLATE,
    ...route,
    routeId: row.route_id,
    versionId: row.version_id,
    parentVersionId: row.parent_version_id,
    createdAt: row.created_at,
    requestId: row.request_id,
  };
}

function insertVersion(
  person: string,
  values: {
    readonly versionId: string;
    readonly routeId: string;
    readonly parentVersionId: string | null;
    readonly createdAt: number;
    readonly requestId: string;
    readonly optionNumber: number;
    readonly ground: OfferedGround | null;
  },
): void {
  database
    .prepare(
      'INSERT INTO version (person, version_id, route_id, parent_version_id, created_at, request_id, option_number, ground) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      person,
      values.versionId,
      values.routeId,
      values.parentVersionId,
      values.createdAt,
      values.requestId,
      values.optionNumber,
      values.ground === null ? null : JSON.stringify(values.ground),
    );
}

function versionsOf(person: string, routeId: string): VersionRow[] {
  return database
    .prepare('SELECT * FROM version WHERE person = ? AND route_id = ?')
    .all(person, routeId) as unknown as VersionRow[];
}

function routeOf(person: string, routeId: string): RouteRow | undefined {
  return database
    .prepare('SELECT * FROM route WHERE person = ? AND route_id = ?')
    .get(person, routeId) as RouteRow | undefined;
}

/** Spends a one-time fault: `true` the first time only, also across restarts. */
function spend(fault: IntakeFault): boolean {
  return (
    database.prepare('INSERT OR IGNORE INTO fault_spent (fault) VALUES (?)').run(fault).changes ===
    1
  );
}

/** Applies one entry; the code it is refused with, or `null`. */
function apply(person: string, entry: KnownJournalEntry): string | null {
  switch (entry.type) {
    case 'route.version-created': {
      const { payload } = entry;
      const known = database
        .prepare('SELECT 1 FROM version WHERE person = ? AND version_id = ?')
        .get(person, payload.versionId);
      if (known !== undefined) {
        if (settings.fault === 'collect-again' && payload.parentVersionId === null) {
          database
            .prepare('INSERT INTO collection (person, route_id) VALUES (?, ?)')
            .run(person, payload.routeId);
        }
        return null;
      }
      const request = settings.requests.find((item) => item.requestId === payload.requestId);
      if (request === undefined || payload.optionNumber >= request.options)
        return 'planning.route-request-unknown';
      const route = routeOf(person, payload.routeId);
      if (payload.parentVersionId === null) {
        if (settings.fault === 'lose-first-save' && spend('lose-first-save')) return null;
        if (route === undefined) {
          database
            .prepare('INSERT INTO route (person, route_id, saved_at) VALUES (?, ?, ?)')
            .run(person, payload.routeId, payload.createdAt);
          database
            .prepare('INSERT INTO collection (person, route_id) VALUES (?, ?)')
            .run(person, payload.routeId);
        }
      } else {
        if (route === undefined) return 'planning.route-unknown';
        const parent = versionsOf(person, payload.routeId).find(
          (version) => version.version_id === payload.parentVersionId,
        );
        if (parent === undefined) return 'planning.route-version-unknown';
      }
      insertVersion(person, {
        ...payload,
        ground: request.grounds?.[payload.optionNumber] ?? null,
      });
      return null;
    }
    case 'route.version-edited': {
      const { payload } = entry;
      const known = database
        .prepare('SELECT 1 FROM version WHERE person = ? AND version_id = ?')
        .get(person, payload.versionId);
      if (known !== undefined) return null;
      if (routeOf(person, payload.routeId) === undefined) return 'planning.route-unknown';
      const parent = versionsOf(person, payload.routeId).find(
        (version) => version.version_id === payload.parentVersionId,
      );
      if (parent === undefined) return 'planning.route-version-unknown';
      // The stand-in computes no edit of its own, so it knows none to adopt.
      if (payload.edit.op === 'adopt') return 'planning.route-edit-unknown';
      const ground = groundOfRow(parent);
      if (ground === null) return 'planning.route-edit-unknown';
      const outcome = applyLocalEdit(ground.problem, ground.route, payload.edit, verifyRoute);
      if (!outcome.applied) return 'planning.route-edit-invalid';
      if (!sameEditResult(editResultOf(outcome.route), payload.result)) {
        return 'planning.route-edit-mismatch';
      }
      insertVersion(person, {
        versionId: payload.versionId,
        routeId: payload.routeId,
        parentVersionId: parent.version_id,
        createdAt: payload.createdAt,
        requestId: parent.request_id,
        optionNumber: parent.option_number,
        // The Route the edit reached, with the mark of an edit by hand where it changed the stops.
        ground: { route: outcome.route, problem: outcome.problem },
      });
      return null;
    }
    case 'route.renamed': {
      const route = routeOf(person, entry.payload.routeId);
      if (route === undefined) return 'planning.route-unknown';
      if (route.renamed_at === null || entry.payload.renamedAt >= route.renamed_at) {
        database
          .prepare('UPDATE route SET name = ?, renamed_at = ? WHERE person = ? AND route_id = ?')
          .run(entry.payload.name, entry.payload.renamedAt, person, entry.payload.routeId);
      }
      return null;
    }
    case 'route.deleted': {
      const route = routeOf(person, entry.payload.routeId);
      if (route === undefined) return 'planning.route-unknown';
      if (route.deleted_at === null) {
        database
          .prepare('UPDATE route SET deleted_at = ? WHERE person = ? AND route_id = ?')
          .run(entry.payload.deletedAt, person, entry.payload.routeId);
        database
          .prepare('DELETE FROM collection WHERE person = ? AND route_id = ?')
          .run(person, entry.payload.routeId);
      }
      return null;
    }
    case 'route.copied': {
      const { payload } = entry;
      const known = database
        .prepare('SELECT 1 FROM version WHERE person = ? AND version_id = ?')
        .get(person, payload.versionId);
      if (known !== undefined) return null;
      const page = settings.requests.find(
        (request) =>
          request.shared?.pageId === payload.pageId &&
          request.shared.versionId === payload.sourceVersionId,
      );
      if (page === undefined) return 'planning.route-copy-invalid';
      if (routeOf(person, payload.routeId) !== undefined) return 'planning.route-copy-invalid';
      const requestTaken = database
        .prepare('SELECT 1 FROM version WHERE request_id = ?')
        .get(payload.requestId);
      if (requestTaken !== undefined) return 'planning.route-copy-invalid';
      database
        .prepare('INSERT INTO route (person, route_id, saved_at) VALUES (?, ?, ?)')
        .run(person, payload.routeId, payload.createdAt);
      database
        .prepare('INSERT INTO collection (person, route_id) VALUES (?, ?)')
        .run(person, payload.routeId);
      // A copy's own request offered no option; the column holds a number all the same.
      insertVersion(person, {
        versionId: payload.versionId,
        routeId: payload.routeId,
        parentVersionId: null,
        createdAt: payload.createdAt,
        requestId: payload.requestId,
        optionNumber: 0,
        ground: null,
      });
      return null;
    }
  }
}

function intake(person: string, entries: readonly JournalEnvelope[]) {
  const streams = [...new Set(entries.map((entry) => entry.stream))];
  return streams.map((stream) => {
    const device = entries[0]?.deviceId ?? '';
    let refused: { sequence: number; code: string } | null = null;
    database.exec('BEGIN IMMEDIATE');
    try {
      const row = database
        .prepare('SELECT applied FROM mark WHERE person = ? AND device = ? AND stream = ?')
        .get(person, device, stream) as { applied: number } | undefined;
      let applied = row?.applied ?? 0;
      const ignoresMark = settings.fault === 'collect-again';
      for (const entry of entries.filter((item) => item.stream === stream)) {
        if (entry.sequence <= applied && !ignoresMark) continue;
        const reading = readJournalEntry(entry);
        const code = reading.ok ? apply(person, reading.entry) : reading.code;
        if (code !== null) {
          refused = { sequence: entry.sequence, code };
          break;
        }
        applied = Math.max(applied, entry.sequence);
      }
      database
        .prepare(
          'INSERT INTO mark (person, device, stream, applied) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET applied = excluded.applied',
        )
        .run(person, device, stream, applied);
      database.exec('COMMIT');
      return { stream, appliedThrough: applied, refused };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

function collection(person: string): { routes: SavedRoute[] } {
  const rows = database
    .prepare(
      'SELECT route.* FROM collection JOIN route USING (person, route_id) WHERE person = ? ORDER BY saved_at DESC',
    )
    .all(person) as unknown as RouteRow[];
  return {
    routes: rows.map((row) => {
      const current = currentRouteVersion(
        versionsOf(person, row.route_id).map((version) => ({
          ...version,
          versionId: version.version_id,
          parentVersionId: version.parent_version_id,
          createdAt: version.created_at,
        })),
      );
      if (current === null) throw new Error(`Route ${row.route_id} has no version.`);
      return {
        routeId: row.route_id,
        name: row.name,
        savedAt: row.saved_at,
        currentVersion: {
          versionId: current.versionId,
          parentVersionId: current.parentVersionId,
          createdAt: current.createdAt,
          cityId: TEMPLATE.request.cityId,
          travelMode: TEMPLATE.route.travelMode,
          character: TEMPLATE.route.character,
          startAt: TEMPLATE.route.startAt,
          finishAt: TEMPLATE.route.finishAt,
          placeCount: TEMPLATE.route.stops.filter((stop) => stop.type === 'place').length,
          origin: TEMPLATE.route.origin,
          violationCount: TEMPLATE.violations.length,
        },
      };
    }),
  };
}

function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function refuse(response: ServerResponse, status: number, code: string): void {
  answer(response, status, { error: { code, message: code } });
}

function personOf(request: IncomingMessage): string | null {
  const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
  if (token === undefined) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as {
      sub?: unknown;
    };
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const url = request.url ?? '/';
  if (url === '/health/live') {
    answer(response, 200, { status: 'ok' });
    return;
  }

  const person = personOf(request);
  if (person === null) {
    refuse(response, 401, 'access.unauthenticated');
    return;
  }

  if (request.method === 'POST' && url === '/api/journal') {
    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      refuse(response, 400, 'request.invalid');
      return;
    }
    const batch = journalBatchSchema.safeParse(body);
    if (batch.success) answer(response, 200, { streams: intake(person, batch.data.entries) });
    else refuse(response, 400, 'request.invalid');
    return;
  }
  if (request.method === 'GET' && url === '/api/routes') {
    answer(response, 200, collection(person));
    return;
  }

  const read = /^\/api\/routes\/([^/]+)\/versions\/([^/]+)$/.exec(url);
  if (request.method === 'GET' && read !== null) {
    const [, routeId, versionId] = read;
    const row = database
      .prepare('SELECT * FROM version WHERE person = ? AND route_id = ? AND version_id = ?')
      .get(person, decodeURIComponent(routeId ?? ''), decodeURIComponent(versionId ?? '')) as
      VersionRow | undefined;
    if (row === undefined) refuse(response, 404, 'planning.route-version-unknown');
    else answer(response, 200, versionBody(row));
    return;
  }
  refuse(response, 404, 'request.not-found');
}

const server = createServer((request, response) => {
  handle(request, response).catch((error: unknown) => {
    console.error(error);
    refuse(response, 500, 'server.unexpected');
  });
});

server.listen(settings.port, '127.0.0.1', () => process.send?.('ready'));
process.on('disconnect', () => process.exit(0));
