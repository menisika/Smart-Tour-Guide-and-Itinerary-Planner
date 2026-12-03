import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database, UnitOfWork } from '../../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import type { SeedApi } from '../../../places.api.ts';
import { seedOfContent } from '../../seed/seed-files.ts';
import { smallSeed } from '../../seed/testing/small-seed.ts';
import { SnapshotCache } from '../snapshot-cache.ts';
import {
  SnapshotAddressError,
  SnapshotChecksumError,
  SnapshotDownloadError,
  SourceSnapshotsStore,
} from '../source-snapshots-store.ts';
import { ServedNetwork } from './served-network.ts';

/**
 * What the snapshots of Sources must do against a real Postgres with the
 * migrations applied, and an object store: `apps/api/integration/` runs this
 * suite on a database of its own (`pnpm test:integration`). The network is a
 * double — a test never reaches a Source — that answers what the suite
 * serves and keeps every request it was sent.
 */
export interface SourceSnapshotsContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  /** The object store the files are kept in: in memory, or the S3 adapter. */
  readonly objects: ObjectStore;
  /** Loads a seed, so that a city is there to record inputs of. */
  readonly seed: Pick<SeedApi, 'ensureSeedLoaded'>;
}

const USER_AGENT = 'promenade-tests/1 (+https://example.test/about)';
const md5Of = (content: Uint8Array) => createHash('md5').update(content).digest('hex');
const sha256Of = (content: Uint8Array) => createHash('sha256').update(content).digest('hex');

