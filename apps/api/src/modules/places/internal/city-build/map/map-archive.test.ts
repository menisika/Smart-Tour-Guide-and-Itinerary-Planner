import { brotliCompressSync, gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import {
  MAP_ARCHIVE_HEADER_BYTES,
  MapArchiveError,
  readMapArchiveDirectory,
  readMapArchiveHeader,
  readMapArchiveMetadata,
  sectionOf,
  tileEntriesOf,
  unpackInternal,
  zoomOfTileId,
} from './map-archive.ts';
import {
  type ArchiveTile,
  readArchiveByRanges,
  storedGzip,
  tileIdOf,
  writeMapArchive,
} from './testing/map-archive-writer.ts';

const bounds = { west: -1.25, south: 0.5, east: 2.75, north: 3.125 };
const content = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Tiles down one corner of the world: one at each zoom asked for, and its neighbour. */
const tilesAt = (...zooms: number[]): ArchiveTile[] =>
  zooms.flatMap((z) => [
    { z, x: 0, y: 0, content: content(`tile ${z}/0/0`) },
    ...(z > 0 ? [{ z, x: 1, y: 0, content: content(`tile ${z}/1/0`) }] : []),
  ]);

const metadata = { name: 'a map', attribution: 'its makers', vector_layers: [] };

describe('the header of a map archive', () => {
  const archive = writeMapArchive({ tiles: tilesAt(0, 3, 9), metadata, bounds });

  it('says where each part lies, what the tiles are and what they cover', () => {
    const header = readMapArchiveHeader(archive);

    expect(header).toMatchObject({
      addressedTiles: 5,
      tileEntries: 5,
      tileContents: 5,
      clustered: true,
      internalCompression: 'gzip',
      tileCompression: 'gzip',
      tileType: 'mvt',
      minZoom: 0,
      maxZoom: 9,
      bounds,
    });
    // The parts follow one another to the end of the file, the header first.
    expect(header.rootDirectory.offset).toBe(MAP_ARCHIVE_HEADER_BYTES);
    expect(header.metadata.offset).toBe(header.rootDirectory.offset + header.rootDirectory.length);
    expect(header.tileData.offset + header.tileData.length).toBe(archive.byteLength);
  });

  it('is read from the first 127 bytes alone, wherever they lie in a buffer', () => {
    const padded = new Uint8Array(MAP_ARCHIVE_HEADER_BYTES + 40);
    padded.set(archive.subarray(0, MAP_ARCHIVE_HEADER_BYTES), 40);

    expect(readMapArchiveHeader(padded.subarray(40))).toEqual(readMapArchiveHeader(archive));
  });

  it.each([
    ['a file shorter than a header', archive.subarray(0, 126), /126 bytes long/],
    ['a file that is something else', content('x'.repeat(200)), /does not begin with "PMTiles"/],
    [
      'an archive of another version of the format',
      Uint8Array.from(archive, (byte, index) => (index === 7 ? 2 : byte)),
      /version 2 of the format/,
    ],
  ])('refuses %s', (_case, bytes, problem) => {
    expect(() => readMapArchiveHeader(bytes)).toThrow(MapArchiveError);
    expect(() => readMapArchiveHeader(bytes)).toThrow(problem);
  });
});

describe('the metadata of a map archive', () => {
  const archive = writeMapArchive({ tiles: tilesAt(0), metadata, bounds });
  const header = readMapArchiveHeader(archive);

  it('is the object its builder wrote', () => {
    expect(readMapArchiveMetadata(header, sectionOf(archive, header.metadata))).toEqual(metadata);
  });

  it('is read whichever packer packed it, and unpacked too', () => {
    const json = content(JSON.stringify(metadata));

    expect(readMapArchiveMetadata(header, gzipSync(json))).toEqual(metadata);
    expect(readMapArchiveMetadata({ ...header, internalCompression: 'none' }, json)).toEqual(
      metadata,
    );
  });

  it('is nothing when the archive has none', () => {
    expect(readMapArchiveMetadata(header, new Uint8Array())).toEqual({});
  });

  it.each([
    ['is not gzip where the header says gzip', content('{"name":"a map"}'), /should be gzip/],
    ['is not JSON', storedGzip(content('{"name":')), /not JSON/],
    ['is not text', storedGzip(Uint8Array.from([0xff, 0xfe, 0xfd])), /not JSON/],
    ['is a list and not an object', storedGzip(content('[1, 2]')), /not a JSON object/],
    ['is nothing but null', storedGzip(content('null')), /not a JSON object/],
  ])('is refused when it %s', (_case, packed, problem) => {
    expect(() => readMapArchiveMetadata(header, packed)).toThrow(MapArchiveError);
    expect(() => readMapArchiveMetadata(header, packed)).toThrow(problem);
  });

  it('is refused when it is packed in a way this build does not unpack', () => {
    const packed = brotliCompressSync(content(JSON.stringify(metadata)));

    expect(() => unpackInternal(packed, 'brotli')).toThrow(/packed as "brotli"/);
    expect(() =>
      readMapArchiveMetadata({ ...header, internalCompression: 'brotli' }, packed),
    ).toThrow(MapArchiveError);
  });

  it('is not looked for beyond the end of the file', () => {
    expect(() => sectionOf(archive, { offset: archive.byteLength - 2, length: 3 })).toThrow(
      MapArchiveError,
    );
  });
});

describe('the directories of a map archive', () => {
  const tiles = tilesAt(0, 1, 4, 11, 15);

  it('name every tile once, in the order of the format, with where its bytes lie', () => {
    const archive = writeMapArchive({ tiles, metadata, bounds });
    const header = readMapArchiveHeader(archive);
    const entries = tileEntriesOf(archive, header);

    expect(entries.map((entry) => entry.tileId)).toEqual(
      tiles.map((tile) => tileIdOf(tile.z, tile.x, tile.y)).sort((a, b) => a - b),
    );
    expect(entries.every((entry) => entry.runLength === 1)).toBe(true);
    // One tile after another, with nothing between and nothing after.
    let at = 0;
    for (const entry of entries) {
      expect(entry.offset).toBe(at);
      at += entry.length;
    }
    expect(at).toBe(header.tileData.length);
  });

  it('are followed into the leaf directories of an archive too large for one', async () => {
    const flat = writeMapArchive({ tiles, metadata, bounds });
    const leafed = writeMapArchive({ tiles, metadata, bounds, entriesPerLeaf: 2 });
    const header = readMapArchiveHeader(leafed);

    const root = readMapArchiveDirectory(
      unpackInternal(sectionOf(leafed, header.rootDirectory), header.internalCompression),
    );
    expect(root).toHaveLength(Math.ceil(tiles.length / 2));
    expect(root.every((entry) => entry.runLength === 0)).toBe(true);
    expect(header.leafDirectories.length).toBeGreaterThan(0);

    expect(tileEntriesOf(leafed, header)).toEqual(tileEntriesOf(flat, readMapArchiveHeader(flat)));
    // And the same by ranges, as a map component reads them.
    const byRanges = await readArchiveByRanges((start, end) =>
      Promise.resolve(leafed.subarray(start, end)),
    );
    expect(byRanges.tiles).toEqual(tileEntriesOf(leafed, header));
  });

  it('give each tile the bytes that were written for it', () => {
    const archive = writeMapArchive({ tiles, metadata, bounds });
    const header = readMapArchiveHeader(archive);

    const read = tileEntriesOf(archive, header).map((entry) =>
      new TextDecoder().decode(
        unpackInternal(
          sectionOf(archive, {
            offset: header.tileData.offset + entry.offset,
            length: entry.length,
          }),
          header.tileCompression,
        ),
      ),
    );

    expect(read.sort()).toEqual(tiles.map((tile) => `tile ${tile.z}/${tile.x}/${tile.y}`).sort());
  });

  it('are refused when one ends in the middle of a number', () => {
    expect(() => readMapArchiveDirectory(Uint8Array.from([2, 5, 0x80]))).toThrow(MapArchiveError);
  });

  it('read a tile that follows no other from the offset written for it', () => {
    // Two entries: tiles 3 and 7, lengths 10 and 20, the second not right after the first.
    const entries = readMapArchiveDirectory(Uint8Array.from([2, 3, 4, 1, 1, 10, 20, 1, 51]));

    expect(entries).toEqual([
      { tileId: 3, runLength: 1, offset: 0, length: 10 },
      { tileId: 7, runLength: 1, offset: 50, length: 20 },
    ]);
  });
});

describe('the number of a tile', () => {
  // The values the specification of the format gives, and the official reader computes.
  it.each([
    [0, 0, 0, 0],
    [1, 0, 0, 1],
    [1, 0, 1, 2],
    [1, 1, 1, 3],
    [1, 1, 0, 4],
    [2, 0, 0, 5],
    [12, 3423, 1763, 19_078_479],
    [15, 16_566, 16_292, 1_252_685_945],
    [20, 524_287, 3, 458_129_844_911],
    [26, 67_108_863, 67_108_863, 4_503_599_627_370_495],
  ])('of %d/%d/%d is %d, and says its zoom', (z, x, y, tileId) => {
    expect(tileIdOf(z, x, y)).toBe(tileId);
    expect(zoomOfTileId(tileId)).toBe(z);
  });

  it.each([
    [0, 1, 0],
    [3, 8, 0],
    [3, 0, -1],
    [27, 0, 0],
  ])('is not given to %d/%d/%d, which is no tile', (z, x, y) => {
    expect(() => tileIdOf(z, x, y)).toThrow(RangeError);
  });
});

describe('a gzip that holds bytes as they are', () => {
  it.each([0, 1, 65_535, 65_536, 200_000])('is opened by any reader, at %d bytes', (length) => {
    const bytes = Uint8Array.from({ length }, (_, index) => (index * 31) % 251);

    expect(Buffer.from(unpackInternal(storedGzip(bytes), 'gzip')).equals(Buffer.from(bytes))).toBe(
      true,
    );
  });

  it('is the same bytes whenever it is made', () => {
    expect(storedGzip(content('the same'))).toEqual(storedGzip(content('the same')));
  });
});
