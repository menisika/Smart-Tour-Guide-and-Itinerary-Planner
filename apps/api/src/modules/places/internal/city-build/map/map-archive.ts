/**
 * What the build reads of a map archive — a PMTiles file, version 3
 * (ADR-0008, point 1): its header, and the metadata its builder wrote into
 * it. The tiles themselves are never opened here: cutting them is the work of
 * the `pmtiles` tool, and drawing them the work of the map component.
 *
 * The header is the first 127 bytes of the file, which is what makes an
 * archive readable by range requests: a reader asks for the head, learns from
 * it where the directory of tiles lies, and asks for each tile by its bytes.
 */
import { gunzipSync } from 'node:zlib';

import type { MapArea } from './map-area.ts';

export const MAP_ARCHIVE_HEADER_BYTES = 127;

/** The file is not a map archive this build can read. */
export class MapArchiveError extends Error {
  constructor(problem: string) {
    super(`Not a readable map archive: ${problem}.`);
    this.name = 'MapArchiveError';
  }
}

/** How a part of an archive is packed. */
export type MapArchiveCompression = 'unknown' | 'none' | 'gzip' | 'brotli' | 'zstd';
const COMPRESSIONS: readonly MapArchiveCompression[] = [
  'unknown',
  'none',
  'gzip',
  'brotli',
  'zstd',
];

/** What a tile holds. A base map is `mvt`: vector tiles. */
export type MapTileType = 'unknown' | 'mvt' | 'png' | 'jpeg' | 'webp' | 'avif';
const TILE_TYPES: readonly MapTileType[] = ['unknown', 'mvt', 'png', 'jpeg', 'webp', 'avif'];

/** A run of bytes of the file. */
export interface MapArchiveSection {
  readonly offset: number;
  readonly length: number;
}

export interface MapArchiveHeader {
  readonly rootDirectory: MapArchiveSection;
  readonly metadata: MapArchiveSection;
  readonly leafDirectories: MapArchiveSection;
  readonly tileData: MapArchiveSection;
  /** How many tiles the archive answers for; zero is an archive of nothing. */
  readonly addressedTiles: number;
  readonly tileEntries: number;
  readonly tileContents: number;
  /** Whether the tiles lie in the order of their identifiers, which a cut by ranges needs. */
  readonly clustered: boolean;
  /** How the directories and the metadata are packed. */
  readonly internalCompression: MapArchiveCompression;
  readonly tileCompression: MapArchiveCompression;
  readonly tileType: MapTileType;
  readonly minZoom: number;
  readonly maxZoom: number;
  readonly bounds: MapArea;
}

const MAGIC = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73]; // "PMTiles"
const SPEC_VERSION = 3;
const DEGREES_E7 = 10_000_000;

/**
 * Reads the header from the head of an archive: the first
 * {@link MAP_ARCHIVE_HEADER_BYTES} bytes are enough, and more do no harm.
 */
export function readMapArchiveHeader(head: Uint8Array): MapArchiveHeader {
  if (head.byteLength < MAP_ARCHIVE_HEADER_BYTES) {
    throw new MapArchiveError(
      `it is ${head.byteLength} bytes long, shorter than a header of ${MAP_ARCHIVE_HEADER_BYTES}`,
    );
  }
  if (MAGIC.some((byte, index) => head[index] !== byte)) {
    throw new MapArchiveError('it does not begin with "PMTiles"');
  }
  if (head[7] !== SPEC_VERSION) {
    throw new MapArchiveError(
      `it is version ${head[7] ?? '?'} of the format, and version ${SPEC_VERSION} is read`,
    );
  }

  const view = new DataView(head.buffer, head.byteOffset, MAP_ARCHIVE_HEADER_BYTES);
  const whole = (at: number): number => {
    const value = view.getBigUint64(at, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new MapArchiveError(`the number at byte ${at} of the header is beyond any file`);
    }
    return Number(value);
  };
  const section = (at: number): MapArchiveSection => ({
    offset: whole(at),
    length: whole(at + 8),
  });
  const degrees = (at: number): number => view.getInt32(at, true) / DEGREES_E7;

  return {
    rootDirectory: section(8),
    metadata: section(24),
    leafDirectories: section(40),
    tileData: section(56),
    addressedTiles: whole(72),
    tileEntries: whole(80),
    tileContents: whole(88),
    clustered: view.getUint8(96) === 1,
    internalCompression: COMPRESSIONS[view.getUint8(97)] ?? 'unknown',
    tileCompression: COMPRESSIONS[view.getUint8(98)] ?? 'unknown',
    tileType: TILE_TYPES[view.getUint8(99)] ?? 'unknown',
    minZoom: view.getUint8(100),
    maxZoom: view.getUint8(101),
    bounds: { west: degrees(102), south: degrees(106), east: degrees(110), north: degrees(114) },
  };
}

