import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ROUTES_JOURNAL_STREAM } from '@promenade/contracts';
import { sampleRouteEntries } from '@promenade/contracts/testing';
import { afterAll, describe, expect, it } from 'vitest';

import { type Device, startDevice } from './device.ts';

const folder = mkdtempSync(join(tmpdir(), 'journal-suite-device-'));
const devices: Device[] = [];

afterAll(async () => {
  await Promise.all(devices.map((device) => device.close()));
  rmSync(folder, { recursive: true, force: true });
});

describe('a phone of the suite', () => {
  it('runs the device code over its file, and keeps what it committed when its process is killed', async () => {
    const device = await startDevice({
      databasePath: join(folder, 'phone.db'),
      // Nothing listens here: every batch has no answer.
      journalUrl: 'http://127.0.0.1:9',
      token: 'no-token',
      client: 'mobile/0.0.0',
      device: 0,
      timeoutMilliseconds: 500,
      fault: null,
    });
    devices.push(device);

    for (const entry of sampleRouteEntries(7, 3)) {
      await device.append({ stream: ROUTES_JOURNAL_STREAM, outingId: null, ...entry });
    }
    const { report } = await device.send(2);
    expect(report.outcome).toBe('unreachable');

    const before = await device.inspect();
    await device.kill();
    await expect(device.inspect()).rejects.toThrow('gone');
    await device.restart();
    const after = await device.inspect();

    expect(before).toEqual({
      deviceId: device.deviceId,
      entries: 3,
      streams: [{ stream: ROUTES_JOURNAL_STREAM, lastSequence: 3 }],
      refused: [],
    });
    expect(after).toEqual(before);
  });
});
