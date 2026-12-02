/**
 * The `PGR` file of a pedestrian graph, version 1 — the one reader and the one
 * writer of it. The layout is fixed in `docs/development.md`, "The base of
 * Places and walking times".
 *
 *   header    uint32[8]              "PGR1", version, Travel Mode, node count, edge count, 0, 0, 0
 *   firstOut  uint32[nodeCount + 1]
 *   head      uint32[edgeCount]
 *   cost      uint16[edgeCount]      deciseconds at normal pace
 *   flags     uint8[edgeCount]       bit 0: stairs
 *
 * Little-endian; every section starts at a multiple of four bytes; the file
 * ends with its last flag.
 */
import type { TravelMode } from '@promenade/contracts';

import { aligned, FileWriter, HEADER_BYTES, openFile, refuse, travelModeCode } from './binary.ts';
import { graphFault, type PedestrianGraph } from './graph.ts';

const FORMAT = { name: 'PGR', magic: 0x31524750, version: 1 } as const;

function byteLength(nodeCount: number, edgeCount: number): number {
  return flagsOffset(nodeCount, edgeCount) + edgeCount;
}

function costOffset(nodeCount: number, edgeCount: number): number {
  return HEADER_BYTES + 4 * (nodeCount + 1) + 4 * edgeCount;
}

function flagsOffset(nodeCount: number, edgeCount: number): number {
  return aligned(costOffset(nodeCount, edgeCount) + 2 * edgeCount);
}

/** The bytes of the graph's file. The same graph gives the same bytes. */
export function writeGraph(graph: PedestrianGraph): Uint8Array {
  const { nodeCount, edgeCount } = graph;
  const file = new FileWriter(byteLength(nodeCount, edgeCount));

  file.uint32s([
    FORMAT.magic,
    FORMAT.version,
    travelModeCode(graph.travelMode),
    nodeCount,
    edgeCount,
    0,
    0,
    0,
  ]);
  file.uint32s(graph.firstOut);
  file.uint32s(graph.head);
  file.uint16s(graph.cost);
  file.uint8s(graph.flags);

  return file.bytes;
}

/**
 * Reads the graph of one Travel Mode from the bytes of its file.
 *
 * Refuses, with a {@link RoutingFormatError}, a file whose magic number,
 * version or lengths do not fit, a file of another Travel Mode, and a file
 * whose edges lead outside the graph. Where the engine allows it the graph
 * keeps reading the given bytes instead of copying them: they must not be
 * changed afterwards.
 */
export function readGraph(bytes: Uint8Array, travelMode: TravelMode): PedestrianGraph {
  const file = openFile(bytes, FORMAT, travelMode);
  const nodeCount = file.uint32(12);
  const edgeCount = file.uint32(16);

  const expected = byteLength(nodeCount, edgeCount);
  if (file.byteLength !== expected) {
    refuse(
      'wrong-length',
      `PGR: ${nodeCount} nodes and ${edgeCount} edges take ${expected} bytes, and the file has ${file.byteLength}.`,
    );
  }

  const graph: PedestrianGraph = {
    travelMode,
    nodeCount,
    edgeCount,
    firstOut: file.uint32s(HEADER_BYTES, nodeCount + 1),
    head: file.uint32s(HEADER_BYTES + 4 * (nodeCount + 1), edgeCount),
    cost: file.uint16s(costOffset(nodeCount, edgeCount), edgeCount),
    flags: file.uint8s(flagsOffset(nodeCount, edgeCount), edgeCount),
  };

  const fault = graphFault(graph);
  if (fault !== null) refuse('broken-structure', `PGR: ${fault}.`);
  return graph;
}
