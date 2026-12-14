import type { ChangeRecord, ChangeSort, QueueChange, QueuePlace } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { groupQueue, type QueueEntry } from './queue-order.ts';

function place(placeId: string, over: Partial<QueuePlace> = {}): QueuePlace {
  return {
    placeId,
    kindId: 'venue',
    names: [{ locale: 'ru', name: placeId, origin: 'source', local: true }],
    keyPlace: null,
    views: null,
    areaId: 'old-town',
    ...over,
  };
}

function entry(
  recordId: string,
  of: QueuePlace,
  sort: ChangeSort,
  runId: string | null = '5',
): QueueEntry {
  const record = {
    recordId,
    placeId: of.placeId,
    subject: { kind: 'attribute', attribute: 'tags', from: null, to: null },
    origin: { kind: 'source', sourceId: 'map-a' },
    evidence: {
      kind: 'source',
      recordId: 'node/1',
      snapshotId: null,
      revision: null,
      upstreamDate: null,
      retrievedOn: '2026-12-01',
    },
    state: 'proposed',
    createdAt: '2026-12-01T10:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    undoes: null,
    supersededBy: null,
    runId,
  } as ChangeRecord;
  const change: QueueChange = {
    record,
    current: null,
    sort,
    waiting: 'opened-area',
    licence: null,
  };
  return { change, place: of };
}

const runs = new Map([
  ['5', { runId: '5', sourceId: 'map-a', checkId: 'map', at: '2026-12-01T10:00:00.000Z' }],
]);

describe('the groups of the queue, ordered (ADR-0031, point 13)', () => {
  const bakery = place('1', { views: 10 });
  const museum = place('2', { keyPlace: { how: 'views' }, views: 5 });
  const tavern = place('3', { views: 900 });
  const cafe = place('4');
  const entries = [
    entry('10', bakery, 'hours'),
    entry('11', tavern, 'hours'),
    entry('12', museum, 'hours'),
    entry('13', cafe, 'hours'),
    entry('14', bakery, 'hours'),
    entry('15', tavern, 'closure'),
    entry('16', cafe, 'name', null),
  ];

  it('puts closures first and hours last, and orders Places by Key Place, popularity, age', () => {
    const groups = groupQueue(entries, { order: 'key', lowRisk: () => true, runs });
    expect(groups.map((group) => group.groupId)).toEqual([
      '5:closure',
      'source:map-a:name',
      '5:hours',
    ]);
    const hours = groups[2];
    // The museum is a Key Place; then the tavern (900 views), the bakery (10), the café (none).
    expect(hours?.places.map((one) => one.place.placeId)).toEqual(['2', '3', '1', '4']);
    // A Place's changes together, the oldest first.
    expect(hours?.places[2]?.changes.map((one) => one.record.recordId)).toEqual(['10', '14']);
    expect(hours?.run).toEqual({
      runId: '5',
      sourceId: 'map-a',
      checkId: 'map',
      at: '2026-12-01T10:00:00.000Z',
    });
    expect(groups[1]?.run).toBeNull();
  });

  it('orders by the oldest change alone when asked', () => {
    const [, , hours] = groupQueue(entries, { order: 'oldest', lowRisk: () => true, runs });
    expect(hours?.places.map((one) => one.place.placeId)).toEqual(['1', '3', '2', '4']);
  });

  it('is of low risk only when every change of the group is', () => {
    const groups = groupQueue(entries, {
      order: 'key',
      lowRisk: (change) => change.record.recordId !== '13',
      runs,
    });
    expect(groups.find((group) => group.groupId === '5:hours')?.lowRisk).toBe(false);
    expect(groups.find((group) => group.groupId === '5:closure')?.lowRisk).toBe(true);
  });
});
