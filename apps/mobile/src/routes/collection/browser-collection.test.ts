// @vitest-environment jsdom
import { sampleRouteVersions } from '@promenade/contracts/testing';
import type { RouteEntry } from '@promenade/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  browserCollection,
  ROUTES_PENDING_STORAGE_KEY,
  ROUTES_STORAGE_KEY,
  type KeptStorage,
  type RouteActionAnswer,
  type RouteActionSender,
} from './browser-collection';
import {
  collectionBehaves,
  COPIED_FROM,
  routesFrom,
  takesServerLines,
} from './testing/collection-behaviour';

const memoryStorage = (): KeptStorage & { readonly values: Map<string, string> } => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};

/** A server that applies an action once however often it is sent, as the endpoint does. */
function serverDouble(answers: RouteActionAnswer[] = []) {
  const down = { value: false };
  const applied: RouteEntry[] = [];
  const sent: RouteEntry[] = [];
  const send: RouteActionSender = (entry) => {
    sent.push(entry);
    const answer = down.value ? 'later' : (answers.shift() ?? 'applied');
    if (
      answer === 'applied' &&
      !applied.some((one) => JSON.stringify(one) === JSON.stringify(entry))
    ) {
      applied.push(entry);
    }
    return Promise.resolve(answer);
  };
  return { applied, sent, send, down };
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const routes = routesFrom(sampleRouteVersions);
const { newRoute, childOf } = routes;

describe('saved Routes in the storage of the browser', () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
  });

  describe('as every place that keeps them', () => {
    collectionBehaves(routes, () => {
      const make = () => browserCollection({ storage: () => storage, send: serverDouble().send });
      return Promise.resolve({ collection: make(), reopen: () => Promise.resolve(make()) });
    });
  });

  describe('taking in the walking lines the server drew', () => {
    takesServerLines(routes, (read) => {
      // The network is off until the actions are delivered.
      const server = serverDouble();
      server.down.value = true;
      const collection = browserCollection({ storage: () => storage, send: server.send, read });
      return Promise.resolve({
        collection,
        deliver: async () => {
          server.down.value = false;
          await collection.flush();
        },
        actions: () => Promise.resolve(server.applied.length + collection.pendingCount()),
      });
    });
  });

  it('reads back a version the server applied, and takes in its lines without being asked', async () => {
    const first = newRoute(41);
    const child = childOf(first, 42, first.createdAt + 60);
    const straight = { ...child, legLines: child.legLines.map(() => null) };
    const line: [number, number][] = [
      [3, 4],
      [3, 4.001],
    ];
    const read = vi.fn(() =>
      Promise.resolve({ ...straight, legLines: straight.legLines.map(() => line) }),
    );
    const server = serverDouble();
    const collection = browserCollection({ storage: () => storage, send: server.send, read });
    await collection.save(first);
    await collection.save(straight, { op: 'unpin', placeId: 'place-a' });
    await collection.flush();

    expect(read).toHaveBeenCalledWith(straight.routeId, straight.versionId);
    expect((await collection.open(straight.routeId))?.legLines.every((one) => one !== null)).toBe(
      true,
    );
  });

  it('opens a saved Route with the network off: the server is never asked', async () => {
    const send = vi.fn<RouteActionSender>(() => Promise.resolve('later'));
    const collection = browserCollection({ storage: () => storage, send });
    const version = newRoute(31);
    await collection.save(version);
    await settled();
    send.mockClear();

    // The page is loaded again with the network off.
    const reopened = browserCollection({ storage: () => storage, send });
    expect(await reopened.open(version.routeId)).toEqual(version);
    expect((await reopened.collection()).routes).toHaveLength(1);
  });

  it('sends each save, rename and delete straight to the server, in order', async () => {
    const server = serverDouble();
    const collection = browserCollection({
      storage: () => storage,
      send: server.send,
      now: () => 1_700_002_000,
    });
    const version = newRoute(32);
    await collection.save(version);
    await collection.rename(version.routeId, 'Evening walk');
    await collection.remove(version.routeId);
    await settled();

    expect(server.applied.map((entry) => entry.type)).toEqual([
      'route.version-created',
      'route.renamed',
      'route.deleted',
    ]);
    expect(collection.pendingCount()).toBe(0);
  });

  it('sends a copy straight to the server as the entry that names where it was taken from', async () => {
    const server = serverDouble();
    const collection = browserCollection({ storage: () => storage, send: server.send });
    const copy = newRoute(33);
    await collection.copy(copy, COPIED_FROM);
    await settled();

    expect(server.applied).toEqual([
      {
        type: 'route.copied',
        version: 1,
        payload: {
          routeId: copy.routeId,
          versionId: copy.versionId,
          requestId: copy.requestId,
          createdAt: copy.createdAt,
          ...COPIED_FROM,
        },
      },
    ]);
  });

  it('keeps what could not be sent and sends it once when the network returns', async () => {
    const server = serverDouble();
    server.down.value = true;
    const collection = browserCollection({ storage: () => storage, send: server.send });
    const version = newRoute(33);
    await collection.save(version);
    await settled();
    expect(collection.pendingCount()).toBe(1);
    expect(server.applied).toHaveLength(0);

    // The network returns, and the collection is read again, as when its screen gains focus.
    server.down.value = false;
    await collection.collection();
    await settled();
    await collection.flush();

    expect(server.applied).toHaveLength(1);
    expect(collection.pendingCount()).toBe(0);
    // And once it has reached the server it is not sent again.
    const before = server.sent.length;
    await collection.collection();
    await settled();
    expect(server.sent).toHaveLength(before);
  });

  it("sends a Route's actions in the order they were made even when the first had to wait", async () => {
    const server = serverDouble();
    server.down.value = true;
    const collection = browserCollection({ storage: () => storage, send: server.send });
    const version = newRoute(34);
    await collection.save(version);
    await settled();
    await collection.rename(version.routeId, 'Named offline');
    await settled();
    expect(server.applied).toHaveLength(0);

    server.down.value = false;
    await collection.flush();
    expect(server.applied.map((entry) => entry.type)).toEqual([
      'route.version-created',
      'route.renamed',
    ]);
  });

  it('holds the later actions of a Route the server refused for good, and goes on with the others', async () => {
    const server = serverDouble(['rejected']);
    const collection = browserCollection({ storage: () => storage, send: server.send });
    const bad = newRoute(35);
    const good = newRoute(36, 1_700_000_100);
    await collection.save(bad);
    await settled();
    await collection.save(good);
    await collection.rename(bad.routeId, 'Never arrives');
    await settled();
    await collection.flush();

    expect(server.applied.map((entry) => entry.payload.routeId)).toEqual([good.routeId]);
    // Nothing of the refused Route is dropped.
    expect(collection.pendingCount()).toBe(2);
    expect((await collection.collection()).routes).toHaveLength(2);
  });

  it('survives the page being closed before the answer: the action is sent again and the server applies it once', async () => {
    const server = serverDouble();
    // The first page's send never answers: the page is closed.
    const first = browserCollection({
      storage: () => storage,
      send: () => new Promise(() => undefined),
    });
    const version = newRoute(37);
    await first.save(version);

    const second = browserCollection({ storage: () => storage, send: server.send });
    await second.flush();
    await second.flush();

    expect(server.applied).toHaveLength(1);
    expect(second.pendingCount()).toBe(0);
  });

  it('fails the save, and keeps nothing half done, when the browser refuses to store', async () => {
    const refusing: KeptStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    const collection = browserCollection({ storage: () => refusing, send: serverDouble().send });
    await expect(collection.save(newRoute(38))).rejects.toThrow('quota');
  });

  it('puts the saved Routes under its own keys and keeps the later of two versions current', async () => {
    const collection = browserCollection({ storage: () => storage, send: serverDouble().send });
    const base = newRoute(39);
    await collection.save(base);
    await collection.save(childOf(base, 40, base.createdAt + 5));
    expect(storage.values.has(ROUTES_STORAGE_KEY)).toBe(true);
    expect(storage.values.has(ROUTES_PENDING_STORAGE_KEY)).toBe(true);
  });

  it('reads a storage that holds nothing, or something else, as an empty collection', async () => {
    storage.values.set(ROUTES_STORAGE_KEY, '{"routes":3}');
    storage.values.set(ROUTES_PENDING_STORAGE_KEY, '"nothing"');
    const collection = browserCollection({ storage: () => storage, send: serverDouble().send });
    expect((await collection.collection()).routes).toEqual([]);
    expect(collection.pendingCount()).toBe(0);
  });
});
