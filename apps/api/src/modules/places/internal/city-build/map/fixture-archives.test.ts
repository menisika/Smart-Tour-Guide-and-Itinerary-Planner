import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import type { City } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { StreetExtractFile } from '../graph/street-extract-file.ts';
import { readSeed } from '../../seed/seed-files.ts';
import {
  readMapArchiveHeader,
  readMapArchiveMetadata,
  sectionOf,
  zoomOfTileId,
} from './map-archive.ts';
import { mapAreaOf } from './map-area.ts';
import { drawMapArchive } from './testing/drawn-map.ts';
import { FIXTURE_ARCHIVES, type FixtureArchive } from './testing/fixture-archives.ts';
import { rangesOf, readArchiveByRanges } from './testing/map-archive-writer.ts';
import { readVectorTile } from './testing/vector-tile.ts';

/**
 * The fixture archives of `apps/api/fixtures/map-archives` are what the
 * streets of the fixed town give: each is drawn again here and compared byte
 * for byte, so the map behind the town's Routes cannot drift from the streets
 * its graph is built from.
 *
 * After a change of the streets, or of how an archive is drawn, write them
 * again and commit them:
 *
 *     UPDATE_MAP_ARCHIVES=1 pnpm vitest run --project api fixture-archives
 */
const fixturesDir = join(import.meta.dirname, '../../../../../../fixtures');
const townDir = join(fixturesDir, 'small-fixed-city');
const archivesDir = join(fixturesDir, 'map-archives');

const update = process.env['UPDATE_MAP_ARCHIVES'] === '1';

const streets = await new StreetExtractFile(join(townDir, 'streets/streets.osm.json')).streetsOf();
const [onlyCity] = (await readSeed(join(townDir, 'seed'))).cities;
if (onlyCity === undefined) throw new Error('The seed holds no city.');
const town: City = onlyCity;

const drawn = (archive: FixtureArchive): Uint8Array =>
  drawMapArchive({ ...archive.drawing, streets });

describe.each(FIXTURE_ARCHIVES)('the fixture archive $fileName', (archive) => {
  const path = join(archivesDir, archive.fileName);

  it('is what the streets of the fixed town give, byte for byte', async () => {
    const bytes = drawn(archive);
    if (update) await writeFile(path, bytes);

    expect(Buffer.from(bytes).equals(await readFile(path))).toBe(true);
  });

  it('is drawn the same twice', () => {
    expect(Buffer.from(drawn(archive)).equals(Buffer.from(drawn(archive)))).toBe(true);
  });

  it('is an archive of vector tiles shaped like a published build', async () => {
    const bytes = await readFile(path);
    const header = readMapArchiveHeader(bytes);

    expect(header).toMatchObject({
      tileType: 'mvt',
      clustered: true,
      // The tool writes the directories of a cut in gzip whatever the source says.
      internalCompression: 'gzip',
      tileCompression: 'gzip',
      minZoom: 0,
      maxZoom: archive.drawing.maxZoom,
    });
    expect(readMapArchiveMetadata(header, sectionOf(bytes, header.metadata))).toMatchObject({
      name: archive.drawing.name,
      attribution: archive.drawing.attribution,
      vector_layers: [{ id: 'earth' }, { id: 'roads' }],
    });
  });

  it('covers the town with its margin, and countryside beyond it', async () => {
    const { bounds } = readMapArchiveHeader(await readFile(path));
    const area = mapAreaOf(town.boundary, town.graphMarginMeters);

    expect(bounds.west).toBeLessThan(area.west);
    expect(bounds.south).toBeLessThan(area.south);
    expect(bounds.east).toBeGreaterThan(area.east);
    expect(bounds.north).toBeGreaterThan(area.north);
  });

  it('shows every street of the extract at its deepest zoom, by the name the extract gives it', async () => {
    const bytes = await readFile(path);
    const { header, tiles } = await readArchiveByRanges(rangesOf(bytes));

    const kinds = new Set<string>();
    const names = new Set<string>();
    const ways = new Set<number>();
    for (const entry of tiles) {
      if (zoomOfTileId(entry.tileId) !== header.maxZoom) continue;

      const tile = gunzipSync(
        sectionOf(bytes, {
          offset: header.tileData.offset + entry.offset,
          length: entry.length,
        }),
      );
      for (const layer of readVectorTile(tile)) {
        if (layer.name !== 'roads') continue;
        for (const feature of layer.features) {
          expect(feature.geometry).toBe('line');
          if (feature.id !== undefined) ways.add(feature.id);
          kinds.add(String(feature.attributes['kind']));
          if (typeof feature.attributes['name'] === 'string') names.add(feature.attributes['name']);
        }
      }
    }

    const streetsDrawn = streets.ways.filter((way) => way.tags['highway'] !== undefined);
    expect([...ways].sort((a, b) => a - b)).toEqual(
      streetsDrawn.map((way) => way.id).sort((a, b) => a - b),
    );
    expect([...names].sort()).toEqual(
      [...new Set(streetsDrawn.flatMap((way) => way.tags['name'] ?? []))].sort(),
    );
    // What the map style of the design tells apart: a wide road, a street, a lane, a path.
    expect([...kinds].sort()).toEqual(['highway', 'major_road', 'minor_road', 'path']);
  });
});

describe('the fixture archives together', () => {
  it('are different sources of the same map', async () => {
    const all = await Promise.all(
      FIXTURE_ARCHIVES.map((archive) => readFile(join(archivesDir, archive.fileName))),
    );

    expect(all.length).toBeGreaterThan(1);
    expect(new Set(all.map((bytes) => bytes.toString('base64'))).size).toBe(all.length);
  });
});
