import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { City } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../../ports/object-store/testing/in-memory-object-store.ts';
import { readSeed } from '../../seed/seed-files.ts';
import { readMapArchiveHeader, tileEntriesOf, zoomOfTileId } from './map-archive.ts';
import { mapAreaOf } from './map-area.ts';
import { MapSourceUnavailableError } from './map-extractor.ts';
import { cityMapSettings } from './map-settings.ts';
import { PmtilesExtractor } from './pmtiles-extractor.ts';
import { describeCityMapCutter } from './testing/city-map-cutter.suite.ts';
import { SHALLOWER_TOWN_ARCHIVE, TOWN_ARCHIVE } from './testing/fixture-archives.ts';
import { type ArchiveTile, writeMapArchive } from './testing/map-archive-writer.ts';

/**
 * The cut with the real `pmtiles` tool, on the fixture archives of the fixed
 * town. It runs where the tool is: `PMTILES_BIN` names it, or it is on the
 * `PATH` — as in the image, and in the pipeline, which installs the version
 * the `Dockerfile` pins. Where it is neither, these tests are skipped and say
 * so; a `PMTILES_BIN` that cannot be run is a mistake, and fails.
 */
const named = process.env['PMTILES_BIN'];
const tool = named ?? 'pmtiles';
const runs = spawnSync(tool, ['version'], { encoding: 'utf8' }).status === 0;
if (named !== undefined && !runs) {
  throw new Error(`PMTILES_BIN names "${named}", which cannot be run.`);
}

const fixturesDir = join(import.meta.dirname, '../../../../../../fixtures');
const archivePath = (fileName: string): string => join(fixturesDir, 'map-archives', fileName);

const [onlyCity] = (await readSeed(join(fixturesDir, 'small-fixed-city/seed'))).cities;
if (onlyCity === undefined) throw new Error('The seed holds no city.');
const town: City = onlyCity;

describe.skipIf(!runs)('with the pmtiles tool on this machine', async () => {
  const source = archivePath(TOWN_ARCHIVE.fileName);
  const otherSource = archivePath(SHALLOWER_TOWN_ARCHIVE.fileName);

  describeCityMapCutter({
    files: new InMemoryObjectStore(),
    tool,
    city: town,
    source: { path: source, bytes: await readFile(source) },
    otherSource: { path: otherSource, bytes: await readFile(otherSource) },
    missingSource: archivePath('no-such-archive.pmtiles'),
    publicLinksAreServed: false,
  });

  describe('a source that is an address, as a published build is', () => {
    // A stand-in for the server of the builds, on this machine: it answers
    // ranges of the fixture archive, and "not found" for any other day.
    let server: Server;
    let address: string;
    const asked: string[] = [];

    beforeAll(async () => {
      const build = await readFile(source);
      server = createServer((request, response) => {
        if (request.url !== '/builds/today.pmtiles') {
          response.writeHead(404).end('Not found');
          return;
        }
        const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '');
        if (range === null) {
          response.writeHead(200, { 'content-length': build.byteLength }).end(build);
          return;
        }
        asked.push(request.headers.range ?? '');
        const start = Number(range[1]);
        const end = Math.min(Number(range[2]), build.byteLength - 1);
        response
          .writeHead(206, {
            'content-range': `bytes ${start}-${end}/${build.byteLength}`,
            'content-length': end - start + 1,
          })
          .end(build.subarray(start, end + 1));
      });
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/builds`;
    });
    afterAll(async () => {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    });

    const area = mapAreaOf(town.boundary, town.graphMarginMeters);
    const cut = (from: string): Promise<Uint8Array> =>
      new PmtilesExtractor(cityMapSettings({ source: from, tool })).extract({ source: from, area });

    it('is cut by range requests, to the same bytes as the same build in a file', async () => {
      const fromAddress = await cut(`${address}/today.pmtiles`);

      expect(Buffer.from(fromAddress).equals(Buffer.from(await cut(source)))).toBe(true);
      // The tool asked for parts of the build and never for all of it.
      expect(asked.length).toBeGreaterThan(0);
    });

    it('is unavailable once the build is gone, and the error names Planetiler', async () => {
      const failure = await cut(`${address}/a-week-ago.pmtiles`).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(MapSourceUnavailableError);
      expect((failure as Error).message).toContain(`${address}/a-week-ago.pmtiles`);
      expect((failure as Error).message).toContain('Planetiler');
    });
  });

  describe('a source too large for one directory', () => {
    let directory: string;
    beforeAll(async () => {
      directory = await mkdtemp(join(tmpdir(), 'promenade-leafed-source-'));
    });
    afterAll(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it('is cut through its leaf directories, to the tiles of the area at every zoom', async () => {
      const area = mapAreaOf(town.boundary, town.graphMarginMeters);
      // Where the area lies on the square map of the world, as the tiles count it.
      const across = (longitude: number): number => (longitude + 180) / 360;
      const down = (latitude: number): number =>
        (1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2;

      // Nine tiles around the area at each zoom: the ones over it, and a ring that a cut drops.
      const tiles: ArchiveTile[] = [];
      let overTheArea = 0;
      for (let z = 4; z <= 12; z += 1) {
        const side = 2 ** z;
        const [west, east] = [
          Math.floor(across(area.west) * side),
          Math.floor(across(area.east) * side),
        ];
        const [north, south] = [
          Math.floor(down(area.north) * side),
          Math.floor(down(area.south) * side),
        ];
        overTheArea += (east - west + 1) * (south - north + 1);
        for (let x = west - 1; x <= east + 1; x += 1) {
          for (let y = north - 1; y <= south + 1; y += 1) {
            tiles.push({ z, x, y, content: new TextEncoder().encode(`tile ${z}/${x}/${y}`) });
          }
        }
      }
      const path = join(directory, 'leafed.pmtiles');
      const leafed = writeMapArchive({
        tiles,
        metadata: { name: 'a source with leaf directories' },
        bounds: {
          west: area.west - 1,
          south: area.south - 1,
          east: area.east + 1,
          north: area.north + 1,
        },
        entriesPerLeaf: 7,
      });
      await writeFile(path, leafed);
      expect(readMapArchiveHeader(leafed).leafDirectories.length).toBeGreaterThan(0);

      const cut = await new PmtilesExtractor(cityMapSettings({ source: path, tool })).extract({
        source: path,
        area,
      });

      const header = readMapArchiveHeader(cut);
      const entries = tileEntriesOf(cut, header);
      expect(header.addressedTiles).toBe(overTheArea);
      expect(entries.reduce((count, entry) => count + entry.runLength, 0)).toBe(overTheArea);
      expect(Math.max(...entries.map((entry) => zoomOfTileId(entry.tileId)))).toBe(12);
    });
  });
});
