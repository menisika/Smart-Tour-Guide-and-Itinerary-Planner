/**
 * Generated streets for the suites of this package, and a second, slower way
 * to compute walking times that the search is checked against.
 *
 * Test support only: it needs fast-check and is left out of `dist`.
 */
import fc from 'fast-check';

import type { GraphEdge } from '../graph.ts';

/** Streets as the builder of a graph takes them: a node count and directed edges. */
export interface Streets {
  readonly nodeCount: number;
  readonly edges: readonly GraphEdge[];
}

interface StreetsOptions {
  /** True when every street is walked both ways at the same cost. */
  readonly twoWay: boolean;
  readonly maxNodes?: number;
  readonly maxStreets?: number;
}

/**
 * Small towns with few distinct costs, so that equal times — the ties the
 * search has to break — are common, and with free edges and stairs among them.
 */
export function streetsArbitrary(options: StreetsOptions): fc.Arbitrary<Streets> {
  return fc.integer({ min: 1, max: options.maxNodes ?? 9 }).chain((nodeCount) => {
    const node = fc.integer({ min: 0, max: nodeCount - 1 });
    const street = fc.record({
      from: node,
      to: node,
      deciseconds: fc.oneof(
        fc.constantFrom(0, 5, 10, 10, 20, 25),
        fc.integer({ min: 0, max: 400 }),
      ),
      stairs: fc.boolean(),
    });

    return fc.array(street, { maxLength: options.maxStreets ?? 24 }).map((streets) => ({
      nodeCount,
      edges: options.twoWay
        ? streets.flatMap((edge) => [edge, { ...edge, from: edge.to, to: edge.from }])
        : streets,
    }));
  });
}

/** The same streets with their edges in another order. */
export function reorderedArbitrary(streets: Streets): fc.Arbitrary<Streets> {
  return fc
    .shuffledSubarray([...streets.edges], { minLength: streets.edges.length })
    .map((edges) => ({ nodeCount: streets.nodeCount, edges }));
}

/**
 * Walking time between every two nodes in deciseconds, `null` where there is
 * no path — by trying every node as a stop on the way, which shares nothing
 * with the search of the package.
 */
export function referenceDeciseconds(
  streets: Streets,
  avoidStairs: boolean,
): readonly (readonly (number | null)[])[] {
  const { nodeCount } = streets;
  const times: (number | null)[][] = Array.from({ length: nodeCount }, (_, from) =>
    Array.from({ length: nodeCount }, (__, to) => (from === to ? 0 : null)),
  );
  const at = (from: number, to: number): number | null => times[from]?.[to] ?? null;
  const lower = (from: number, to: number, time: number): void => {
    const row = times[from];
    const known = at(from, to);
    if (row !== undefined && (known === null || time < known)) row[to] = time;
  };

  for (const edge of streets.edges) {
    if (avoidStairs && edge.stairs) continue;
    lower(edge.from, edge.to, edge.deciseconds);
  }
  for (let via = 0; via < nodeCount; via += 1) {
    for (let from = 0; from < nodeCount; from += 1) {
      const first = at(from, via);
      if (first === null) continue;
      for (let to = 0; to < nodeCount; to += 1) {
        const second = at(via, to);
        if (second !== null) lower(from, to, first + second);
      }
    }
  }
  return times;
}

/** Deciseconds as the package states a path: whole seconds, rounded up once. */
export function wholeSeconds(deciseconds: number | null): number | null {
  return deciseconds === null ? null : Math.ceil(deciseconds / 10);
}

/** Every index below `count`, in order. */
export function indices(count: number): readonly number[] {
  return Array.from({ length: count }, (_, index) => index);
}

/** Bytes of a file as its sections are written: little-endian words of 32 and of 16 bits. */
export function littleEndian(
  ...sections: readonly (readonly ['u32' | 'u16' | 'u8', ...number[]])[]
): Uint8Array {
  const bytes: number[] = [];
  for (const [width, ...values] of sections) {
    const size = width === 'u32' ? 4 : width === 'u16' ? 2 : 1;
    for (const value of values) {
      for (let byte = 0; byte < size; byte += 1) bytes.push((value >>> (8 * byte)) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}
