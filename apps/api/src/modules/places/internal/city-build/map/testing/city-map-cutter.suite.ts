import { createHash } from 'node:crypto';

import type { City } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { ObjectStore } from '../../../../../../ports/object-store/index.ts';
import {
  MAP_ARCHIVE_MEDIA_TYPE,
  MapSourceLacksCityError,
  PmtilesCityMapCutter,
} from '../city-map-cutter.ts';
import {
  MAP_ARCHIVE_HEADER_BYTES,
  readMapArchiveHeader,
  readMapArchiveMetadata,
  sectionOf,
  unpackInternal,
  zoomOfTileId,
} from '../map-archive.ts';
import { mapAreaOf } from '../map-area.ts';
import { attributionOf } from '../map-attribution.ts';
import { MapSourceUnavailableError } from '../map-extractor.ts';
import { cityMapSettings } from '../map-settings.ts';
import { PmtilesExtractor } from '../pmtiles-extractor.ts';
import { readArchiveByRanges } from './map-archive-writer.ts';
import { readVectorTile } from './vector-tile.ts';

/** An archive a cut is made from: where the tool finds it, and its bytes for comparison. */
export interface SourceArchive {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface CityMapCutterSuite {
  /** The store the cuts are written to. */
  readonly files: ObjectStore;
  /** The `pmtiles` command: the real tool. */
  readonly tool: string;
  /** A city, and two archives that draw it differently: two sources of its map. */
  readonly city: City;
  readonly source: SourceArchive;
  readonly otherSource: SourceArchive;
  /** A path at which there is no archive. */
  readonly missingSource: string;
  /**
   * Whether the public links of the store lead somewhere: with a real store
   * the archive is also read over plain HTTP, as a map component reads it.
   */
  readonly publicLinksAreServed: boolean;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/**
 * What the cut of a city's map promises, with the real tool and whichever
 * store: `city-map-cutter.tool.test.ts` runs it against the store in memory,
 * and an integration test against the object storage of the compose
 * environment, where the public bucket is read over HTTP.
 */
export function describeCityMapCutter(suite: CityMapCutterSuite): void {
  const { files, city } = suite;
  const cutterOf = (source: string): PmtilesCityMapCutter => {
    const settings = cityMapSettings({ source, tool: suite.tool });
    return new PmtilesCityMapCutter(files, new PmtilesExtractor(settings), settings);
  };
  const area = mapAreaOf(city.boundary, city.graphMarginMeters);

  /** Bytes `start` up to, not including, `end` of a stored archive, through the port. */
  const rangeReader = (key: string, asked: [number, number][]) => {
    return async (start: number, end: number): Promise<Uint8Array> => {
      asked.push([start, end]);
      const part = await files.get({ bucket: 'public', key }, { start, end: end - 1 });
      if (part === null) throw new Error(`The store holds no ${key}.`);
      expect(part.range).toEqual({ start, end: end - 1 });
      return part.content;
    };
  };

  describe('the cut of a city’s map, with the pmtiles tool', () => {
    it('writes a .pmtiles file to the public bucket, named by the hash of its content', async () => {
      const map = await cutterOf(suite.source.path).cutMap(city);

      const stored = await files.get(map.archive);
      if (stored === null) throw new Error('The cut was not stored.');
      const hash = sha256(stored.content);

      expect(map.archive).toEqual({
        bucket: 'public',
        key: `city-versions/maps/${hash}.pmtiles`,
        sha256: hash,
        size: stored.content.byteLength,
        mediaType: MAP_ARCHIVE_MEDIA_TYPE,
      });
      expect(stored.mediaType).toBe(MAP_ARCHIVE_MEDIA_TYPE);
    });

    it('is readable by range requests: the head, the directories, then tile by tile', async () => {
      const map = await cutterOf(suite.source.path).cutMap(city);
      const asked: [number, number][] = [];
      const range = rangeReader(map.archive.key, asked);

      const { header, tiles } = await readArchiveByRanges(range);

      expect(asked[0]).toEqual([0, MAP_ARCHIVE_HEADER_BYTES]);
      expect(header.tileType).toBe('mvt');
      expect(tiles.reduce((count, entry) => count + entry.runLength, 0)).toBe(
        header.addressedTiles,
      );

      // Every tile of the deepest zoom, each by a request for its own bytes.
      const streets = new Set<string>();
      for (const entry of tiles) {
        if (zoomOfTileId(entry.tileId) !== header.maxZoom) continue;

        const tile = unpackInternal(
          await range(
            header.tileData.offset + entry.offset,
            header.tileData.offset + entry.offset + entry.length,
          ),
          header.tileCompression,
        );
        for (const layer of readVectorTile(tile)) {
          if (layer.name !== 'roads') continue;
          for (const feature of layer.features) {
            if (typeof feature.attributes['name'] === 'string') {
              streets.add(feature.attributes['name']);
            }
          }
        }
      }
      // The map behind the Routes of the city is not blank: its streets are on it, by name.
      expect(streets.size).toBeGreaterThan(0);
      // No request asked for the archive whole.
      expect(asked.every(([start, end]) => end - start < map.archive.size)).toBe(true);
    });

    it.runIf(suite.publicLinksAreServed)(
      'is read over plain HTTP from the public bucket, a range at a time and by anyone',
      async () => {
        const map = await cutterOf(suite.source.path).cutMap(city);
        const link = files.publicLink(map.archive.key);

        const head = await fetch(link, {
          headers: { range: `bytes=0-${MAP_ARCHIVE_HEADER_BYTES - 1}` },
        });
        expect(head.status).toBe(206);
        expect(head.headers.get('content-range')).toBe(
          `bytes 0-${MAP_ARCHIVE_HEADER_BYTES - 1}/${map.archive.size}`,
        );
        const header = readMapArchiveHeader(new Uint8Array(await head.arrayBuffer()));

        const { offset, length } = header.metadata;
        const metadata = await fetch(link, {
          headers: { range: `bytes=${offset}-${offset + length - 1}` },
        });
        expect(metadata.status).toBe(206);
        expect(
          attributionOf(
            readMapArchiveMetadata(header, new Uint8Array(await metadata.arrayBuffer())),
          ),
        ).toBe(map.attribution);
      },
    );

    it('holds the city and its margin, and leaves the rest of the source behind', async () => {
      const map = await cutterOf(suite.source.path).cutMap(city);
      const cut = readMapArchiveHeader(
        await rangeReader(map.archive.key, [])(0, MAP_ARCHIVE_HEADER_BYTES),
      );
      const source = readMapArchiveHeader(suite.source.bytes);

      expect(cut.bounds.west).toBeCloseTo(area.west, 6);
      expect(cut.bounds.south).toBeCloseTo(area.south, 6);
      expect(cut.bounds.east).toBeCloseTo(area.east, 6);
      expect(cut.bounds.north).toBeCloseTo(area.north, 6);
      expect(cut.maxZoom).toBe(source.maxZoom);
      expect(cut.addressedTiles).toBeGreaterThan(0);
      expect(cut.addressedTiles).toBeLessThan(source.addressedTiles);
      expect(map.archive.size).toBeLessThan(suite.source.bytes.byteLength);
    });

    it('credits the map as its source does', async () => {
      const map = await cutterOf(suite.source.path).cutMap(city);
      const source = readMapArchiveHeader(suite.source.bytes);

      expect(map.attribution).toBe(
        attributionOf(
          readMapArchiveMetadata(source, sectionOf(suite.source.bytes, source.metadata)),
        ),
      );
    });

    it('gives the same bytes, and so the same object, when the same city is cut again', async () => {
      const first = await cutterOf(suite.source.path).cutMap(city);
      const second = await cutterOf(suite.source.path).cutMap(city);

      expect(second).toEqual(first);
    });

    it('gives another archive when the configured source is another, and nothing else changed', async () => {
      const first = await cutterOf(suite.source.path).cutMap(city);
      const other = await cutterOf(suite.otherSource.path).cutMap(city);

      expect(other.archive.sha256).not.toBe(first.archive.sha256);
      expect(other.archive.key).not.toBe(first.archive.key);
      // Both are there: a version that names the first still finds it.
      expect(await files.head(first.archive)).not.toBeNull();
      expect(await files.head(other.archive)).not.toBeNull();

      const header = readMapArchiveHeader(
        await rangeReader(other.archive.key, [])(0, MAP_ARCHIVE_HEADER_BYTES),
      );
      expect(header.maxZoom).toBe(readMapArchiveHeader(suite.otherSource.bytes).maxZoom);
    });

    it('says the source is unavailable and names Planetiler when the archive is not there', async () => {
      const failure = await cutterOf(suite.missingSource)
        .cutMap(city)
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(MapSourceUnavailableError);
      expect((failure as Error).message).toContain(suite.missingSource);
      expect((failure as Error).message).toContain('Planetiler');
    });

    it('refuses to publish a blank map for a city the source does not draw', async () => {
      // The same city, three degrees to the east of everything the source draws.
      const elsewhere: City = {
        ...city,
        boundary: {
          type: 'MultiPolygon',
          coordinates: city.boundary.coordinates.map((polygon) =>
            polygon.map((ring) =>
              ring.map(([longitude, latitude]): [number, number] => [longitude + 3, latitude]),
            ),
          ),
        },
      };

      await expect(cutterOf(suite.source.path).cutMap(elsewhere)).rejects.toBeInstanceOf(
        MapSourceLacksCityError,
      );
    });
  });
}
