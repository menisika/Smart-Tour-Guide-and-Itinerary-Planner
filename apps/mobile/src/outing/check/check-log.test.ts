import { describe, expect, it } from 'vitest';

import { openNodeDatabase } from '../../storage/testing/node-sqlite';
import { openCheckLog } from './check-log';

describe('the log of the device check', () => {
  it('keeps its lines in order and gives the latest first', async () => {
    const log = await openCheckLog(openNodeDatabase());
    await log.append({ atMs: 1000, kind: 'session', detail: { started: true } });
    await log.append({
      atMs: 2000,
      kind: 'trigger',
      detail: { type: 'arrived', app: 'background' },
    });

    expect(await log.count()).toBe(2);
    expect((await log.recent(1)).map((entry) => entry.kind)).toEqual(['trigger']);
  });

  it('exports one JSON object a line, oldest first, with the time written out', async () => {
    const log = await openCheckLog(openNodeDatabase());
    await log.append({
      atMs: Date.UTC(2026, 11, 13, 10, 0, 0),
      kind: 'fix-gap',
      detail: { seconds: 21 },
    });
    await log.append({
      atMs: Date.UTC(2026, 11, 13, 10, 1, 0),
      kind: 'focus',
      detail: { change: 'lowered' },
    });

    expect(await log.exportText()).toBe(
      '{"at":"2026-12-13T10:00:00.000Z","kind":"fix-gap","seconds":21}\n' +
        '{"at":"2026-12-13T10:01:00.000Z","kind":"focus","change":"lowered"}\n',
    );
  });

  it('is emptied before a new walk, and keeps its settings across', async () => {
    const database = openNodeDatabase();
    const log = await openCheckLog(database);
    await log.append({ atMs: 1, kind: 'app', detail: { state: 'background' } });
    await log.keep('source', 'simulated');
    await log.keep('source', 'device');
    await log.clear();

    const again = await openCheckLog(database);
    expect(await again.count()).toBe(0);
    expect(await again.setting('source')).toBe('device');
    expect(await again.setting('unknown')).toBeNull();
  });
});
