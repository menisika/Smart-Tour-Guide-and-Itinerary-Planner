/**
 * The `PGN` file of a network, version 1: where the nodes of its graph are.
 * The layout is fixed in `docs/development.md`, "Where the nodes are".
 *
 *   header     uint32[8]          "PGN1", version, node count, 0, 0, 0, 0, 0
 *   latitude   int32[nodeCount]   degrees times 10 000 000, rounded
 *   longitude  int32[nodeCount]   the same
 *
 * Little-endian. It is the one file of a network that holds coordinates, and
 * it stays outside `routing`: node `n` here is node `n` of the `PGR` file
 * built with it.
 */
import type { GeoPoint } from '@promenade/contracts';

const MAGIC = 0x314e4750;
const VERSION = 1;
const HEADER_BYTES = 32;
const UNITS_PER_DEGREE = 10_000_000;

/** The coordinates of the nodes of a graph, by node index. */
export interface NodeCoordinates {
  readonly nodeCount: number;
  /** Degrees times 10 000 000. */
  readonly latitudeE7: Int32Array;
  readonly longitudeE7: Int32Array;
}

/** What is wrong with the bytes of a `PGN` file. */
export class NodeCoordinatesFormatError extends Error {
  readonly problem: 'not-this-format' | 'unknown-version' | 'wrong-length' | 'wrong-node-count';

  constructor(problem: NodeCoordinatesFormatError['problem'], message: string) {
    super(message);
    this.name = 'NodeCoordinatesFormatError';
    this.problem = problem;
  }
}

/** A coordinate in the unit of the file: seven decimal places, about a centimetre. */
export function degreesE7(degrees: number): number {
  return Math.round(degrees * UNITS_PER_DEGREE);
}

/** The point a node stands at. */
export function pointOfNode(coordinates: NodeCoordinates, node: number): GeoPoint {
  const latitude = coordinates.latitudeE7[node];
  const longitude = coordinates.longitudeE7[node];
  if (latitude === undefined || longitude === undefined) {
    throw new RangeError(`${node} is no node of the ${coordinates.nodeCount} with coordinates.`);
  }
  return { latitude: latitude / UNITS_PER_DEGREE, longitude: longitude / UNITS_PER_DEGREE };
}

/** The bytes of the file. The same coordinates give the same bytes. */
export function writeNodeCoordinates(coordinates: NodeCoordinates): Uint8Array {
  const { nodeCount, latitudeE7, longitudeE7 } = coordinates;
  if (latitudeE7.length !== nodeCount || longitudeE7.length !== nodeCount) {
    throw new RangeError(
      `${nodeCount} nodes need ${nodeCount} latitudes and longitudes, not ${latitudeE7.length} and ${longitudeE7.length}.`,
    );
  }

  const bytes = new Uint8Array(HEADER_BYTES + 8 * nodeCount);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, nodeCount, true);
  for (let node = 0; node < nodeCount; node += 1) {
    view.setInt32(HEADER_BYTES + 4 * node, latitudeE7[node] ?? 0, true);
    view.setInt32(HEADER_BYTES + 4 * (nodeCount + node), longitudeE7[node] ?? 0, true);
  }
  return bytes;
}

/**
 * Reads the coordinates of the nodes of a graph from the bytes of their file.
 *
 * Refuses, with a {@link NodeCoordinatesFormatError}, a file whose magic
 * number, version or length does not fit, and a file whose node count differs
 * from that of the graph it is read for.
 */
export function readNodeCoordinates(bytes: Uint8Array, graphNodeCount: number): NodeCoordinates {
  if (bytes.byteLength < HEADER_BYTES) {
    throw new NodeCoordinatesFormatError(
      'wrong-length',
      `PGN: a file has a header of ${HEADER_BYTES} bytes, and this one has ${bytes.byteLength} bytes in all.`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) {
    throw new NodeCoordinatesFormatError('not-this-format', 'PGN: the file does not start as one.');
  }
  const version = view.getUint32(4, true);
  if (version !== VERSION) {
    throw new NodeCoordinatesFormatError(
      'unknown-version',
      `PGN: version ${version} is not read; this reader knows version ${VERSION}.`,
    );
  }

  const nodeCount = view.getUint32(8, true);
  const expected = HEADER_BYTES + 8 * nodeCount;
  if (bytes.byteLength !== expected) {
    throw new NodeCoordinatesFormatError(
      'wrong-length',
      `PGN: ${nodeCount} nodes take ${expected} bytes, and the file has ${bytes.byteLength}.`,
    );
  }
  if (nodeCount !== graphNodeCount) {
    throw new NodeCoordinatesFormatError(
      'wrong-node-count',
      `PGN: the file places ${nodeCount} nodes, and the graph has ${graphNodeCount}.`,
    );
  }

  const latitudeE7 = new Int32Array(nodeCount);
  const longitudeE7 = new Int32Array(nodeCount);
  for (let node = 0; node < nodeCount; node += 1) {
    latitudeE7[node] = view.getInt32(HEADER_BYTES + 4 * node, true);
    longitudeE7[node] = view.getInt32(HEADER_BYTES + 4 * (nodeCount + node), true);
  }
  return { nodeCount, latitudeE7, longitudeE7 };
}
