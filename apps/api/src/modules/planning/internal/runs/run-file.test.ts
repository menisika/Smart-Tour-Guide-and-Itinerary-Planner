import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { routeRequestSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  readRunFile,
  requestsOfRunFile,
  ROUTE_RUNS_DIR,
  RouteRunFileError,
  type RouteRunFile,
} from './run-file.ts';

/** A file of two requests in a city of the test; the city is data, here as everywhere. */
const twoRequests: RouteRunFile = {
  about: 'Two requests of a test.',
  cityId: 'a-city',
  requests: [
    {
      label: 'an hour from the square, neutral',
      leavesAt: '2030-01-08T10:00:00+03:00',
      request: {
        travelMode: 'foot',
        members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
        start: { kind: 'point', latitude: 1.0001, longitude: 2.0002 },
        finish: { kind: 'point', latitude: 1.0001, longitude: 2.0002 },
        durationSeconds: 3600,
        goInside: true,
        unusualPercent: 50,
        excludeUnknownHours: false,
        pinnedPlaceIds: [],
        requestedKindIds: [],
        break: 'auto',
        optionNumber: 0,
      },
    },
    {
      label: 'two hours on a Saturday evening, art liked',
      leavesAt: '2030-01-12T18:30:00Z',
      request: {
        travelMode: 'foot',
        members: [
          {
            memberId: 'member-1',
            interests: [{ themeId: 'art', attitude: 'like' }],
            dealbreakers: ['no-stairs'],
            pace: 'relaxed',
          },
        ],
        start: { kind: 'point', latitude: 1.0001, longitude: 2.0002 },
        finish: { kind: 'point', latitude: 1.0005, longitude: 2.0009 },
        durationSeconds: 7200,
        goInside: false,
        unusualPercent: 80,
        excludeUnknownHours: true,
        pinnedPlaceIds: [],
        requestedKindIds: [],
        break: 'requested',
        optionNumber: 0,
      },
    },
  ],
};

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'route-runs-'));
  await writeFile(join(folder, 'two-requests.json'), JSON.stringify(twoRequests));
  await writeFile(join(folder, 'not-json.json'), '{ "cityId": ');
  await writeFile(
    join(folder, 'wrong.json'),
    JSON.stringify({
      cityId: 'a-city',
      requests: [
        { ...twoRequests.requests[0], leavesAt: '10:00' },
        {
          ...twoRequests.requests[1],
          request: { ...twoRequests.requests[1]?.request, when: { kind: 'now' } },
        },
      ],
    }),
  );
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('a file of Route requests', () => {
  it('is read by its name and becomes requests of the wire, in its order', async () => {
    const file = await readRunFile('two-requests', folder);

    const requests = requestsOfRunFile(file);

    expect(requests.map((one) => one.label)).toEqual([
      'an hour from the square, neutral',
      'two hours on a Saturday evening, art liked',
    ]);
    for (const { request } of requests) {
      expect(routeRequestSchema.parse(request)).toEqual(request);
      expect(request.cityId).toBe('a-city');
    }
  });

  it('turns the instant the Party leaves into seconds since the epoch, by its offset', async () => {
    const [first, second] = requestsOfRunFile(await readRunFile('two-requests', folder));

    expect(first?.request.when).toEqual({
      kind: 'at',
      startAt: Date.UTC(2030, 0, 8, 7, 0, 0) / 1000,
    });
    expect(second?.request.when).toEqual({
      kind: 'at',
      startAt: Date.UTC(2030, 0, 12, 18, 30, 0) / 1000,
    });
  });

  it('with a name that is no file, names the runs the folder holds', async () => {
    const reading = readRunFile('three-requests', folder);

    await expect(reading).rejects.toThrow(RouteRunFileError);
    await expect(reading).rejects.toThrow('not-json, two-requests, wrong');
  });

  it('refuses a name that could reach outside the folder', async () => {
    await expect(readRunFile('../two-requests', folder)).rejects.toThrow(
      'a name is lower-case letters, digits and hyphens',
    );
    await expect(readRunFile('', folder)).rejects.toThrow(RouteRunFileError);
  });

  it('refuses a file that is not JSON', async () => {
    await expect(readRunFile('not-json', folder)).rejects.toThrow('is not JSON');
  });

  it('names every problem of a file that does not hold a run, by where it lies', async () => {
    const reading = readRunFile('wrong', folder);

    await expect(reading).rejects.toThrow('requests[0].leavesAt');
    // A run asks at a stated time, never "now": the file has no field for it.
    await expect(reading).rejects.toThrow('requests[1].request');
  });
});

describe('the files of data/route-runs', () => {
  it('each hold a run of requests the planning endpoint takes', async () => {
    const names = (await readdir(ROUTE_RUNS_DIR))
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length));
    expect(names.length).toBeGreaterThan(0);

    for (const name of names) {
      const requests = requestsOfRunFile(await readRunFile(name));
      expect(requests.length, name).toBeGreaterThan(0);
      for (const { request } of requests)
        expect(routeRequestSchema.safeParse(request).success).toBe(true);
      // Two runs of a file are compared request by request: a label tells them apart on the page.
      expect(new Set(requests.map((one) => one.label)).size, name).toBe(requests.length);
    }
  });
});
