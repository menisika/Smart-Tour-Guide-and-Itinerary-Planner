/**
 * Writes a map archive — a PMTiles file, version 3 — and reads one by ranges
 * of its bytes, for the tests of the map and for drawing the fixture
 * archives. The build itself never writes one: it cuts with the `pmtiles`
 * tool.
 *
 * What is written here is the plainest archive that is still shaped like a
 * published build: one root directory, every tile stored once, and the
 * directory, the metadata and each tile in gzip — the tool writes the
 * directories of a cut in gzip whatever its source says, so a source that
 * says otherwise gives a cut that contradicts itself. The gzip here holds the
 * bytes as they are, packed by no packer: a packer's output differs between
 * systems and versions, and an archive drawn from the same streets must be
 * the same bytes everywhere.
 */
import { crc32 } from 'node:zlib';

import {
  MAP_ARCHIVE_HEADER_BYTES,
  type MapArchiveDirectoryEntry,
  type MapArchiveHeader,
  readMapArchiveDirectory,
  readMapArchiveHeader,
  sectionOf,
  unpackInternal,
} from '../map-archive.ts';
import type { MapArea } from '../map-area.ts';

export interface ArchiveTile {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly content: Uint8Array;
}

export interface ArchiveToWrite {
  /** In any order; a tile is there once. */
  readonly tiles: readonly ArchiveTile[];
  /** Written as JSON, in the order of its keys. */
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly bounds: MapArea;
  /**
   * The deepest zoom the header states, when it states more than the tiles
   * show — a cut keeps the depth of its source whatever it holds.
   */
  readonly maxZoom?: number;
  /**
   * Write leaf directories of this many entries each, as an archive of a
   * whole city has; left out, the root directory names every tile itself.
   */
  readonly entriesPerLeaf?: number;
}

/** The header and the root directory together must fit here, so that one request reads both. */
const FIRST_REQUEST_BYTES = 16_384;

/**
 * The number of a tile in the order of the format: all tiles of a zoom after
 * all tiles of the zooms above it, and within a zoom along the Hilbert curve.
 * Whole numbers in doubles throughout; exact up to zoom 26.
 */
export function tileIdOf(z: number, x: number, y: number): number {
  const side = 2 ** z;
  if (!Number.isInteger(z) || z < 0 || z > 26 || x < 0 || y < 0 || x >= side || y >= side) {
    throw new RangeError(`There is no tile ${z}/${x}/${y}.`);
  }

  let tilesAbove = 0;
  for (let zoom = 0; zoom < z; zoom += 1) tilesAbove += 4 ** zoom;

  let along = 0;
  let tx = x;
  let ty = y;
  for (let s = side / 2; s >= 1; s /= 2) {
    const rx = Math.floor(tx / s) % 2;
    const ry = Math.floor(ty / s) % 2;
    along += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        tx = s - 1 - (tx % s);
        ty = s - 1 - (ty % s);
      } else {
        tx %= s;
        ty %= s;
      }
      [tx, ty] = [ty, tx];
    } else {
      tx %= s;
      ty %= s;
    }
  }
  return tilesAbove + along;
}

function varint(value: number, into: number[]): void {
  let rest = value;
  while (rest >= 0x80) {
    into.push((rest % 0x80) + 0x80);
    rest = Math.floor(rest / 0x80);
  }
  into.push(rest);
}

function directoryBytes(entries: readonly MapArchiveDirectoryEntry[]): Uint8Array {
  const bytes: number[] = [];
  varint(entries.length, bytes);

  let previousId = 0;
  for (const entry of entries) {
    varint(entry.tileId - previousId, bytes);
    previousId = entry.tileId;
  }
  for (const entry of entries) varint(entry.runLength, bytes);
  for (const entry of entries) varint(entry.length, bytes);
  entries.forEach((entry, index) => {
    const previous = index === 0 ? undefined : entries[index - 1];
    // Zero says "right after the one before"; any other offset is written plus one.
    const follows = previous !== undefined && entry.offset === previous.offset + previous.length;
    varint(follows ? 0 : entry.offset + 1, bytes);
  });

  return Uint8Array.from(bytes);
}

/** The most bytes one stored block of deflate holds. */
const STORED_BLOCK_BYTES = 0xffff;

/**
 * The bytes in a gzip that holds them as they are: stored blocks, no time, no
 * name, no system. Any gzip reader opens it, and it is the same on every
 * machine.
 */
export function storedGzip(content: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(content.byteLength / STORED_BLOCK_BYTES));
  const file = new Uint8Array(10 + blocks * 5 + content.byteLength + 8);
  const view = new DataView(file.buffer);

  // Magic, "deflate", no flags, no time, no hints, system unknown.
  file.set([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff], 0);
  let at = 10;
  for (let block = 0; block < blocks; block += 1) {
    const chunk = content.subarray(block * STORED_BLOCK_BYTES, (block + 1) * STORED_BLOCK_BYTES);
    file[at] = block === blocks - 1 ? 1 : 0; // the last block says so
    view.setUint16(at + 1, chunk.byteLength, true);
    view.setUint16(at + 3, 0xffff - chunk.byteLength, true);
    file.set(chunk, at + 5);
    at += 5 + chunk.byteLength;
  }
  view.setUint32(at, crc32(content), true);
  view.setUint32(at + 4, content.byteLength % 2 ** 32, true);
  return file;
}

const DEGREES_E7 = 10_000_000;
const GZIP = 2;
const VECTOR_TILES = 1;

