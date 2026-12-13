/**
 * The walking lines of a Route edited on a phone with no network, against the
 * API of the compose environment (S1.2-07; `RTE-19`; ADR-0009, point 5).
 *
 * The phone's own code — its database and migrations, its journal and
 * sender, its saved Routes and the editing it computes itself — runs here in
 * Node.js over a SQLite file, as in the exactly-once suite, and talks to the
 * API with the token of a Guest of the Authentication emulator. An edit made
 * with no network gives the legs it makes no line; once the journal is
 * acknowledged, the version kept on the phone takes in the line the server
 * drew for each of them, and nothing else, and the distances and the files it
 * hands over follow them.
 *
 *     docker compose up --build --wait
 *     docker compose run --rm job fixed-city
 *     pnpm test:journal
 *
 * The phone's code is written for Metro — imports without extensions — and is
 * loaded by path, through Vitest's own module runner, as the suite's phones
 * load it; each part is named here by the little of it the test uses.
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  citiesEndpoint,
  cityListSchema,
  type AppendJournalEntry,
  type EntryEdit,
  type JournalSendReport,
  type JournalSqlDatabase,
  type JournalTransport,
  journalAcknowledgementSchema,
  journalEndpoint,
  type OfferedRoute,
  type RouteEdit,
  type RouteRequest,
  type RouteResponse,
  routeRequestEndpoint,
  routeResponseSchema,
  type RouteVersion,
  routeVersionSchema,
  type SendJournal,
  sharedRouteOf,
  stopRefOf,
  type WalkingLine,
} from '@promenade/contracts';
import { gpxOf, handoverOf, kmlOf, readGpx, readKml } from '@promenade/geo';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './device.ts';
import { emulatorPeople, type People, type Person } from './people.ts';
import { waitUntilLive } from './server.ts';
import { middleOf } from './stored-requests.ts';

const environment = (name: string, fallback: string) => process.env[name] ?? fallback;
const API = `http://127.0.0.1:${environment('PROMENADE_API_PORT', '8080')}`;
const AUTH = `127.0.0.1:${environment('PROMENADE_FIREBASE_AUTH_PORT', '9099')}`;
const CLIENT = 'mobile/1.0.0';

// ── The phone's code, as the test uses it ──────────────────────────────────

type Database = JournalSqlDatabase & { close(): void };

interface Collection {
  save(version: RouteVersion, edit?: EntryEdit): Promise<void>;
  open(routeId: string): Promise<RouteVersion | null>;
  versions(routeId: string): Promise<readonly RouteVersion[]>;
  takeLines(routeId?: string): Promise<readonly RouteVersion[]>;
}

type Read = (routeId: string, versionId: string) => Promise<RouteVersion | null>;

type EditOutcome =
  | { readonly kind: 'edited'; readonly version: RouteVersion }
  | { readonly kind: 'needs-network' | 'refused' | 'infeasible' | 'not-kept' };

interface Making {
  readonly newId: () => string;
  readonly now: () => number;
}

interface Phone {
  readonly openNodeDatabase: (path?: string) => Database;
  readonly migrate: (database: JournalSqlDatabase) => Promise<number>;
  readonly appendJournalEntry: AppendJournalEntry;
  readonly sendJournal: SendJournal;
  readonly thenWhenAcknowledged: (
    pass: () => Promise<JournalSendReport>,
    then: () => Promise<unknown>,
  ) => () => Promise<JournalSendReport>;
  readonly deviceCollection: (parts: {
    database: JournalSqlDatabase;
    append: AppendJournalEntry;
    read: Read;
  }) => Collection;
  readonly editingEngine: (parts: {
    collection: Collection;
    transport: () => Promise<{ readonly kind: 'unreachable' }>;
    making: Making;
  }) => { edit(version: RouteVersion, edit: RouteEdit): Promise<EditOutcome> };
  readonly offerOf: (response: RouteResponse, routes: readonly OfferedRoute[]) => unknown;
  readonly firstVersionOfOption: (
    offer: unknown,
    optionNumber: number,
    request: RouteRequest,
    making: Making,
  ) => RouteVersion | null;
  readonly shownOfVersion: (
    version: RouteVersion,
    locale: string,
  ) => {
    readonly walkMeters: number | null;
    readonly legs: readonly { readonly seconds: number; readonly meters: number | null }[];
  };
  readonly lineLengthMeters: (line: readonly (readonly [number, number])[]) => number;
}

/** A module of the phone, by its path under `apps/mobile/src`. */
const phoneModule = (path: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ pathToFileURL(join(repositoryRoot, 'apps/mobile/src', path)).href);

