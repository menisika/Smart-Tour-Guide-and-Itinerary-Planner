import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { distanceMeters } from './distance.ts';
import { degreesE7, type NodeCoordinates, pointOfNode } from './node-coordinates.ts';
import { type NodesWithEdges, snapToNode } from './snap.ts';

/** Nodes at the given points; `joined` says which of them have an edge. */
function network(
  points: readonly (readonly [latitude: number, longitude: number])[],
  joined: readonly boolean[] = points.map(() => true),
): { graph: NodesWithEdges; coordinates: NodeCoordinates } {
  const firstOut = [0];
  for (const has of joined) firstOut.push((firstOut.at(-1) ?? 0) + (has ? 1 : 0));

  return {
    graph: { nodeCount: points.length, firstOut: Uint32Array.from(firstOut) },
    coordinates: {
      nodeCount: points.length,
      latitudeE7: Int32Array.from(points.map(([latitude]) => degreesE7(latitude))),
      longitudeE7: Int32Array.from(points.map(([, longitude]) => degreesE7(longitude))),
    },
  };
}

// A thousandth of a degree is about 111 m near the equator.
const street = network([
  [1.0, 2.0],
  [1.0, 2.001],
  [1.0, 2.002],
  [1.001, 2.002],
]);

describe('the distance between two points', () => {
  it('is about 111 m for a thousandth of a degree of latitude', () => {
    const meters = distanceMeters({ latitude: 1, longitude: 2 }, { latitude: 1.001, longitude: 2 });

    expect(meters).toBeGreaterThan(111);
    expect(meters).toBeLessThan(111.4);
  });

  it('is nothing from a point to itself, and the same both ways', () => {
    const a = { latitude: 1.0003, longitude: 2.0007 };
    const b = { latitude: 1.002, longitude: 2.0011 };

    expect(distanceMeters(a, a)).toBe(0);
    expect(distanceMeters(a, b)).toBe(distanceMeters(b, a));
  });
});

describe('snapping a point to a node', () => {
  it('takes the nearest node and says how far it is', () => {
    const snapped = snapToNode(
      street.graph,
      street.coordinates,
      { latitude: 1.0001, longitude: 2.0011 },
      250,
    );

    expect(snapped?.node).toBe(1);
    expect(snapped?.distanceMeters).toBeGreaterThan(15);
    expect(snapped?.distanceMeters).toBeLessThan(16);
  });

  it('answers a point that stands on a node with that node, at no distance', () => {
    expect(
      snapToNode(street.graph, street.coordinates, { latitude: 1.001, longitude: 2.002 }, 250),
    ).toEqual({ node: 3, distanceMeters: 0 });
  });

  it('skips a node with no edge — a Place off the streets — however near it is', () => {
    const { graph, coordinates } = network(
      [
        [1.0, 2.0],
        [1.0005, 2.0],
        [1.001, 2.0],
      ],
      [true, false, true],
    );

    const snapped = snapToNode(graph, coordinates, { latitude: 1.0005, longitude: 2.0 }, 250);

    // Node 1 stands on the point itself and is joined to nothing; 0 and 2 are equally far.
    expect(snapped?.node).toBe(0);
  });

  it('takes the lower index of two nodes at the same distance', () => {
    const { graph, coordinates } = network([
      [1.0, 2.001],
      [1.0, 1.999],
    ]);

    expect(snapToNode(graph, coordinates, { latitude: 1, longitude: 2 }, 250)?.node).toBe(0);
  });

  it('answers nothing for a point farther from every node than the limit', () => {
    const point = { latitude: 1.005, longitude: 2.001 };

    expect(snapToNode(street.graph, street.coordinates, point, 250)).toBeNull();
    expect(snapToNode(street.graph, street.coordinates, point, 500)?.node).toBe(3);
  });

  it('answers nothing where no node has an edge, or there is no node at all', () => {
    const lonely = network([[1, 2]], [false]);
    const empty = network([]);

    expect(
      snapToNode(lonely.graph, lonely.coordinates, { latitude: 1, longitude: 2 }, 250),
    ).toBeNull();
    expect(
      snapToNode(empty.graph, empty.coordinates, { latitude: 1, longitude: 2 }, 250),
    ).toBeNull();
  });

  it('takes the shorter way round where the streets lie on the 180th meridian', () => {
    const { graph, coordinates } = network([
      [1.0, -179.9995],
      [1.0, 179.99],
    ]);

    expect(snapToNode(graph, coordinates, { latitude: 1, longitude: 179.9999 }, 250)?.node).toBe(0);
  });

  it('refuses coordinates that are not those of the graph', () => {
    expect(() =>
      snapToNode(
        { nodeCount: 5, firstOut: new Uint32Array(6) },
        street.coordinates,
        {
          latitude: 1,
          longitude: 2,
        },
        250,
      ),
    ).toThrow(RangeError);
  });

  it('never answers a node that another node with an edge is nearer than', () => {
    const offset = fc.integer({ min: -2000, max: 2000 }).map((steps) => steps / 1_000_000);
    const point = fc.tuple(offset, offset).map(([north, east]) => [1 + north, 2 + east] as const);

    fc.assert(
      fc.property(
        fc.array(fc.tuple(point, fc.boolean()), { minLength: 1, maxLength: 30 }),
        point,
        (nodes, [latitude, longitude]) => {
          const { graph, coordinates } = network(
            nodes.map(([at]) => at),
            nodes.map(([, joined]) => joined),
          );
          const from = { latitude, longitude };
          const snapped = snapToNode(graph, coordinates, from, 1_000_000);

          const distances = nodes.flatMap(([, joined], node) =>
            joined ? [distanceMeters(from, pointOfNode(coordinates, node))] : [],
          );
          if (distances.length === 0) {
            expect(snapped).toBeNull();
            return;
          }
          // The flat sheet and the sphere agree to well under a millimetre at this size.
          expect(snapped?.distanceMeters).toBeLessThan(Math.min(...distances) + 0.001);
          expect(nodes[snapped?.node ?? -1]?.[1]).toBe(true);
        },
      ),
    );
  });
});