export function writeMapArchive(archive: ArchiveToWrite): Uint8Array {
  const tiles = archive.tiles
    .map((tile) => ({
      ...tile,
      content: storedGzip(tile.content),
      tileId: tileIdOf(tile.z, tile.x, tile.y),
    }))
    .sort((a, b) => a.tileId - b.tileId);
  tiles.forEach((tile, index) => {
    if (index > 0 && tiles[index - 1]?.tileId === tile.tileId) {
      throw new RangeError(`The tile ${tile.z}/${tile.x}/${tile.y} is there twice.`);
    }
  });

  let tileDataLength = 0;
  const entries: MapArchiveDirectoryEntry[] = tiles.map((tile) => {
    const entry = {
      tileId: tile.tileId,
      runLength: 1,
      offset: tileDataLength,
      length: tile.content.byteLength,
    };
    tileDataLength += tile.content.byteLength;
    return entry;
  });

  // With leaves, the root names each leaf by its first tile and where it lies among the leaves.
  const leaves: Uint8Array[] = [];
  let rootEntries = entries;
  if (archive.entriesPerLeaf !== undefined) {
    rootEntries = [];
    let leavesLength = 0;
    for (let first = 0; first < entries.length; first += archive.entriesPerLeaf) {
      const inLeaf = entries.slice(first, first + archive.entriesPerLeaf);
      const leaf = storedGzip(directoryBytes(inLeaf));
      rootEntries.push({
        tileId: inLeaf[0]?.tileId ?? 0,
        runLength: 0,
        offset: leavesLength,
        length: leaf.byteLength,
      });
      leaves.push(leaf);
      leavesLength += leaf.byteLength;
    }
  }

  const root = storedGzip(directoryBytes(rootEntries));
  if (MAP_ARCHIVE_HEADER_BYTES + root.byteLength > FIRST_REQUEST_BYTES) {
    throw new RangeError(
      `The root directory of ${rootEntries.length} entries does not fit the head of an archive: write leaf directories.`,
    );
  }
  const metadata = storedGzip(new TextEncoder().encode(JSON.stringify(archive.metadata)));
  const leavesLength = leaves.reduce((sum, leaf) => sum + leaf.byteLength, 0);

  const rootOffset = MAP_ARCHIVE_HEADER_BYTES;
  const metadataOffset = rootOffset + root.byteLength;
  const leavesOffset = metadataOffset + metadata.byteLength;
  const tileDataOffset = leavesOffset + leavesLength;

  const file = new Uint8Array(tileDataOffset + tileDataLength);
  const view = new DataView(file.buffer);
  const whole = (at: number, value: number): void => {
    view.setBigUint64(at, BigInt(value), true);
  };
  const degrees = (at: number, value: number): void => {
    view.setInt32(at, Math.round(value * DEGREES_E7), true);
  };

  file.set(new TextEncoder().encode('PMTiles'), 0);
  file[7] = 3;
  whole(8, rootOffset);
  whole(16, root.byteLength);
  whole(24, metadataOffset);
  whole(32, metadata.byteLength);
  whole(40, leavesOffset);
  whole(48, leavesLength);
  whole(56, tileDataOffset);
  whole(64, tileDataLength);
  whole(72, tiles.length); // addressed tiles
  whole(80, tiles.length); // tile entries
  whole(88, tiles.length); // tile contents
  file[96] = 1; // clustered: the tiles lie in the order of their identifiers
  file[97] = GZIP;
  file[98] = GZIP;
  file[99] = VECTOR_TILES;
  file[100] = Math.min(...tiles.map((tile) => tile.z), 0xff);
  file[101] = archive.maxZoom ?? Math.max(...tiles.map((tile) => tile.z), 0);
  degrees(102, archive.bounds.west);
  degrees(106, archive.bounds.south);
  degrees(110, archive.bounds.east);
  degrees(114, archive.bounds.north);
  file[118] = file[101]; // the zoom a viewer opens at
  degrees(119, (archive.bounds.west + archive.bounds.east) / 2);
  degrees(123, (archive.bounds.south + archive.bounds.north) / 2);

  file.set(root, rootOffset);
  file.set(metadata, metadataOffset);
  let leafAt = leavesOffset;
  for (const leaf of leaves) {
    file.set(leaf, leafAt);
    leafAt += leaf.byteLength;
  }
  let at = tileDataOffset;
  for (const tile of tiles) {
    file.set(tile.content, at);
    at += tile.content.byteLength;
  }
  return file;
}

// ── Reading an archive by ranges ────────────────────────────────────────────

/**
 * Reads an archive as a map component does, by ranges of its bytes: the head
 * first, then each directory it names, and nothing that was not asked for.
 * Gives the header and the entries that name tiles, in the order of their
 * identifiers; `range` answers bytes `start` up to, not including, `end`.
 */
export async function readArchiveByRanges(
  range: (start: number, end: number) => Promise<Uint8Array>,
): Promise<{
  readonly header: MapArchiveHeader;
  readonly tiles: readonly MapArchiveDirectoryEntry[];
}> {
  const header = readMapArchiveHeader(await range(0, MAP_ARCHIVE_HEADER_BYTES));

  const directory = async (offset: number, length: number): Promise<MapArchiveDirectoryEntry[]> =>
    readMapArchiveDirectory(
      unpackInternal(await range(offset, offset + length), header.internalCompression),
    );

  const tiles: MapArchiveDirectoryEntry[] = [];
  const root = await directory(header.rootDirectory.offset, header.rootDirectory.length);
  for (const entry of root) {
    if (entry.runLength > 0) {
      tiles.push(entry);
    } else {
      tiles.push(...(await directory(header.leafDirectories.offset + entry.offset, entry.length)));
    }
  }
  return { header, tiles };
}

/** The reader of ranges of an archive that is in memory whole. */
export const rangesOf =
  (archive: Uint8Array) =>
  (start: number, end: number): Promise<Uint8Array> =>
    Promise.resolve(sectionOf(archive, { offset: start, length: end - start }));