async function loadPhone(): Promise<Phone> {
  const parts = await Promise.all(
    [
      'storage/testing/node-sqlite.ts',
      'storage/migrate.ts',
      'journal/append.ts',
      'journal/send.ts',
      'journal/scheduler.ts',
      'routes/collection/device-collection.ts',
      'routes/editing/engine/engine.ts',
      'routes/request/offered.ts',
      'routes/collection/saved-route.ts',
      'routes/saved/shown-version.ts',
      'routes/request/geometry.ts',
    ].map(phoneModule),
  );
  return Object.assign({}, ...parts) as Phone;
}

// ── The server ─────────────────────────────────────────────────────────────

const headersOf = (person: Person) => ({
  'content-type': 'application/json',
  [CLIENT_VERSION_HEADER]: CLIENT,
  [AUTHORIZATION_HEADER]: `Bearer ${person.token}`,
});

/** `POST /api/journal`, as the phone's transport sends a batch. */
function transportOf(person: Person): JournalTransport {
  return async (batch) => {
    try {
      const response = await fetch(`${API}${journalEndpoint.path}`, {
        method: journalEndpoint.method,
        headers: headersOf(person),
        body: JSON.stringify(batch),
      });
      if (!response.ok) return { kind: 'unreachable' };
      return {
        kind: 'acknowledged',
        acknowledgement: journalAcknowledgementSchema.parse(await response.json()),
      };
    } catch {
      return { kind: 'unreachable' };
    }
  };
}

/** `GET /api/routes/:routeId/versions/:versionId`, as `serverVersion` of the phone reads it. */
function readerOf(person: Person, asked: string[]): Read {
  return async (routeId, versionId) => {
    asked.push(versionId);
    const response = await fetch(`${API}/api/routes/${routeId}/versions/${versionId}`, {
      headers: headersOf(person),
    });
    return response.ok ? routeVersionSchema.parse(await response.json()) : null;
  };
}

/** Routes of the first city with a published version, from its middle and back, tomorrow morning. */
async function askForRoutes(): Promise<{ request: RouteRequest; response: RouteResponse }> {
  const headers = { 'content-type': 'application/json', [CLIENT_VERSION_HEADER]: CLIENT };
  const listed = await fetch(`${API}${citiesEndpoint.path}`, { headers });
  const city = cityListSchema.parse(await listed.json()).cities.find((one) => one.versionId);
  if (city === undefined)
    throw new Error('No city is published: docker compose run --rm job fixed-city');
  const door = { kind: 'point', ...middleOf(city) } as const;
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(9, 0, 0, 0);
  const request: RouteRequest = {
    cityId: city.cityId,
    travelMode: 'foot',
    members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
    start: door,
    finish: door,
    when: { kind: 'at', startAt: start.getTime() / 1000 },
    durationSeconds: 3 * 3600,
    goInside: true,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: 'auto',
    optionNumber: 0,
  };
  const answer = await fetch(`${API}${routeRequestEndpoint.path}`, {
    method: routeRequestEndpoint.method,
    headers,
    body: JSON.stringify(request),
  });
  expect(answer.status, await answer.clone().text()).toBe(routeRequestEndpoint.status);
  return { request, response: routeResponseSchema.parse(await answer.json()) };
}

/** A position as a handed-over file writes it, to compare by. */
const written = ([longitude, latitude]: readonly [number, number]) =>
  `${Number(longitude.toFixed(7))},${Number(latitude.toFixed(7))}`;

/** Whether `line` runs, point after point, inside `track`. */
function runsAlong(track: readonly (readonly [number, number])[], line: WalkingLine): boolean {
  const all = track.map(written).join(' ');
  const own = line
    .map(written)
    .filter((point, index, points) => point !== points[index - 1])
    .join(' ');
  return all.includes(own);
}

// ── The test ───────────────────────────────────────────────────────────────

let phone: Phone;
let people: People;
const open: Database[] = [];

beforeAll(async () => {
  await waitUntilLive(API, 60);
  phone = await loadPhone();
  people = emulatorPeople(AUTH);
});

afterAll(async () => {
  for (const database of open.splice(0)) database.close();
  await people.removeAll();
});

