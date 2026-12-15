import { randomBytes, randomUUID } from 'node:crypto';

import {
  AUTHORIZATION_HEADER,
  carriedLegLines,
  CLIENT_VERSION_HEADER,
  changeOfEdit,
  copiedVersionOf,
  editedRouteOf,
  editedVersionOf,
  editResultOf,
  type EntryEdit,
  isCustomPlace,
  journalAcknowledgementSchema,
  latestFinishAt,
  nearbyPlacesSchema,
  type JournalAcknowledgement,
  type LocalEdit,
  type RouteEdit,
  type RouteEditAnswer,
  routeEditAnswerSchema,
  type RouteEntry,
  ROUTES_JOURNAL_STREAM,
  routeActionAnswerSchema,
  routePageAddressSchema,
  type RouteVersion,
  routeVersionSchema,
  type SharedRoute,
  sharedRouteSchema,
  stopRefOf,
  type WalkingLine,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CITY_REFRESH_API,
  type CityRefreshApi,
  type CityVersionReferrers,
  PLACE_CHANGES_API,
  type PlaceChangesApi,
} from '../src/modules/places/index.ts';
import { ROUTE_VERSION_REFERENCES } from '../src/modules/planning/index.ts';
import { PlannerPool } from '../src/platform/planner-pool/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import {
  emulatorDevice,
  emulatorHost,
  type EmulatorDevice,
  PROJECT_ID,
} from './identity-emulator.ts';
import {
  answered,
  ask,
  type FixedTown,
  placeThat,
  publishFixedTown,
  routesOf,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * The "Done when" of S1.2-02 through the whole API, over the published
 * version of the fixed town, with the tokens of the Authentication emulator:
 * a saved Route edited on the device and on the server, each edit a version
 * that names its parent; the server replaying what the device computed and
 * adopting what it computed itself by identifier; and a version saved before
 * versions carried what edits are computed with, whose first edit fills it
 * in.
 *
 * The device's own computation is the planner's editing code, run here in a
 * thread of the API's pool: nothing of the API but its pool may load the
 * planner (`api-planner-only-in-pool-thread`). The browser computing the same
 * edits with no network is the web walk `save-phone` of
 * `apps/mobile/src/routes/request/e2e/request-to-options.mjs`.
 */
const PHONE = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };
const WEB = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };
const SAVED_AT = 1_900_000_000;

let fixed: FixedTown;
let api: RunningPlanning;
let device: EmulatorDevice;
const users: string[] = [];

beforeAll(async () => {
  fixed = await publishFixedTown();
  api = await fixed.start({
    whole: true,
    config: {
      rateLimits: {
        ...testConfig.rateLimits,
        routeRequest: { maxRequests: 1000, windowSeconds: 3600 },
        invitationAnswer: { maxRequests: 1000, windowSeconds: 3600 },
      },
    },
  });
  device = emulatorDevice();
}, 180_000);

afterAll(async () => {
  await device.removeCreatedUsers();
  for (const localId of users) {
    await fetch(
      `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:delete`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
        body: JSON.stringify({ localId }),
      },
    ).catch(() => undefined);
  }
  await fixed.close();
});

// ── A person, a device and the endpoints ───────────────────────────────────

interface Person {
  readonly personId: string;
  readonly token: string;
}

