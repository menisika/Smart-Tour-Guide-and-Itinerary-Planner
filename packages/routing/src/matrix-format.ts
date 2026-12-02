/**
 * The `PMX` file of a sparse matrix between Places, version 1 — the one reader
 * and the one writer of it. The layout is fixed in `docs/development.md`, "The
 * base of Places and walking times".
 *
 *   header           uint32[8]               "PMX1", version, Travel Mode, Place count, pair count,
 *                                            the walking cut-off in seconds, 0, 0
 *   placeNode        uint32[placeCount]
 *   firstPair        uint32[placeCount + 1]
 *   to               uint32[pairCount]
 *   seconds          uint16[pairCount]
 *   secondsNoStairs  uint16[pairCount]       0xFFFF: none within the cut-off
 *
 * Little-endian; every section starts at a multiple of four bytes; the file
 * ends with its last time.
 */
import type { TravelMode } from '@promenade/contracts';

import { aligned, FileWriter, HEADER_BYTES, openFile, refuse, travelModeCode } from './binary.ts';
import { matrixFault, type SparseMatrix } from './sparse-matrix.ts';

const FORMAT = { name: 'PMX', magic: 0x31584d50, version: 1 } as const;

function secondsOffset(placeCount: number, pairCount: number): number {
  return HEADER_BYTES + 4 * placeCount + 4 * (placeCount + 1) + 4 * pairCount;
}

function secondsNoStairsOffset(placeCount: number, pairCount: number): number {
  return aligned(secondsOffset(placeCount, pairCount) + 2 * pairCount);
}

function byteLength(placeCount: number, pairCount: number): number {
  return secondsNoStairsOffset(placeCount, pairCount) + 2 * pairCount;
}

/** The bytes of the matrix's file. The same matrix gives the same bytes. */
export function writeMatrix(matrix: SparseMatrix): Uint8Array {
  const { placeCount, pairCount } = matrix;
  const file = new FileWriter(byteLength(placeCount, pairCount));

  file.uint32s([
    FORMAT.magic,
    FORMAT.version,
    travelModeCode(matrix.travelMode),
    placeCount,
    pairCount,
    matrix.cutOffSeconds,
    0,
    0,
  ]);
  file.uint32s(matrix.placeNode);
  file.uint32s(matrix.firstPair);
  file.uint32s(matrix.to);
  file.uint16s(matrix.seconds);
  file.uint16s(matrix.secondsNoStairs);

  return file.bytes;
}

/**
 * Reads the matrix of one Travel Mode from the bytes of its file.
 *
 * Refuses, with a {@link RoutingFormatError}, a file whose magic number,
 * version or lengths do not fit, a file of another Travel Mode, and a file
 * whose pairs the layout forbids. Where the engine allows it the matrix keeps
 * reading the given bytes instead of copying them: they must not be changed
 * afterwards.
 */
export function readMatrix(bytes: Uint8Array, travelMode: TravelMode): SparseMatrix {
  const file = openFile(bytes, FORMAT, travelMode);
  const placeCount = file.uint32(12);
  const pairCount = file.uint32(16);
  const cutOffSeconds = file.uint32(20);

  const expected = byteLength(placeCount, pairCount);
  if (file.byteLength !== expected) {
    refuse(
      'wrong-length',
      `PMX: ${placeCount} Places and ${pairCount} pairs take ${expected} bytes, and the file has ${file.byteLength}.`,
    );
  }

  const firstPairOffset = HEADER_BYTES + 4 * placeCount;
  const matrix: SparseMatrix = {
    travelMode,
    placeCount,
    pairCount,
    cutOffSeconds,
    placeNode: file.uint32s(HEADER_BYTES, placeCount),
    firstPair: file.uint32s(firstPairOffset, placeCount + 1),
    to: file.uint32s(firstPairOffset + 4 * (placeCount + 1), pairCount),
    seconds: file.uint16s(secondsOffset(placeCount, pairCount), pairCount),
    secondsNoStairs: file.uint16s(secondsNoStairsOffset(placeCount, pairCount), pairCount),
  };

  const fault = matrixFault(matrix);
  if (fault !== null) refuse('broken-structure', `PMX: ${fault}.`);
  return matrix;
}