/** The bytes of a section, out of the whole archive. */
export function sectionOf(archive: Uint8Array, section: MapArchiveSection): Uint8Array {
  if (section.offset + section.length > archive.byteLength) {
    throw new MapArchiveError(
      `bytes ${section.offset} to ${section.offset + section.length} are named by its header, and it ends at ${archive.byteLength}`,
    );
  }
  return archive.subarray(section.offset, section.offset + section.length);
}

/** Unpacks a directory or the metadata as the header says they are packed. */
export function unpackInternal(packed: Uint8Array, compression: MapArchiveCompression): Uint8Array {
  if (compression === 'none') return packed;
  if (compression === 'gzip') {
    try {
      return gunzipSync(packed);
    } catch (error) {
      throw new MapArchiveError(
        `a part that should be gzip is not — ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  throw new MapArchiveError(
    `its directories are packed as "${compression}", and only gzip and unpacked ones are read`,
  );
}

/**
 * The metadata of an archive: the JSON object its builder wrote — the name of
 * the tileset, its layers, who the data is by. An archive may have none.
 *
 * @param packed the bytes of the header's `metadata` section
 */
export function readMapArchiveMetadata(
  header: MapArchiveHeader,
  packed: Uint8Array,
): Readonly<Record<string, unknown>> {
  if (packed.byteLength === 0) return {};

  let metadata: unknown;
  try {
    metadata = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        unpackInternal(packed, header.internalCompression),
      ),
    );
  } catch (error) {
    if (error instanceof MapArchiveError) throw error;
    throw new MapArchiveError(
      `its metadata is not JSON — ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new MapArchiveError('its metadata is not a JSON object');
  }
  return metadata as Readonly<Record<string, unknown>>;
}

// ── The directories ─────────────────────────────────────────────────────────

/** An entry of a directory: which tiles, and where their bytes lie. */
export interface MapArchiveDirectoryEntry {
  /**
   * The number of the first tile: all tiles of a zoom come after all tiles of
   * the zooms above it, and within a zoom they follow the Hilbert curve.
   */
  readonly tileId: number;
  /**
   * How many tiles in a row share the bytes. Zero marks an entry of the root
   * directory that names a leaf directory instead of a tile.
   */
  readonly runLength: number;
  /** From the start of the tile data — or, of a leaf, of the leaf directories. */
  readonly offset: number;
  readonly length: number;
}

/** The entries of a directory, from its unpacked bytes. */
export function readMapArchiveDirectory(bytes: Uint8Array): MapArchiveDirectoryEntry[] {
  let at = 0;
  const next = (): number => {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = bytes[at];
      if (byte === undefined)
        throw new MapArchiveError('a directory ends in the middle of a number');
      at += 1;
      value += (byte % 0x80) * scale;
      if (byte < 0x80) return value;
      scale *= 0x80;
    }
  };

  const count = next();
  const tileIds: number[] = [];
  let previousId = 0;
  for (let i = 0; i < count; i += 1) {
    previousId += next();
    tileIds.push(previousId);
  }
  const runLengths = tileIds.map(() => next());
  const lengths = tileIds.map(() => next());

  const entries: MapArchiveDirectoryEntry[] = [];
  tileIds.forEach((tileId, index) => {
    const written = next();
    const previous = entries[index - 1];
    // Zero says "right after the one before"; any other offset is written plus one.
    const offset =
      written === 0 && previous !== undefined ? previous.offset + previous.length : written - 1;
    entries.push({
      tileId,
      runLength: runLengths[index] ?? 0,
      offset,
      length: lengths[index] ?? 0,
    });
  });
  return entries;
}

/** The entries that name tiles, of every directory of an archive that is in memory whole. */
export function tileEntriesOf(
  archive: Uint8Array,
  header: MapArchiveHeader,
): MapArchiveDirectoryEntry[] {
  const directory = (section: MapArchiveSection): MapArchiveDirectoryEntry[] =>
    readMapArchiveDirectory(
      unpackInternal(sectionOf(archive, section), header.internalCompression),
    );

  return directory(header.rootDirectory).flatMap((entry) =>
    entry.runLength > 0
      ? [entry]
      : directory({ offset: header.leafDirectories.offset + entry.offset, length: entry.length }),
  );
}

/** The zoom of a tile, from its number. */
export function zoomOfTileId(tileId: number): number {
  let zoom = 0;
  let tilesAbove = 0;
  for (;;) {
    tilesAbove += 4 ** zoom;
    if (tileId < tilesAbove) return zoom;
    zoom += 1;
  }
}