/** A registered person: an account with an address and a password, made in the emulator. */
async function signUpUser(): Promise<Person> {
  const response = await fetch(
    `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `${randomBytes(8).toString('hex')}@example.test`,
        password: randomBytes(12).toString('hex'),
        returnSecureToken: true,
      }),
    },
  );
  const answer = (await response.json()) as { localId?: string; idToken?: string };
  if (answer.localId === undefined || answer.idToken === undefined) {
    throw new Error(`The emulator made no account: ${JSON.stringify(answer)}`);
  }
  users.push(answer.localId);
  return { personId: answer.localId, token: answer.idToken };
}

const headersOf = (token: string, client: Record<string, string>) => ({
  ...client,
  'content-type': 'application/json',
  [AUTHORIZATION_HEADER]: `Bearer ${token}`,
});

/** How an entry about saved Routes reaches the server: a phone's journal, or the web build's action. */
type Channel = (entry: RouteEntry) => Promise<void>;

/** A phone: each entry in its journal, one batch at a time, every one applied. */
function phoneOf(person: Person): Channel {
  const deviceId = randomUUID();
  let sequence = 0;
  return async (entry) => {
    sequence += 1;
    const response = await fetch(`${api.baseUrl}/api/journal`, {
      method: 'POST',
      headers: headersOf(person.token, PHONE),
      body: JSON.stringify({
        entries: [{ deviceId, stream: ROUTES_JOURNAL_STREAM, sequence, outingId: null, ...entry }],
      }),
    });
    expect(response.status).toBe(200);
    const acknowledgement: JournalAcknowledgement = journalAcknowledgementSchema.parse(
      await response.json(),
    );
    expect(acknowledgement.streams).toEqual([
      { stream: ROUTES_JOURNAL_STREAM, appliedThrough: sequence, refused: null },
    ]);
  };
}

/** The web build: each entry straight to `POST /api/routes/actions`. */
function browserOf(person: Person): Channel {
  return async (entry) => {
    const response = await fetch(`${api.baseUrl}/api/routes/actions`, {
      method: 'POST',
      headers: headersOf(person.token, WEB),
      body: JSON.stringify(entry),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    routeActionAnswerSchema.parse(await response.json());
  };
}

async function versionOf(person: Person, routeId: string, versionId: string) {
  const response = await fetch(`${api.baseUrl}/api/routes/${routeId}/versions/${versionId}`, {
    headers: headersOf(person.token, PHONE),
  });
  expect(response.status).toBe(200);
  return routeVersionSchema.parse(await response.json());
}

async function personRecords(personId: string): Promise<number> {
  const { rows } = await fixed.database.query<{ rows: string }>(
    'select count(*) as rows from identity.person where person_id = $1',
    [personId],
  );
  return Number(rows[0]?.rows);
}

/** Asks for Routes of the town as a Guest asks, and answers the request with its options. */
async function offered() {
  const response = await answered(await ask(api, townRequest(fixed.town)));
  return { requestId: response.requestId, routes: routesOf(response) };
}

/** Saves option `optionNumber` of a request: the first version of a new Route. */
async function save(channel: Channel, person: Person, requestId: string, optionNumber = 0) {
  const routeId = randomUUID();
  const versionId = randomUUID();
  await channel({
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId,
      versionId,
      parentVersionId: null,
      createdAt: SAVED_AT,
      requestId,
      optionNumber,
    },
  });
  return versionOf(person, routeId, versionId);
}

// ── Edits, as a device makes them ──────────────────────────────────────────

/**
 * An edit computed on the device: the planner's editing code on what the
 * version carries, checked by the verifier, made into the version the device
 * keeps — as `apps/mobile/src/routes/editing/engine` makes it.
 */
async function onDevice(parent: RouteVersion, edit: LocalEdit, createdAt: number) {
  const ground = parent.travel;
  if (ground === undefined) throw new Error('The version carries nothing to compute an edit with.');
  const done = await api.app.get(PlannerPool).edit(ground.problem, parent.route, edit);
  if (!done.applied) throw new Error(`The device refused the edit: ${done.refusal}.`);
  const edited = editedRouteOf({
    route: done.route,
    legLines: carriedLegLines(parent.route.stops, parent.legLines, done.route.stops),
    violations: done.violations,
    problem: { ...ground.problem, pinnedPlaceIds: [...done.pinnedPlaceIds] },
    known: [...parent.places, ...ground.spares],
    knownBreaks: parent.breaks,
    change: changeOfEdit(edit),
  });
  return editedVersionOf(parent, edited, { versionId: randomUUID(), createdAt });
}

/** Asks the server to compute an edit on a version, as the device does with a network. */
async function askServer(parent: RouteVersion, edit: RouteEdit): Promise<RouteEditAnswer> {
  const response = await fetch(`${api.baseUrl}/api/routes/edits`, {
    method: 'POST',
    headers: { ...WEB, 'content-type': 'application/json' },
    body: JSON.stringify({
      base: {
        versionId: parent.versionId,
        requestId: parent.requestId,
        request: parent.request,
        versions: parent.versions,
        route: parent.route,
        places: parent.places,
        breaks: parent.breaks,
        ...(parent.travel === undefined ? {} : { travel: parent.travel }),
      },
      edit,
    }),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return routeEditAnswerSchema.parse(await response.json());
}

/** An edit the server computed, adopted as the device's next version. */
async function fromServer(parent: RouteVersion, edit: RouteEdit, createdAt: number) {
  const answer = await askServer(parent, edit);
  if (answer.outcome !== 'edited') throw new Error(`The server answered ${answer.outcome}.`);
  return {
    answer,
    version: editedVersionOf(parent, answer.edited, { versionId: randomUUID(), createdAt }),
    entry: { op: 'adopt', editId: answer.editId } satisfies EntryEdit,
  };
}

/** Tells the server of a version the device made by an edit. */
function edited(channel: Channel, version: RouteVersion, edit: EntryEdit): Promise<void> {
  const { parentVersionId } = version;
  if (parentVersionId === null) throw new Error('An edited version has a parent.');
  return channel({
    type: 'route.version-edited',
    version: 1,
    payload: {
      routeId: version.routeId,
      versionId: version.versionId,
      parentVersionId,
      createdAt: version.createdAt,
      edit,
      result: editResultOf(version.route),
    },
  });
}

/**
 * The version the server keeps against the one the device made: the same in
 * everything, but for the walking line of a leg the device made with no
 * network, which the server draws.
 */
function expectSameVersion(server: RouteVersion, onTheDevice: RouteVersion): void {
  const { legLines: drawn, ...kept } = server;
  const { legLines: carried, ...made } = onTheDevice;
  expect(kept).toEqual(made);
  expect(drawn).toHaveLength(carried.length);
  carried.forEach((line, leg) => {
    if (line !== null) expect(drawn[leg]).toEqual(line);
  });
}

const placeIdsOf = (version: RouteVersion) =>
  version.route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));

/** The Places of a version's Route that do not say why they are there (`RTE-9`). */
const placesWithoutReason = (version: RouteVersion) =>
  version.route.stops.flatMap((stop) =>
    stop.type === 'place' && stop.why.length === 0 ? [stop.placeId] : [],
  );

// ── The tests ──────────────────────────────────────────────────────────────

describe('editing a saved Route through the whole API', () => {
  it('offers Routes that carry their problem and a complete matrix, and a saved version keeps them', async () => {
    const guest = await device.signInAnonymously();
    const { requestId, routes } = await offered();
    for (const route of routes) {
      const ground = route.travel;
      expect(ground).toBeDefined();
      if (ground === undefined) continue;
      const size = ground.problem.candidates.length + 2;
      expect(ground.problem.travel.seconds).toHaveLength(size);
      for (const row of ground.problem.travel.seconds) {
        expect(row).toHaveLength(size);
        expect(row.every((seconds) => seconds !== null)).toBe(true);
      }
      // Every stop is a candidate, and a few spare Places stand beside them.
      expect(ground.spares.length).toBeGreaterThan(0);
    }

    const saved = await save(phoneOf(guest), guest, requestId, 0);
    expect(saved.travel).toEqual(routes[0]?.travel);
    expect(saved.route).toEqual(routes[0]?.route);
  });

  it.each([
    { who: 'a Guest on a phone', channel: phoneOf, person: () => device.signInAnonymously() },
    { who: 'a User in the browser', channel: browserOf, person: signUpUser },
  ])(
    'three edits give four versions for $who, each naming its parent',
    async ({ channel: channelOf, person: personOf }) => {
      const person = await personOf();
      const channel = channelOf(person);
      const { requestId } = await offered();
      const first = await save(channel, person, requestId);
      expect(placeIdsOf(first).length).toBeGreaterThanOrEqual(3);

      const [, second] = first.route.stops;
      if (second === undefined) throw new Error('The Route has a second stop.');
      const removed = await onDevice(
        first,
        { op: 'remove', stop: stopRefOf(second) },
        SAVED_AT + 1,
      );
      await edited(channel, removed, { op: 'remove', stop: stopRefOf(second) });

      const [head] = removed.route.stops;
      if (head === undefined) throw new Error('The Route has a first stop.');
      const move: LocalEdit = { op: 'move', stop: stopRefOf(head), toIndex: 1 };
      const moved = await onDevice(removed, move, SAVED_AT + 2);
      await edited(channel, moved, move);

      const lodging = placeThat(fixed.town, (place) => place.role === 'stop').location;
      const custom = await fromServer(
        moved,
        {
          op: 'custom',
          name: 'A bench by the water',
          locale: 'en',
          point: { latitude: lodging.latitude, longitude: lodging.longitude },
          visitSeconds: 20 * 60,
          atIndex: 0,
        },
        SAVED_AT + 3,
      );
      await edited(channel, custom.version, custom.entry);

      const chain = [first, removed, moved, custom.version];
      const kept = await Promise.all(
        chain.map((version) => versionOf(person, version.routeId, version.versionId)),
      );
      expect(kept.map((version) => version.parentVersionId)).toEqual([
        null,
        first.versionId,
        removed.versionId,
        moved.versionId,
      ]);
      expect(kept.map((version) => version.change?.change ?? null)).toEqual([
        null,
        'removed',
        'moved',
        'custom-added',
      ]);
      const [, keptRemoved, keptMoved, keptCustom] = kept;
      if (keptRemoved === undefined || keptMoved === undefined) throw new Error('Four versions.');
      expectSameVersion(keptRemoved, removed);
      expectSameVersion(keptMoved, moved);
      expect(keptCustom).toEqual(custom.version);
      expect(await personRecords(person.personId)).toBe(1);
    },
  );

  it('removing, moving, pinning, unpinning and replacing computed on the device give the version the server keeps', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    let current = await save(phone, guest, requestId);
    let at = SAVED_AT;

    const step = async (edit: LocalEdit) => {
      at += 1;
      const made = await onDevice(current, edit, at);
      await edited(phone, made, edit);
      expectSameVersion(await versionOf(guest, made.routeId, made.versionId), made);
      current = made;
    };

    const placeIds = placeIdsOf(current);
    const [firstPlace, secondPlace] = placeIds;
    if (firstPlace === undefined || secondPlace === undefined) {
      throw new Error('The Route stops at two Places.');
    }
    await step({ op: 'pin', placeId: firstPlace });
    await step({ op: 'move', stop: { type: 'place', placeId: firstPlace }, toIndex: 1 });
    await step({ op: 'unpin', placeId: firstPlace });
    // A spare Place that keeps the Route within its rules, as the device offers one.
    const spares = current.travel?.spares ?? [];
    let replaced = false;
    for (const spare of spares) {
      const edit: LocalEdit = { op: 'replace', placeId: secondPlace, withPlaceId: spare.placeId };
      const made = await onDevice(current, edit, at + 1).catch(() => null);
      if (made === null || made.violations.length > 0) continue;
      await step(edit);
      replaced = true;
      break;
    }
    expect(replaced).toBe(true);
    // The Place put in by the replace says why it is there, as every other does.
    expect(placesWithoutReason(current)).toEqual([]);
    await step({ op: 'remove', stop: { type: 'place', placeId: firstPlace } });
    expect(current.route.origin).toBe('edited');
  });

  it('refuses an entry whose Route differs from the replay, and one that adopts what the server never computed', async () => {
    const guest = await device.signInAnonymously();
    const web = browserOf(guest);
    const { requestId } = await offered();
    const first = await save(web, guest, requestId);
    const [, second] = first.route.stops;
    if (second === undefined) throw new Error('The Route has a second stop.');
    const removed = await onDevice(first, { op: 'remove', stop: stopRefOf(second) }, SAVED_AT + 1);

    const send = (edit: EntryEdit, finishAt: number) =>
      fetch(`${api.baseUrl}/api/routes/actions`, {
        method: 'POST',
        headers: headersOf(guest.token, WEB),
        body: JSON.stringify({
          type: 'route.version-edited',
          version: 1,
          payload: {
            routeId: removed.routeId,
            versionId: removed.versionId,
            parentVersionId: first.versionId,
            createdAt: removed.createdAt,
            edit,
            result: { ...editResultOf(removed.route), finishAt },
          },
        } satisfies RouteEntry),
      });

    const mismatch = await send(
      { op: 'remove', stop: stopRefOf(second) },
      removed.route.finishAt + 60,
    );
    expect(mismatch.status).toBe(409);
    expect(((await mismatch.json()) as { error: { code: string } }).error.code).toBe(
      'planning.route-edit-mismatch',
    );
    const unknown = await send({ op: 'adopt', editId: randomUUID() }, removed.route.finishAt);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
      'planning.route-edit-unknown',
    );
  });

  it('adopts a Custom Place by identifier: the entry holds no coordinate', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    const first = await save(phone, guest, requestId);
    const point = placeThat(fixed.town, (place) => place.role === 'stop').location;
    const custom = await fromServer(
      first,
      {
        op: 'custom',
        name: 'Where we met',
        locale: 'en',
        point: { latitude: point.latitude, longitude: point.longitude },
        visitSeconds: 15 * 60,
        atIndex: 1,
      },
      SAVED_AT + 1,
    );
    const payload = JSON.stringify(custom.entry);
    expect(payload).not.toContain(String(point.latitude));
    expect(payload).not.toContain(String(point.longitude));
    expect(payload).not.toMatch(/latitude|longitude/);
    await edited(phone, custom.version, custom.entry);
    expect(await versionOf(guest, custom.version.routeId, custom.version.versionId)).toEqual(
      custom.version,
    );
  });

  it('adding a Place past the time lists exactly the time over the budget, with its size', async () => {
    const guest = await device.signInAnonymously();
    const web = browserOf(guest);
    const { requestId } = await offered();
    const first = await save(web, guest, requestId);
    const point = placeThat(fixed.town, (place) => place.role === 'stop').location;
    const custom = await fromServer(
      first,
      {
        op: 'custom',
        name: 'A long rest',
        locale: 'en',
        point: { latitude: point.latitude, longitude: point.longitude },
        visitSeconds: 4 * 3600,
        atIndex: 0,
      },
      SAVED_AT + 1,
    );
    expect(custom.answer.edited.violations).toEqual([
      {
        code: 'over-time-budget',
        stopIndex: null,
        candidateId: null,
        seconds: expect.any(Number) as number,
        dealbreaker: null,
      },
    ]);
    // By how much it ends past the budget less its buffer (`RTE-5`).
    const [over] = custom.answer.edited.violations;
    const problem = custom.version.travel?.problem;
    if (problem === undefined) throw new Error('The edited version carries its ground.');
    expect(over?.seconds).toBe(custom.version.route.finishAt - latestFinishAt(problem));
    expect(custom.version.route.origin).toBe('edited');
    await edited(web, custom.version, custom.entry);
    const kept = await versionOf(guest, custom.version.routeId, custom.version.versionId);
    expect(kept.violations).toEqual(custom.answer.edited.violations);
  });

  it('finds a Place of the city that is no spare near a tapped point, and adds it with its travel times', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    const first = await save(phone, guest, requestId);
    const ground = first.travel;
    if (ground === undefined) throw new Error('The saved version carries its ground.');
    const carried = new Set(
      ground.problem.candidates.flatMap((candidate) =>
        candidate.type === 'place' ? [candidate.placeId] : [],
      ),
    );
    // A Place a Route may stop at that the version neither visits nor offers as a spare.
    const elsewhere = placeThat(
      fixed.town,
      (place) =>
        place.role === 'stop' &&
        !place.breakOnly &&
        place.status === 'open' &&
        !carried.has(place.placeId),
    );

    // The person taps the map where it stands: the server answers the Places there.
    const { cityId, versionId } = first.versions.cityVersion;
    const near = await fetch(`${api.baseUrl}/api/cities/${cityId}/places/near`, {
      method: 'POST',
      headers: { ...WEB, 'content-type': 'application/json' },
      body: JSON.stringify({ point: elsewhere.location, radiusMeters: 150, limit: 5 }),
    });
    expect(near.status, await near.clone().text()).toBe(200);
    const nearby = nearbyPlacesSchema.parse(await near.json());
    expect(nearby).toMatchObject({ cityId, versionId });
    const found = nearby.places.find((place) => place.placeId === elsewhere.placeId);
    expect(found).toMatchObject({ role: 'stop', distanceMeters: 0 });

    const added = await fromServer(
      first,
      { op: 'add', placeId: elsewhere.placeId, atIndex: 1 },
      SAVED_AT + 1,
    );
    expect(placeIdsOf(added.version)).toContain(elsewhere.placeId);
    expect(placesWithoutReason(added.version)).toEqual([]);
    expect(added.version.change).toEqual({
      change: 'added',
      placeId: elsewhere.placeId,
      atIndex: 1,
    });
    // It reaches the Route with the times of walking to it and from it…
    const at = added.version.route.stops.findIndex(
      (stop) => stop.type === 'place' && stop.placeId === elsewhere.placeId,
    );
    for (const leg of [added.version.route.legs[at], added.version.route.legs[at + 1]]) {
      expect(leg?.travelSeconds).toBeGreaterThan(0);
    }
    // …and the ground of the next edits holds it, with a complete matrix.
    const next = added.version.travel;
    if (next === undefined) throw new Error('The edited version carries its ground.');
    expect(
      next.problem.candidates.some(
        (candidate) => candidate.type === 'place' && candidate.placeId === elsewhere.placeId,
      ),
    ).toBe(true);
    const size = next.problem.candidates.length + 2;
    expect(next.problem.travel.seconds).toHaveLength(size);
    for (const row of next.problem.travel.seconds) {
      expect(row).toHaveLength(size);
      expect(row.every((seconds) => seconds !== null)).toBe(true);
    }
    expect(added.version.places.map((place) => place.placeId)).toContain(elsewhere.placeId);

    await edited(phone, added.version, added.entry);
    expect(await versionOf(guest, added.version.routeId, added.version.versionId)).toEqual(
      added.version,
    );

    // A Place the version of the city does not hold stays refused.
    const unknown = await fetch(`${api.baseUrl}/api/routes/edits`, {
      method: 'POST',
      headers: { ...WEB, 'content-type': 'application/json' },
      body: JSON.stringify({
        base: {
          versionId: first.versionId,
          requestId: first.requestId,
          request: first.request,
          versions: first.versions,
          route: first.route,
          places: first.places,
          breaks: first.breaks,
          travel: ground,
        },
        edit: { op: 'add', placeId: randomUUID(), atIndex: 1 },
      }),
    });
    expect(unknown.status).toBe(422);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
      'planning.unknown-place',
    );
  });

  it('rebuilds around the pinned Places on the server, which keeps the pins', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    const first = await save(phone, guest, requestId);
    const [pinned] = placeIdsOf(first);
    if (pinned === undefined) throw new Error('The Route stops at a Place.');
    const pin: LocalEdit = { op: 'pin', placeId: pinned };
    const withPin = await onDevice(first, pin, SAVED_AT + 1);
    await edited(phone, withPin, pin);

    const rebuilt = await fromServer(withPin, { op: 'rebuild' }, SAVED_AT + 2);
    expect(placeIdsOf(rebuilt.version)).toContain(pinned);
    expect(rebuilt.version.travel?.problem.pinnedPlaceIds).toContain(pinned);
    expect(rebuilt.version.change).toEqual({ change: 'rebuilt' });
    await edited(phone, rebuilt.version, rebuilt.entry);
    expect(await versionOf(guest, rebuilt.version.routeId, rebuilt.version.versionId)).toEqual(
      rebuilt.version,
    );
  });

  it('edits a version saved before versions carried their ground: the server fills it in', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    // A request answered before S1.2-02 kept nothing to compute edits with.
    await fixed.database.query(
      'update planning.offered_route set travel = null where request_id = $1',
      [requestId],
    );
    const first = await save(phone, guest, requestId);
    expect(first.travel).toBeUndefined();

    const [, second] = first.route.stops;
    if (second === undefined) throw new Error('The Route has a second stop.');
    // With nothing to compute with, the device asks the server even for a removal.
    const removed = await fromServer(
      first,
      { op: 'remove', stop: stopRefOf(second) },
      SAVED_AT + 1,
    );
    await edited(phone, removed.version, removed.entry);

    const kept = await versionOf(guest, removed.version.routeId, removed.version.versionId);
    const ground = kept.travel;
    expect(ground).toBeDefined();
    if (ground === undefined) return;
    const size = ground.problem.candidates.length + 2;
    expect(ground.problem.travel.seconds).toHaveLength(size);
    for (const row of ground.problem.travel.seconds) {
      expect(row.every((seconds) => seconds !== null)).toBe(true);
    }
    expect(placeIdsOf(kept)).not.toContain(second.type === 'place' ? second.placeId : '');
    expect(kept.change).toEqual({ change: 'removed', stop: stopRefOf(second) });
  });
});

// ── Custom Places and copies (S1.2-07) ─────────────────────────────────────

/** The Route Page of a Route of the person, read as anyone with its link reads it. */
async function pageOf(person: Person, routeId: string): Promise<SharedRoute> {
  const address = await fetch(`${api.baseUrl}/api/routes/${routeId}/page`, {
    headers: headersOf(person.token, WEB),
  });
  expect(address.status, await address.clone().text()).toBe(200);
  const { pageId } = routePageAddressSchema.parse(await address.json());
  const read = await fetch(`${api.baseUrl}/api/route-pages/${pageId}`, { headers: WEB });
  expect(read.status, await read.clone().text()).toBe(200);
  return sharedRouteSchema.parse(await read.json());
}

/** Takes a copy of what a Route Page shows into the collection of `person`, as a device does. */
async function copyOf(channel: Channel, person: Person, shared: SharedRoute) {
  const ids = { routeId: randomUUID(), versionId: randomUUID(), requestId: randomUUID() };
  const made = copiedVersionOf(shared, { ...ids, createdAt: SAVED_AT + 100 });
  if (made === null) throw new Error('The shared Route has a point to begin at.');
  await channel({
    type: 'route.copied',
    version: 1,
    payload: {
      ...ids,
      createdAt: made.createdAt,
      pageId: shared.pageId,
      sourceVersionId: shared.versionId,
    },
  });
  return versionOf(person, ids.routeId, ids.versionId);
}

/** Where a Custom Place stands among the stops of a Route. */
const customAt = (version: { route: RouteVersion['route'] }) =>
  version.route.stops.findIndex((stop) => stop.type === 'place' && isCustomPlace(stop.placeId));

/**
 * The two legs that touch the stop at `at`: each a walking line along the
 * streets, the one into the stop ending where the one out of it begins.
 */
function expectBothLegsDrawn(lines: readonly (WalkingLine | null)[], at: number): void {
  const into = lines[at] ?? null;
  const out = lines[at + 1] ?? null;
  expect(into, `the leg to stop ${at} has a line`).not.toBeNull();
  expect(out, `the leg from stop ${at} has a line`).not.toBeNull();
  if (into === null || out === null) return;
  expect(into.length).toBeGreaterThanOrEqual(2);
  expect(out.length).toBeGreaterThanOrEqual(2);
  expect(into.at(-1)).toEqual(out[0]);
}

/** A point of the town where no stop of the Route stands: a Place a Route may stop at and this one does not. */
function pointOffTheRoute(version: RouteVersion) {
  const on = new Set(placeIdsOf(version));
  const place = placeThat(
    fixed.town,
    (one) => one.role === 'stop' && !one.breakOnly && !on.has(one.placeId),
  );
  return { latitude: place.location.latitude, longitude: place.location.longitude };
}

describe('Custom Places and copies of Routes (S1.2-07)', () => {
  it('draws both legs of a Custom Place it adds: in the answer, in the version that adopts it and on the Route Page', async () => {
    const guest = await device.signInAnonymously();
    const phone = phoneOf(guest);
    const { requestId } = await offered();
    const first = await save(phone, guest, requestId);
    const custom = await fromServer(
      first,
      {
        op: 'custom',
        name: 'Where we met',
        locale: 'en',
        point: pointOffTheRoute(first),
        visitSeconds: 15 * 60,
        atIndex: 1,
      },
      SAVED_AT + 1,
    );
    const at = customAt(custom.version);
    expect(at).toBe(1);
    expectBothLegsDrawn(custom.answer.edited.legLines, at);
    // No leg of the edit is left without its line.
    expect(custom.answer.edited.legLines.every((line) => line !== null)).toBe(true);
    // No Source knows a Custom Place: it ranks with the Places of unknown popularity.
    const candidate = custom.version.travel?.problem.candidates.find(
      (one) => one.type === 'place' && isCustomPlace(one.placeId),
    );
    expect(candidate).toMatchObject({ unknownPopularity: true });

    await edited(phone, custom.version, custom.entry);
    const kept = await versionOf(guest, custom.version.routeId, custom.version.versionId);
    expectBothLegsDrawn(kept.legLines, at);
    expect(kept.legLines).toEqual(custom.answer.edited.legLines);

    const page = await pageOf(guest, custom.version.routeId);
    expect(page.versionId).toBe(custom.version.versionId);
    expectBothLegsDrawn(page.legLines, at);
  });

  it('edits a copy that holds a Custom Place: removed, moved, added from the map, the Custom Place pinned and the Route rebuilt around it', async () => {
    const owner = await device.signInAnonymously();
    const { requestId } = await offered();
    const original = await save(phoneOf(owner), owner, requestId);
    const custom = await fromServer(
      original,
      {
        op: 'custom',
        name: 'A bench by the water',
        locale: 'en',
        point: pointOffTheRoute(original),
        visitSeconds: 10 * 60,
        atIndex: 1,
      },
      SAVED_AT + 1,
    );
    await edited(phoneOf(owner), custom.version, custom.entry);

    const copier = await signUpUser();
    const web = browserOf(copier);
    const copy = await copyOf(web, copier, await pageOf(owner, original.routeId));
    // A copy carries nothing its edits are computed with: the server fills it in.
    expect(copy.travel).toBeUndefined();
    const customId = copy.route.stops[customAt(copy)];
    if (customId?.type !== 'place') throw new Error('The copy stops at the Custom Place.');

    /** The version the server keeps, with the Custom Place and both its legs drawn. */
    const keptWithCustom = async (version: RouteVersion) => {
      const kept = await versionOf(copier, version.routeId, version.versionId);
      const at = customAt(kept);
      expect(
        at,
        `${version.change?.change ?? 'the copy'} kept the Custom Place`,
      ).toBeGreaterThanOrEqual(0);
      expectBothLegsDrawn(kept.legLines, at);
      return kept;
    };
    const other = (version: RouteVersion) =>
      version.route.stops.find((stop) => stop.type === 'place' && !isCustomPlace(stop.placeId));

    // Every first edit of the copy is asked of the server, which fills its ground in first. A
    // rebuild keeps the pinned Places only: it comes first in the next test, once pinned.
    const firstStop = other(copy);
    if (firstStop === undefined) throw new Error('The copy stops at a Place of the town.');
    const firsts: RouteEdit[] = [
      { op: 'remove', stop: stopRefOf(firstStop) },
      { op: 'move', stop: stopRefOf(customId), toIndex: 0 },
      { op: 'add', placeId: placeOffTheRoute(copy), atIndex: 1 },
      { op: 'pin', placeId: customId.placeId },
    ];
    for (const edit of firsts) {
      const answer = await askServer(copy, edit);
      expect(answer.outcome, `${edit.op} as the first edit of the copy`).toBe('edited');
      if (answer.outcome !== 'edited') continue;
      const at = customAt(answer.edited);
      expect(at, `${edit.op} kept the Custom Place`).toBeGreaterThanOrEqual(0);
      expectBothLegsDrawn(answer.edited.legLines, at);
    }

    // One after the other, as a person edits it: each edit is a version of the copy.
    let current = copy;
    let at = SAVED_AT + 200;
    const removedEdit: RouteEdit = { op: 'remove', stop: stopRefOf(firstStop) };
    const removed = await fromServer(current, removedEdit, (at += 1));
    await edited(web, removed.version, removed.entry);
    current = await keptWithCustom(removed.version);

    const moving = other(current);
    if (moving === undefined) throw new Error('The copy still stops at a Place of the town.');
    const move: LocalEdit = { op: 'move', stop: stopRefOf(moving), toIndex: 0 };
    const moved = await onDevice(current, move, (at += 1));
    await edited(web, moved, move);
    current = await keptWithCustom(moved);

    const added = await fromServer(
      current,
      { op: 'add', placeId: placeOffTheRoute(current), atIndex: 1 },
      (at += 1),
    );
    await edited(web, added.version, added.entry);
    current = await keptWithCustom(added.version);

    const pin: LocalEdit = { op: 'pin', placeId: customId.placeId };
    const pinned = await onDevice(current, pin, (at += 1));
    await edited(web, pinned, pin);
    current = await keptWithCustom(pinned);

    const rebuilt = await fromServer(current, { op: 'rebuild' }, at + 1);
    await edited(web, rebuilt.version, rebuilt.entry);
    current = await keptWithCustom(rebuilt.version);
    expect(current.travel?.problem.pinnedPlaceIds).toContain(customId.placeId);
    expect(current.change).toEqual({ change: 'rebuilt' });
  });

  it('rebuilds a copy whose Custom Place came pinned, as its first edit', async () => {
    const owner = await device.signInAnonymously();
    const phone = phoneOf(owner);
    const { requestId } = await offered();
    const original = await save(phone, owner, requestId);
    const custom = await fromServer(
      original,
      {
        op: 'custom',
        name: 'Our corner',
        locale: 'en',
        point: pointOffTheRoute(original),
        visitSeconds: 10 * 60,
        atIndex: 0,
      },
      SAVED_AT + 1,
    );
    await edited(phone, custom.version, custom.entry);
    const placeId = custom.version.route.stops[customAt(custom.version)];
    if (placeId?.type !== 'place') throw new Error('The Route stops at the Custom Place.');
    const pin: LocalEdit = { op: 'pin', placeId: placeId.placeId };
    const pinned = await onDevice(custom.version, pin, SAVED_AT + 2);
    await edited(phone, pinned, pin);

    const copier = await device.signInAnonymously();
    const copy = await copyOf(phoneOf(copier), copier, await pageOf(owner, original.routeId));
    // The page tells the pin, and the copy's own request keeps it.
    expect(copy.request.pinnedPlaceIds).toContain(placeId.placeId);

    const rebuilt = await askServer(copy, { op: 'rebuild' });
    expect(rebuilt.outcome).toBe('edited');
    if (rebuilt.outcome !== 'edited') return;
    const at = customAt(rebuilt.edited);
    expect(at).toBeGreaterThanOrEqual(0);
    expectBothLegsDrawn(rebuilt.edited.legLines, at);
    expect(rebuilt.edited.travel.problem.pinnedPlaceIds).toContain(placeId.placeId);
  });
});

/**
 * A Place of the town a Route may stop at that `version` does not visit: one
 * it does not carry either where the town has one, so that the server adds it
 * with its travel times.
 */
function placeOffTheRoute(version: RouteVersion): string {
  const on = new Set(placeIdsOf(version));
  const carried = new Set([
    ...on,
    ...(version.travel?.problem.candidates ?? []).flatMap((candidate) =>
      candidate.type === 'place' ? [candidate.placeId] : [],
    ),
  ]);
  const addable = fixed.town.places.filter(
    (place) =>
      place.role === 'stop' &&
      !place.breakOnly &&
      place.status === 'open' &&
      !on.has(place.placeId),
  );
  const place = addable.find((one) => !carried.has(one.placeId)) ?? addable[0];
  if (place === undefined) throw new Error('The town has a Place off the Route.');
  return place.placeId;
}

// ── Routes of an earlier version of the city (S1.3-07) ─────────────────────

describe('Routes saved and copied before a second version of the town is published (S1.3-07)', () => {
  /** A Route, its copy, each once with and once without a Custom Place; the Place each has pinned. */
  let routes: { readonly what: string; readonly person: Person; readonly version: RouteVersion }[];
  let pinnedPlace: string;
  let first: string;
  let second: string;

  beforeAll(async () => {
    const owner = await device.signInAnonymously();
    const phone = phoneOf(owner);
    const { requestId } = await offered();
    const saved = await save(phone, owner, requestId);
    const firstStop = saved.route.stops.find((stop) => stop.type === 'place');
    if (firstStop?.type !== 'place') throw new Error('The Route stops at a Place.');
    pinnedPlace = firstStop.placeId;
    const pin: LocalEdit = { op: 'pin', placeId: pinnedPlace };
    const pinned = await onDevice(saved, pin, SAVED_AT + 1);
    await edited(phone, pinned, pin);
    const custom = await fromServer(
      pinned,
      {
        op: 'custom',
        name: 'A bench by the water',
        locale: 'en',
        point: pointOffTheRoute(pinned),
        visitSeconds: 10 * 60,
        atIndex: 1,
      },
      SAVED_AT + 2,
    );
    // The Route with a Custom Place is a Route of its own: saved again, then given one.
    const other = await save(phone, owner, requestId);
    const pinnedOther = await onDevice(other, pin, SAVED_AT + 3);
    await edited(phone, pinnedOther, pin);
    const customOther = await fromServer(
      pinnedOther,
      {
        op: 'custom',
        name: 'A bench by the water',
        locale: 'en',
        point: pointOffTheRoute(pinnedOther),
        visitSeconds: 10 * 60,
        atIndex: 1,
      },
      SAVED_AT + 4,
    );
    await edited(phone, customOther.version, customOther.entry);
    // Its Custom Place pinned too: a rebuild keeps both, the one the town no longer holds and its own.
    const customStop = customOther.version.route.stops[customAt(customOther.version)];
    if (customStop?.type !== 'place') throw new Error('The Route stops at its Custom Place.');
    const pinCustom: LocalEdit = { op: 'pin', placeId: customStop.placeId };
    const withCustom = await onDevice(customOther.version, pinCustom, SAVED_AT + 5);
    await edited(phone, withCustom, pinCustom);

    const copier = await device.signInAnonymously();
    const copyChannel = phoneOf(copier);
    const plainCopy = await copyOf(copyChannel, copier, await pageOf(owner, pinned.routeId));
    const customCopy = await copyOf(copyChannel, copier, await pageOf(owner, other.routeId));
    expect(custom.version.versions.cityVersion.versionId).toBe(fixed.town.manifest.versionId);
    routes = [
      { what: 'a saved Route', person: owner, version: pinned },
      { what: 'a saved Route with a Custom Place', person: owner, version: withCustom },
      { what: 'a copy', person: copier, version: plainCopy },
      { what: 'a copy with a Custom Place', person: copier, version: customCopy },
    ];
    for (const { version } of routes) {
      expect(placeIdsOf(version)).toContain(pinnedPlace);
    }

    // A Curator closes the pinned Place for good, and the next daily refresh publishes the town again.
    first = fixed.town.manifest.versionId;
    await api.app
      .get<PlaceChangesApi>(PLACE_CHANGES_API)
      .recordCuratorEdit(pinnedPlace, 'status', 'permanently-closed', { curatorId: 'curator' });
    const [report] = await api.app.get<CityRefreshApi>(CITY_REFRESH_API).refresh({
      cityId: fixed.town.manifest.cityId,
      now: new Date('2030-01-08T00:30:00Z'),
      referrers: api.app.get<CityVersionReferrers>(ROUTE_VERSION_REFERENCES),
    });
    second = report?.versionId ?? '';
    expect(report).toMatchObject({ outcome: 'published', removedVersions: [] });
    expect(second).not.toBe(first);
  }, 180_000);

  it.each([0, 1, 2, 3])(
    'edits each still on its own version: a Place from the map, a Custom Place (%i)',
    async (index) => {
      const route = routes[index];
      if (route === undefined) throw new Error('Four Routes.');
      const { version } = route;

      const added = await askServer(version, {
        op: 'add',
        placeId: placeOffTheRoute(version),
        atIndex: 1,
      });
      const custom = await askServer(version, {
        op: 'custom',
        name: 'Where we met',
        locale: 'en',
        point: pointOffTheRoute(version),
        visitSeconds: 15 * 60,
        atIndex: 1,
      });

      for (const answer of [added, custom]) {
        expect(answer.outcome, route.what).toBe('edited');
        if (answer.outcome !== 'edited') continue;
        // Planned on the first version, edited there: the next version names it still.
        expect(answer.edited.versions).toBeUndefined();
        expect(answer.edited.travel.problem.versions.cityVersion.versionId).toBe(first);
        expect(placeIdsOf({ ...version, route: answer.edited.route })).toContain(pinnedPlace);
      }
    },
  );

  it.each([0, 1, 2, 3])(
    'rebuilds each onto the published version, naming the closed pinned stop as a violation and keeping it (%i)',
    async (index) => {
      const route = routes[index];
      if (route === undefined) throw new Error('Four Routes.');

      const rebuilt = await askServer(route.version, { op: 'rebuild' });

      expect(rebuilt.outcome, route.what).toBe('edited');
      if (rebuilt.outcome !== 'edited') return;
      const { edited: answer } = rebuilt;
      expect(answer.versions?.cityVersion.versionId).toBe(second);
      expect(answer.travel.problem.versions.cityVersion.versionId).toBe(second);
      const at = answer.route.stops.findIndex(
        (stop) => stop.type === 'place' && stop.placeId === pinnedPlace,
      );
      expect(at, `${route.what} keeps the pinned stop`).toBeGreaterThanOrEqual(0);
      expect(answer.violations).toContainEqual({
        code: 'permanently-closed',
        stopIndex: at,
        candidateId: pinnedPlace,
        seconds: null,
        dealbreaker: null,
      });
      expect(answer.route.origin).toBe('edited');
      if (index === 1 || index === 3) expect(customAt(answer)).toBeGreaterThanOrEqual(0);
    },
  );

  it('keeps the rebuilt version on the published version, and its next edits are computed there', async () => {
    const route = routes[0];
    if (route === undefined) throw new Error('Four Routes.');
    const phone = phoneOf(route.person);
    const rebuilt = await fromServer(route.version, { op: 'rebuild' }, SAVED_AT + 10);
    await edited(phone, rebuilt.version, rebuilt.entry);

    const kept = await versionOf(route.person, rebuilt.version.routeId, rebuilt.version.versionId);
    expect(kept.versions.cityVersion.versionId).toBe(second);
    expect(kept.violations.map((violation) => violation.code)).toContain('permanently-closed');

    const next = await askServer(kept, { op: 'add', placeId: placeOffTheRoute(kept), atIndex: 1 });
    expect(next.outcome).toBe('edited');
    if (next.outcome === 'edited') {
      expect(next.edited.travel.problem.versions.cityVersion.versionId).toBe(second);
    }
  });
});