export function describeSourceSnapshots(context: () => SourceSnapshotsContext): void {
  describe('the snapshots of Sources', () => {
    let network: ServedNetwork;
    let cacheDir: string;
    let store: SourceSnapshotsStore;
    /** Each test names its own Source, so that what one keeps is not what another finds. */
    let sourceId: string;
    let address: string;
    let checksumAddress: string;
    let content: Uint8Array;

    beforeAll(async () => {
      cacheDir = await mkdtemp(join(tmpdir(), 'promenade-snapshots-'));
      const { unitOfWork, seed } = context();
      await unitOfWork.run((tx) =>
        seed.ensureSeedLoaded(tx, {
          seed: seedOfContent(smallSeed(), 'small seed'),
          origin: 'small seed',
        }),
      );
    });

    afterAll(async () => {
      await rm(cacheDir, { recursive: true, force: true });
    });

    beforeEach(() => {
      network = new ServedNetwork();
      store = new SourceSnapshotsStore(
        context().database,
        context().objects,
        new SnapshotCache(cacheDir),
        { userAgent: USER_AGENT },
        network.get,
      );
      sourceId = `extracts-${randomBytes(4).toString('hex')}`;
      address = `https://extracts.example.test/${sourceId}/country-261201.osm.pbf`;
      checksumAddress = `${address}.md5`;
      content = new TextEncoder().encode(`an extract ${randomBytes(16).toString('hex')}`);
      network.serve(address, content);
      network.serve(checksumAddress, `${md5Of(content)}  country-261201.osm.pbf\n`);
    });

    const fetchExtract = (upstream?: { checksumAddress?: string; date?: string }) =>
      store.fetch({
        sourceId,
        address,
        mediaType: 'application/x-protobuf',
        extension: 'osm.pbf',
        ...(upstream === undefined ? {} : { upstream }),
      });

    describe('a fetch', () => {
      it('keeps the file in the private bucket under its hash, with a record of where it came from', async () => {
        const snapshot = await fetchExtract({ checksumAddress, date: '2026-12-01' });
        const sha256 = sha256Of(content);

        expect(snapshot).toMatchObject({
          snapshotId: `${sourceId}/${sha256}`,
          sourceId,
          address,
          upstreamDate: '2026-12-01',
          upstreamChecksum: md5Of(content),
          kept: {
            sha256,
            bucket: 'private',
            key: `sources/${sourceId}/${sha256}.pbf`,
            size: content.byteLength,
            mediaType: 'application/x-protobuf',
          },
          licence: 'open',
        });
        const object = await context().objects.get({
          bucket: 'private',
          key: snapshot.kept?.key ?? '',
        });
        expect(object?.content).toEqual(content);
        expect(await store.byId(snapshot.snapshotId)).toEqual(snapshot);
        expect(network.take()).toEqual([checksumAddress, address]);
      });

      it('downloads nothing when the checksum the Source publishes is that of a kept snapshot', async () => {
        const first = await fetchExtract({ checksumAddress });
        network.take();

        const again = await fetchExtract({ checksumAddress });

        expect(again).toEqual(first);
        expect(network.take()).toEqual([checksumAddress]);
      });

      it('downloads nothing when the Source dates the file as the kept snapshot of that address', async () => {
        const first = await fetchExtract({ date: '2026-12-01' });
        network.take();

        expect(await fetchExtract({ date: '2026-12-01' })).toEqual(first);
        expect(network.take()).toEqual([]);
      });

      it('asks the Source nothing for a dated file it keeps, even one the Source took down', async () => {
        const first = await fetchExtract({ checksumAddress, date: '2026-12-01' });
        network.take();
        network.serve(address, 404);
        network.serve(checksumAddress, 404);

        expect(await fetchExtract({ checksumAddress, date: '2026-12-01' })).toEqual(first);
        expect(network.take()).toEqual([]);
      });

      it('answers the known snapshot for a download whose hash is known, and keeps nothing new', async () => {
        const first = await fetchExtract();
        const again = await fetchExtract({ checksumAddress });

        expect(again.snapshotId).toBe(first.snapshotId);
        expect(again.upstreamChecksum).toBe(md5Of(content));
        expect(await store.latest(sourceId)).toEqual(again);
        // What it learnt of the upstream spares the next fetch its download.
        network.take();
        await fetchExtract({ checksumAddress });
        expect(network.take()).toEqual([checksumAddress]);
      });

      it('keeps nothing when the file is not the one the checksum names', async () => {
        network.serve(checksumAddress, `${'0'.repeat(32)}  country-261201.osm.pbf\n`);

        await expect(fetchExtract({ checksumAddress })).rejects.toThrow(SnapshotChecksumError);
        expect(await store.latest(sourceId)).toBeNull();
        const key = `sources/${sourceId}/${sha256Of(content)}.pbf`;
        expect(await context().objects.head({ bucket: 'private', key })).toBeNull();
      });

      it('keeps nothing when the Source does not give the file', async () => {
        network.serve(address, 503);

        await expect(fetchExtract()).rejects.toThrow(SnapshotDownloadError);
        expect(await store.latest(sourceId)).toBeNull();
      });

      it('says what it comes from in the User-Agent of the configuration, and nothing else of who asks', async () => {
        await fetchExtract({ checksumAddress });

        expect(network.requests.map((request) => request.userAgent)).toEqual([
          USER_AGENT,
          USER_AGENT,
        ]);
      });

      it('refuses an address that carries a key, a token or credentials, and asks nothing', async () => {
        for (const secret of [
          `${address}?key=abc`,
          `${address}?access_token=abc`,
          'https://user:password@extracts.example.test/file.pbf',
          'ftp://extracts.example.test/file.pbf',
        ]) {
          await expect(
            store.fetch({ sourceId, address: secret, mediaType: 'application/x-protobuf' }),
          ).rejects.toThrow(SnapshotAddressError);
        }
        expect(network.take()).toEqual([]);
      });
    });

    describe('a file of the cache', () => {
      it('is the kept file, brought back from the bucket when the cache lost it or altered it', async () => {
        const snapshot = await fetchExtract();
        const path = await store.localFile(snapshot);
        expect(new Uint8Array(await readFile(path))).toEqual(content);

        await rm(path);
        expect(new Uint8Array(await readFile(await store.localFile(snapshot)))).toEqual(content);

        await writeFile(path, 'altered');
        expect(new Uint8Array(await readFile(await store.localFile(snapshot)))).toEqual(content);
        expect(network.take()).toEqual([address]);
      });

      it('is refused for a snapshot that is not kept', async () => {
        const map = await store.reference({
          sourceId,
          address: 'https://maps.example.test/20261202.pmtiles',
          upstreamDate: '2026-12-02',
        });

        await expect(store.localFile(map)).rejects.toThrow(/not kept/);
      });
    });

    describe('a file made here', () => {
      it('is kept once under its hash, from memory or from a file', async () => {
        const seed = new TextEncoder().encode('{"a seed":true}');
        const kept = await store.keep({
          sourceId,
          address: `derived:${sourceId}/0`,
          file: { content: seed },
          mediaType: 'application/json',
          extension: 'json',
          upstreamDate: '2026-12-01',
        });
        const file = join(cacheDir, `seed-${sourceId}.json`);
        await writeFile(file, seed);
        const again = await store.keep({
          sourceId,
          address: `derived:${sourceId}/0`,
          file: { path: file },
          mediaType: 'application/json',
          extension: 'json',
        });

        expect(again).toEqual(kept);
        expect(kept).toMatchObject({
          snapshotId: `${sourceId}/${sha256Of(seed)}`,
          upstreamDate: '2026-12-01',
          kept: { key: `sources/${sourceId}/${sha256Of(seed)}.json`, size: seed.byteLength },
        });
      });

      it('may name the addresses it was read at, but none with a token', async () => {
        const keep = (address: string) =>
          store.keep({
            sourceId,
            address,
            file: { content: new TextEncoder().encode('{}') },
            mediaType: 'application/json',
          });

        await expect(
          keep('https://a.example.test/wiki/A https://b.example.test/wiki/B'),
        ).resolves.toMatchObject({
          sourceId,
        });
        await expect(keep('https://a.example.test/w/api.php?token=abc')).rejects.toThrow(
          SnapshotAddressError,
        );
      });
    });

    describe('a file read where it is', () => {
      it('is recorded once by its upstream date, and not kept', async () => {
        const request = {
          sourceId,
          address: 'https://maps.example.test/20261202.pmtiles',
          upstreamDate: '2026-12-02',
        };
        const map = await store.reference(request);

        expect(map).toMatchObject({
          snapshotId: `${sourceId}/2026-12-02`,
          address: request.address,
          upstreamDate: '2026-12-02',
          upstreamChecksum: null,
          kept: null,
        });
        expect(await store.reference(request)).toEqual(map);
        expect(network.take()).toEqual([]);
      });
    });

    describe('the inputs of a city', () => {
      it('are recorded by role, one per role, and read in the order of the roles', async () => {
        const extract = await fetchExtract();
        const map = await store.reference({
          sourceId,
          address: 'https://maps.example.test/20261202.pmtiles',
          upstreamDate: '2026-12-02',
        });
        const seed = await store.keep({
          sourceId,
          address: `derived:${extract.snapshotId}`,
          file: { content: new TextEncoder().encode(`{"seed":"${sourceId}"}`) },
          mediaType: 'application/json',
        });

        await store.recordCityInput('city-a', 'seed', extract.snapshotId);
        await store.recordCityInput('city-a', 'map', map.snapshotId);
        await store.recordCityInput('city-a', 'extract', extract.snapshotId);
        await store.recordCityInput('city-a', 'seed', seed.snapshotId);

        expect(await store.cityInputs('city-a')).toEqual([
          { role: 'extract', snapshot: extract },
          { role: 'map', snapshot: map },
          { role: 'seed', snapshot: seed },
        ]);
        expect(await store.cityInputs('city-nowhere')).toEqual([]);
      });

      it('are refused for a city the base does not hold', async () => {
        const extract = await fetchExtract();

        await expect(
          store.recordCityInput('city-nowhere', 'extract', extract.snapshotId),
        ).rejects.toThrow();
      });
    });
  });
}
