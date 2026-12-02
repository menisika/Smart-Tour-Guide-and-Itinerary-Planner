import { describe, expect, it } from 'vitest';

import {
  degreesE7,
  type NodeCoordinates,
  NodeCoordinatesFormatError,
  pointOfNode,
  readNodeCoordinates,
  writeNodeCoordinates,
} from './node-coordinates.ts';

const three: NodeCoordinates = {
  nodeCount: 3,
  latitudeE7: Int32Array.of(10_000_000, -123_456_789, 900_000_000),
  longitudeE7: Int32Array.of(20_000_000, 1_799_999_999, -1_800_000_000),
};

function problemOf(read: () => unknown): string {
  try {
    read();
  } catch (error) {
    if (error instanceof NodeCoordinatesFormatError) return error.problem;
    throw error;
  }
  return 'read';
}

describe('the file of node coordinates', () => {
  it('is laid out as the development guide fixes it', () => {
    const bytes = writeNodeCoordinates(three);
    const view = new DataView(bytes.buffer);

    expect(bytes.byteLength).toBe(32 + 8 * 3);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('PGN1');
    expect(view.getUint32(4, true)).toBe(1);
    expect(view.getUint32(8, true)).toBe(3);
    expect([...bytes.subarray(12, 32)]).toEqual(Array.from({ length: 20 }, () => 0));
    // Every latitude, then every longitude.
    expect(view.getInt32(32, true)).toBe(10_000_000);
    expect(view.getInt32(36, true)).toBe(-123_456_789);
    expect(view.getInt32(32 + 12, true)).toBe(20_000_000);
    expect(view.getInt32(32 + 20, true)).toBe(-1_800_000_000);
  });

  it('gives back what was written', () => {
    const read = readNodeCoordinates(writeNodeCoordinates(three), 3);

    expect(read.nodeCount).toBe(3);
    expect([...read.latitudeE7]).toEqual([...three.latitudeE7]);
    expect([...read.longitudeE7]).toEqual([...three.longitudeE7]);
  });

  it('reads bytes that lie anywhere in a larger buffer', () => {
    const bytes = writeNodeCoordinates(three);
    const larger = new Uint8Array(bytes.byteLength + 3);
    larger.set(bytes, 3);

    expect([...readNodeCoordinates(larger.subarray(3), 3).longitudeE7]).toEqual([
      ...three.longitudeE7,
    ]);
  });

  it('holds a graph with no node', () => {
    const none = { nodeCount: 0, latitudeE7: new Int32Array(0), longitudeE7: new Int32Array(0) };

    expect(readNodeCoordinates(writeNodeCoordinates(none), 0).nodeCount).toBe(0);
  });

  it('refuses a file that is not one, of another version or of the wrong length', () => {
    const bytes = writeNodeCoordinates(three);

    const otherMagic = bytes.slice();
    otherMagic[3] = 0x32;
    expect(problemOf(() => readNodeCoordinates(otherMagic, 3))).toBe('not-this-format');

    const otherVersion = bytes.slice();
    otherVersion[4] = 2;
    expect(problemOf(() => readNodeCoordinates(otherVersion, 3))).toBe('unknown-version');

    expect(problemOf(() => readNodeCoordinates(bytes.subarray(0, 20), 3))).toBe('wrong-length');
    expect(problemOf(() => readNodeCoordinates(bytes.subarray(0, bytes.byteLength - 1), 3))).toBe(
      'wrong-length',
    );
  });

  it('refuses a file whose node count differs from that of the graph', () => {
    expect(problemOf(() => readNodeCoordinates(writeNodeCoordinates(three), 4))).toBe(
      'wrong-node-count',
    );
  });

  it('refuses to write arrays that do not fit the node count', () => {
    expect(() => writeNodeCoordinates({ ...three, nodeCount: 2 })).toThrow(RangeError);
  });
});

describe('a coordinate of a node', () => {
  it('is kept to seven decimal places, rounded to the nearest', () => {
    expect(degreesE7(1.00340004)).toBe(10_034_000);
    expect(degreesE7(1.00340006)).toBe(10_034_001);
    expect(degreesE7(-53.9)).toBe(-539_000_000);
  });

  it('comes back as a point', () => {
    expect(pointOfNode(three, 1)).toEqual({ latitude: -12.3456789, longitude: 179.9999999 });
    expect(() => pointOfNode(three, 3)).toThrow(RangeError);
  });
});
