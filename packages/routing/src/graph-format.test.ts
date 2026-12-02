import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { RoutingFormatError } from './errors.ts';
import { buildGraph } from './graph.ts';
import { readGraph, writeGraph } from './graph-format.ts';
import { littleEndian, streetsArbitrary } from './testing/streets.ts';

/**
 * Three nodes and three edges, byte for byte as `docs/development.md` lays the
 * `PGR` file out: 0 → 1 over stairs in 2.5 s, 0 → 2 and 2 → 0 in 30 s.
 */
const graph = buildGraph({
  travelMode: 'foot',
  nodeCount: 3,
  edges: [
    { from: 0, to: 1, deciseconds: 25, stairs: true },
    { from: 0, to: 2, deciseconds: 300, stairs: false },
    { from: 2, to: 0, deciseconds: 300, stairs: false },
  ],
});
const file = littleEndian(
  ['u32', 0x31524750, 1, 0, 3, 3, 0, 0, 0],
  ['u32', 0, 2, 2, 3],
  ['u32', 1, 2, 0],
  ['u16', 25, 300, 300, 0],
  ['u8', 1, 0, 0],
);

/** The file with one 32-bit word replaced. */
function withWord(index: number, value: number): Uint8Array {
  const changed = file.slice();
  new DataView(changed.buffer).setUint32(index * 4, value, true);
  return changed;
}

function problemOf(read: () => unknown): string {
  try {
    read();
  } catch (error) {
    if (error instanceof RoutingFormatError) return error.problem;
    throw error;
  }
  return 'accepted';
}

describe('the PGR file of a pedestrian graph', () => {
  it('is written as the layout says: header, firstOut, head, cost, flags', () => {
    expect(writeGraph(graph)).toEqual(file);
    // The magic number reads "PGR1" in the file.
    expect([...file.subarray(0, 4)]).toEqual([0x50, 0x47, 0x52, 0x31]);
  });

  it('is read back as the graph it was written from', () => {
    expect(readGraph(file, 'foot')).toEqual(graph);
  });

  it('survives writing and reading, whatever the streets', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), (streets) => {
        const built = buildGraph({ travelMode: 'foot', ...streets });
        expect(readGraph(writeGraph(built), 'foot')).toEqual(built);
      }),
    );
  });

  it('is read the same from bytes that do not start at a multiple of four', () => {
    const shifted = new Uint8Array(file.length + 1);
    shifted.set(file, 1);

    expect(readGraph(shifted.subarray(1), 'foot')).toEqual(graph);
  });

  it('carries the Travel Mode in its header', () => {
    const cycling = buildGraph({ travelMode: 'bicycle', nodeCount: 1, edges: [] });
    const written = writeGraph(cycling);

    expect(new DataView(written.buffer).getUint32(8, true)).toBe(1);
    expect(readGraph(written, 'bicycle').travelMode).toBe('bicycle');
  });

  it('ignores a flag it does not know', () => {
    const marked = file.slice();
    marked[marked.length - 1] = 0b1000_0010;
    marked[marked.length - 3] = 0b0100_0001;

    const read = readGraph(marked, 'foot');

    expect(read.edgeCount).toBe(3);
    expect(read.firstOut).toEqual(graph.firstOut);
    expect(read.cost).toEqual(graph.cost);
  });

  it.each([
    ['another magic number', () => withWord(0, 0x31584d50), 'not-this-format'],
    ['another format version', () => withWord(1, 2), 'unsupported-version'],
    ['a Travel Mode that does not exist', () => withWord(2, 3), 'other-travel-mode'],
    ['a byte too few', () => file.subarray(0, file.length - 1), 'wrong-length'],
    ['a byte too many', () => Uint8Array.from([...file, 0]), 'wrong-length'],
    ['less than a header', () => file.subarray(0, 31), 'wrong-length'],
    ['more nodes than its length holds', () => withWord(3, 4), 'wrong-length'],
    ['more edges than its length holds', () => withWord(4, 4), 'wrong-length'],
    ['an edge to a node that is not there', () => withWord(8 + 4, 3), 'broken-structure'],
    ['edges of a node that end before they start', () => withWord(8 + 1, 3), 'broken-structure'],
    ['edges that belong to no node', () => withWord(8 + 3, 2), 'broken-structure'],
  ])('refuses a file with %s', (_, broken, problem) => {
    expect(problemOf(() => readGraph(broken(), 'foot'))).toBe(problem);
  });

  it('refuses a file of a Travel Mode other than the one asked for', () => {
    expect(problemOf(() => readGraph(file, 'bicycle'))).toBe('other-travel-mode');
    expect(problemOf(() => readGraph(file, 'car'))).toBe('other-travel-mode');
  });
});
