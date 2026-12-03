import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemorySourceSnapshots } from '../../sources/testing/in-memory-source-snapshots.ts';
import { clientOfFake, FakeWikimedia } from '../testing/fake-wikimedia.ts';
import { startingOptionsOf, TOWN_DAY, townRequest, townText } from '../testing/invented-town.ts';
import { DuckDbQRankReader } from './qrank-file.ts';
import { QRankConnector, qrankOptionsSchema } from './qrank.connector.ts';

const ADDRESS = qrankOptionsSchema.parse(startingOptionsOf('qrank')).address;

let cache: string;
beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'popularity-qrank-'));
});
afterEach(async () => {
  await rm(cache, { recursive: true, force: true });
});

/** The snapshots, serving the town's file of QRank compressed as the real one is. */
function snapshotsWithFile(): InMemorySourceSnapshots {
  const snapshots = new InMemorySourceSnapshots(cache);
  snapshots.serve(ADDRESS, new Uint8Array(gzipSync(townText('qrank.csv'))));
  return snapshots;
}

function headOfFile(lastModified: string | null): FakeWikimedia {
  return new FakeWikimedia().on(
    (url, method) => url.href === ADDRESS && method === 'HEAD',
    lastModified === null ? { status: 500 } : { headers: { 'Last-Modified': lastModified } },
  );
}

describe('the QRank connector', () => {
  it('reads the views of each linked Place from the compressed file, and records the ones it lacks', async () => {
    const connector = new QRankConnector(
      clientOfFake(headOfFile('Mon, 30 Dec 2030 06:00:00 GMT')),
      snapshotsWithFile(),
      new DuckDbQRankReader(),
    );

    const reading = await connector.observe(townRequest(connector.sourceId));

    expect(reading.observations).toEqual([
      {
        placeId: '11',
        found: true,
        value: 52000,
        record: 'Q900000001',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '12',
        found: true,
        value: 800,
        record: 'Q900000002',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '13',
        found: false,
        value: null,
        record: 'Q900000003',
        match: 'link',
        matchScore: null,
      },
      // The file counts the item a redirect leads to, not the one the tags name.
      {
        placeId: '14',
        found: false,
        value: null,
        record: 'Q900000004',
        match: 'link',
        matchScore: null,
      },
      {
        placeId: '19',
        found: true,
        value: 9100,
        record: 'Q900000006',
        match: 'link',
        matchScore: null,
      },
    ]);
  });

  it('keeps the file with the day the server says it was built, which is the period it measures', async () => {
    const fake = headOfFile('Mon, 30 Dec 2030 06:00:00 GMT');
    const snapshots = snapshotsWithFile();
    const connector = new QRankConnector(clientOfFake(fake), snapshots, new DuckDbQRankReader());

    const reading = await connector.observe(townRequest(connector.sourceId));

    expect(reading.period).toBe('2030-12-30');
    expect(reading.snapshot).toMatchObject({
      sourceId: 'qrank',
      upstreamDate: '2030-12-30',
      licence: 'open',
    });
    expect(reading.snapshot?.kept?.mediaType).toBe('application/gzip');
    expect(snapshots.downloads).toEqual([ADDRESS]);
    expect(fake.requests.map((one) => [one.method, one.userAgent])).toEqual([
      ['HEAD', 'PromenadeTest/0.0 (client of a test)'],
    ]);
  });

  it('still reads the file when the server says not when it was built, for the day of the run', async () => {
    const connector = new QRankConnector(
      clientOfFake(headOfFile(null)),
      snapshotsWithFile(),
      new DuckDbQRankReader(),
    );
    const reading = await connector.observe(townRequest(connector.sourceId));
    expect(reading.period).toBe(TOWN_DAY);
    expect(reading.observations.filter((one) => one.found)).toHaveLength(3);
  });

  it('asks for nothing in a city whose Places name no item', async () => {
    const fake = headOfFile('Mon, 30 Dec 2030 06:00:00 GMT');
    const snapshots = snapshotsWithFile();
    const connector = new QRankConnector(clientOfFake(fake), snapshots, new DuckDbQRankReader());

    const unlinked = townRequest(connector.sourceId).places.filter(
      (place) => place.wikidataItem === null,
    );
    const reading = await connector.observe(townRequest(connector.sourceId, { places: unlinked }));

    expect(reading).toEqual({ period: TOWN_DAY, snapshot: null, observations: [] });
    expect(fake.requests).toHaveLength(0);
    expect(snapshots.downloads).toEqual([]);
  });

  it('fails when the file cannot be fetched, so that the run keeps its last values', async () => {
    const connector = new QRankConnector(
      clientOfFake(headOfFile(null)),
      new InMemorySourceSnapshots(cache),
      new DuckDbQRankReader(),
    );
    await expect(connector.observe(townRequest(connector.sourceId))).rejects.toThrow();
  });
});
