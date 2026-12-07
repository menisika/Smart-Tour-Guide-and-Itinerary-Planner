// @vitest-environment jsdom
import { readJournalEntry, type RouteEntry, stopRefOf } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { browserCollection, type KeptStorage } from '../../collection/browser-collection';
import { editableVersion } from '../../saved/testing/editable-version';
import { editingEngine, type EditTransport } from './engine';

const memoryStorage = (): KeptStorage => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};

/** Lets the entries waiting to be sent go out. */
const settled = async () => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** A device with no network: the server is never reached. */
const offline: EditTransport = () => Promise.resolve({ kind: 'unreachable' });

function deviceWith(transport: EditTransport) {
  const sent: RouteEntry[] = [];
  const store = memoryStorage();
  const collection = browserCollection({
    storage: () => store,
    send: (entry) => {
      // The server of the saved Routes takes each entry; only the edits are computed offline.
      sent.push(entry);
      return Promise.resolve('applied');
    },
  });
  let id = 0;
  const making = {
    newId: () => {
      id += 1;
      return `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
    },
    now: () => 1_900_000_000 + id,
  };
  return { collection, sent, engine: editingEngine({ collection, transport, making }) };
}

describe('editing a saved Route on this device', () => {
  it('removes, moves, pins and replaces with no network, each edit a version naming its parent', async () => {
    const { version } = editableVersion(11);
    const { collection, engine, sent } = deviceWith(offline);
    await collection.save(version);

    const [first, second] = version.route.stops;
    if (first?.type !== 'place' || second?.type !== 'place')
      throw new Error('Two Places expected.');

    let current = version;
    const steps = [
      { op: 'move' as const, stop: stopRefOf(first), toIndex: 1 },
      { op: 'pin' as const, placeId: first.placeId },
      { op: 'remove' as const, stop: stopRefOf(second) },
    ];
    for (const edit of steps) {
      const outcome = await engine.edit(current, edit);
      if (outcome.kind !== 'edited') throw new Error(`The edit came to ${outcome.kind}.`);
      expect(outcome.version.parentVersionId).toBe(current.versionId);
      expect(outcome.version.routeId).toBe(version.routeId);
      current = outcome.version;
    }

    const similar = engine.similar(current, first.placeId, 5);
    if (similar.length > 0 && similar[0] !== undefined) {
      const outcome = await engine.edit(current, {
        op: 'replace',
        placeId: first.placeId,
        withPlaceId: similar[0].placeId,
      });
      expect(outcome.kind).toBe('edited');
      if (outcome.kind === 'edited') current = outcome.version;
    }

    const versions = await collection.versions(version.routeId);
    expect(versions.length).toBe(similar.length > 0 ? 5 : 4);
    expect((await collection.open(version.routeId))?.versionId).toBe(current.versionId);
    // Each edit is told to the server as its entry, which holds no coordinate.
    await settled();
    const edited = sent.filter((entry) => entry.type === 'route.version-edited');
    expect(edited.length).toBe(versions.length - 1);
    for (const entry of edited) expect(readJournalEntry(entry)).toMatchObject({ ok: true });
  });

  it('adding a Place from the map with no network answers that it needs one, and changes nothing', async () => {
    const { version } = editableVersion(12);
    const { collection, engine } = deviceWith(offline);
    await collection.save(version);
    const spare = version.travel?.spares[0];
    if (spare === undefined) throw new Error('A spare Place expected.');

    expect(await engine.edit(version, { op: 'add', placeId: spare.placeId, atIndex: 0 })).toEqual({
      kind: 'needs-network',
    });
    expect(await engine.edit(version, { op: 'rebuild' })).toEqual({ kind: 'needs-network' });
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });

  it('refuses an edit that does not apply, and keeps nothing', async () => {
    const { version } = editableVersion(13);
    const { collection, engine } = deviceWith(offline);
    await collection.save(version);
    expect(
      await engine.edit(version, { op: 'remove', stop: { type: 'place', placeId: 'not-there' } }),
    ).toEqual({ kind: 'refused', code: 'stop-not-on-route' });
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });

  it('adopts an edit the server computed by its identifier', async () => {
    const { version, problem } = editableVersion(14);
    const [, second] = version.route.stops;
    if (second === undefined) throw new Error('A second stop expected.');
    const offlineDevice = deviceWith(offline);
    // What the server would answer: here, the removal the device computes itself.
    const local = await offlineDevice.engine.edit(version, {
      op: 'remove',
      stop: stopRefOf(second),
    });
    if (local.kind !== 'edited') throw new Error('The removal was not made.');
    const editId = '11111111-2222-4333-8444-555555555555';
    const { collection, engine, sent } = deviceWith(() =>
      Promise.resolve({
        kind: 'ok',
        data: {
          outcome: 'edited',
          editId,
          edited: {
            route: local.version.route,
            legLines: local.version.legLines,
            violations: local.version.violations,
            places: local.version.places,
            breaks: local.version.breaks,
            travel: local.version.travel ?? { problem, spares: [] },
            change: { change: 'rebuilt' },
          },
        },
      }),
    );
    await collection.save(version);

    const outcome = await engine.edit(version, { op: 'rebuild' });
    if (outcome.kind !== 'edited') throw new Error(`The edit came to ${outcome.kind}.`);
    expect(outcome.version.parentVersionId).toBe(version.versionId);
    await settled();
    const entry = sent.find((one) => one.type === 'route.version-edited');
    expect(entry?.payload).toMatchObject({ edit: { op: 'adopt', editId } });
  });
});
