import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildGraph, type GraphEdge, reverseGraph } from './graph.ts';
import { writeGraph } from './graph-format.ts';
import { reorderedArbitrary, streetsArbitrary } from './testing/streets.ts';

const edge = (from: number, to: number, deciseconds: number, stairs = false): GraphEdge => ({
  from,
  to,
  deciseconds,
  stairs,
});

describe('buildGraph', () => {
  it('lists the edges of a node in ascending order of head, then of cost', () => {
    const graph = buildGraph({
      travelMode: 'foot',
      nodeCount: 3,
      edges: [edge(2, 0, 40), edge(0, 2, 30), edge(0, 1, 90, true), edge(0, 1, 20), edge(0, 2, 10)],
    });

    expect(graph.nodeCount).toBe(3);
    expect(graph.edgeCount).toBe(5);
    expect([...graph.firstOut]).toEqual([0, 4, 4, 5]);
    expect([...graph.head]).toEqual([1, 1, 2, 2, 0]);
    expect([...graph.cost]).toEqual([20, 90, 10, 30, 40]);
    expect([...graph.flags]).toEqual([0, 1, 0, 0, 0]);
  });

  it('gives the same bytes whatever the order the edges are given in', () => {
    fc.assert(
      fc.property(
        streetsArbitrary({ twoWay: false }).chain((streets) =>
          fc.tuple(fc.constant(streets), reorderedArbitrary(streets)),
        ),
        ([streets, reordered]) => {
          const first = writeGraph(buildGraph({ travelMode: 'foot', ...streets }));
          const second = writeGraph(buildGraph({ travelMode: 'foot', ...reordered }));
          expect(second).toEqual(first);
        },
      ),
    );
  });

  it.each([
    ['a node that is not in the graph', edge(0, 3, 10)],
    ['a negative node', edge(-1, 0, 10)],
    ['a cost above 65 535 deciseconds', edge(0, 1, 65_536)],
    ['a negative cost', edge(0, 1, -1)],
    ['a cost that is not whole', edge(0, 1, 10.5)],
  ])('refuses %s', (_, wrong) => {
    expect(() => buildGraph({ travelMode: 'foot', nodeCount: 3, edges: [wrong] })).toThrow(
      RangeError,
    );
  });
});

describe('reverseGraph', () => {
  it('turns every edge round and keeps its cost and its stairs', () => {
    const graph = buildGraph({
      travelMode: 'foot',
      nodeCount: 3,
      edges: [edge(0, 1, 20, true), edge(0, 2, 30), edge(2, 1, 5)],
    });

    expect(reverseGraph(graph)).toEqual(
      buildGraph({
        travelMode: 'foot',
        nodeCount: 3,
        edges: [edge(1, 0, 20, true), edge(2, 0, 30), edge(1, 2, 5)],
      }),
    );
  });
});