describe('walking lines of a Route edited on a phone, against the API of the compose environment', () => {
  it('reads an edit made with no network back once the journal is acknowledged, and takes in the line of every leg it lacked', async () => {
    const person = await people.create();
    const database = phone.openNodeDatabase();
    open.push(database);
    await phone.migrate(database);
    const asked: string[] = [];
    const collection = phone.deviceCollection({
      database,
      append: phone.appendJournalEntry,
      read: readerOf(person, asked),
    });
    const transport = transportOf(person);
    let clock = Math.floor(Date.now() / 1000);
    const making: Making = { newId: randomUUID, now: () => (clock += 1) };

    // A Route saved on the phone from the options the server offered, and delivered.
    const { request, response } = await askForRoutes();
    if (response.answer.outcome !== 'options') throw new Error('The city offers Routes.');
    const offer = phone.offerOf(response, response.answer.routes);
    const first = phone.firstVersionOfOption(offer, 0, request, making);
    if (first === null) throw new Error('The first option is offered.');
    expect(first.route.stops.length).toBeGreaterThanOrEqual(3);
    await collection.save(first);
    expect((await phone.sendJournal({ database, transport })).removed).toBe(1);

    // With no network: a stop removed and another moved, computed on the phone.
    const engine = phone.editingEngine({
      collection,
      transport: () => Promise.resolve({ kind: 'unreachable' }),
      making,
    });
    const [, second] = first.route.stops;
    if (second === undefined) throw new Error('The Route has a second stop.');
    const removed = await engine.edit(first, { op: 'remove', stop: stopRefOf(second) });
    if (removed.kind !== 'edited') throw new Error(`The removal came to "${removed.kind}".`);
    const [head] = removed.version.route.stops;
    if (head === undefined) throw new Error('The Route has a first stop.');
    const moved = await engine.edit(removed.version, {
      op: 'move',
      stop: stopRefOf(head),
      toIndex: 1,
    });
    if (moved.kind !== 'edited') throw new Error(`The move came to "${moved.kind}".`);
    const straight = [removed.version, moved.version];
    for (const version of straight) {
      expect(version.legLines.some((line) => line === null)).toBe(true);
    }
    // While their entries wait in the journal, the server is not asked for them.
    expect(await collection.takeLines()).toEqual([]);
    expect(asked).toEqual([]);

    // The network back: the journal is acknowledged, and what follows it takes the lines in.
    const pass = phone.thenWhenAcknowledged(
      () => phone.sendJournal({ database, transport }),
      () => collection.takeLines(),
    );
    const report = await pass();
    expect(report.removed).toBe(2);
    expect(report.remaining).toBe(0);

    for (const made of straight) {
      const onServer = await readerOf(person, [])(made.routeId, made.versionId);
      if (onServer === null) throw new Error('The server holds the version.');
      const kept = (await collection.versions(made.routeId)).find(
        (version) => version.versionId === made.versionId,
      );
      // Every leg it held without a line has the server's, and nothing else of it changed.
      expect(kept).toEqual({
        ...made,
        legLines: made.legLines.map((line, leg) => line ?? onServer.legLines[leg]),
      });
      expect(kept?.legLines.every((line) => line !== null)).toBe(true);
    }
    // No version and no entry was made of it.
    expect(await collection.versions(first.routeId)).toHaveLength(3);
    const entries = await database.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM journal_entry',
      [],
    );
    expect(entries?.count).toBe(0);
    const sequence = await database.getFirstAsync<{ last: number }>(
      'SELECT last_sequence AS last FROM journal_stream',
      [],
    );
    expect(sequence?.last).toBe(3);

    // The Route the phone opens: its distances measured along those lines…
    const current = await collection.open(first.routeId);
    if (current === null) throw new Error('The Route opens.');
    expect(current.versionId).toBe(moved.version.versionId);
    const shown = phone.shownOfVersion(current, 'en');
    const lines = current.legLines.map((line) => line ?? []);
    expect(shown.legs.map((leg) => leg.meters)).toEqual(lines.map(phone.lineLengthMeters));
    expect(shown.walkMeters).toBe(
      lines.reduce((sum, line) => sum + phone.lineLengthMeters(line), 0),
    );
    // …and the files it hands over trace each line the server drew, where a straight leg was.
    const handover = handoverOf(
      sharedRouteOf(current, { pageId: '', name: null, timeZone: 'UTC' }),
      'Route',
      null,
      { start: 'Start', finish: 'Finish', place: (place) => place.names[0]?.name ?? place.placeId },
    );
    const gpx = readGpx(gpxOf(handover).text);
    const kml = readKml(kmlOf(handover).text);
    moved.version.legLines.forEach((line, leg) => {
      const drawn = current.legLines[leg];
      if (line !== null || drawn === null || drawn === undefined) return;
      expect(drawn.length).toBeGreaterThan(2);
      expect(runsAlong(gpx.track, drawn), `the GPX track runs along leg ${leg}`).toBe(true);
      expect(runsAlong(kml.track, drawn), `the KML line runs along leg ${leg}`).toBe(true);
    });
  });
});
