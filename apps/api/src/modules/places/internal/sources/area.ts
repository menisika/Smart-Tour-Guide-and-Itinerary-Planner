import type { Boundary, GeoPoint } from '@promenade/contracts';

/**
 * What a connector needs of the boundary of an area: its box, whether a point
 * lies inside it, and the tiles a Source that is asked box by box — the query
 * service of Wikidata — is asked for. Degrees, longitude first as GeoJSON
 * writes them; nothing here is planning, so nothing here is integer-only.
 */

/** A box in degrees: its west and south edges belong to it, its east and north edges do not. */
export interface DegreeBox {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** The box around a boundary. */
export function boxOf(boundary: Boundary): DegreeBox {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) {
      for (const [longitude, latitude] of ring) {
        west = Math.min(west, longitude);
        east = Math.max(east, longitude);
        south = Math.min(south, latitude);
        north = Math.max(north, latitude);
      }
    }
  }
  return { west, south, east, north };
}

/** Whether a point lies inside a ring, by the crossings of a ray to the east. */
function insideRing(ring: readonly (readonly number[])[], x: number, y: number): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi = 0, yi = 0] = ring[index] ?? [];
    const [xj = 0, yj = 0] = ring[previous] ?? [];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point lies inside a boundary: inside an outer ring and outside its holes. */
export function containsPoint(boundary: Boundary, point: GeoPoint): boolean {
  const { longitude: x, latitude: y } = point;
  return boundary.coordinates.some(
    ([outer, ...holes]) =>
      outer !== undefined &&
      insideRing(outer, x, y) &&
      !holes.some((hole) => insideRing(hole, x, y)),
  );
}

function crosses(
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
  [cx, cy]: readonly [number, number],
  [dx, dy]: readonly [number, number],
): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return (
    side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) &&
    side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by)
  );
}

/** Whether a box and a boundary share any ground. */
export function boxMeetsBoundary(box: DegreeBox, boundary: Boundary): boolean {
  const corners: [number, number][] = [
    [box.west, box.south],
    [box.east, box.south],
    [box.east, box.north],
    [box.west, box.north],
  ];
  if (corners.some(([longitude, latitude]) => containsPoint(boundary, { latitude, longitude }))) {
    return true;
  }
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) {
      for (let index = 0; index < ring.length; index += 1) {
        const [x = 0, y = 0] = ring[index] ?? [];
        if (x >= box.west && x < box.east && y >= box.south && y < box.north) return true;
        const next = ring[index + 1];
        if (next === undefined) continue;
        const from: [number, number] = [x, y];
        const to: [number, number] = [next[0], next[1]];
        for (let side = 0; side < 4; side += 1) {
          const a = corners[side];
          const b = corners[(side + 1) % 4];
          if (a !== undefined && b !== undefined && crosses(from, to, a, b)) return true;
        }
      }
    }
  }
  return false;
}

/**
 * The tiles of a grid of `degrees` that share ground with a boundary, the
 * grid laid from the meridian and the equator so that the same area is cut
 * the same way whatever its box, west to east and south to north.
 */
export function tilesOf(boundary: Boundary, degrees: number): DegreeBox[] {
  if (!(degrees > 0))
    throw new RangeError(`A tile is wider than nothing; got ${String(degrees)}°.`);
  const box = boxOf(boundary);
  const tiles: DegreeBox[] = [];
  const first = (value: number) => Math.floor(value / degrees);
  for (let row = first(box.south); row * degrees <= box.north; row += 1) {
    for (let column = first(box.west); column * degrees <= box.east; column += 1) {
      const tile = {
        west: column * degrees,
        south: row * degrees,
        east: (column + 1) * degrees,
        north: (row + 1) * degrees,
      };
      if (boxMeetsBoundary(tile, boundary)) tiles.push(tile);
    }
  }
  return tiles;
}

/** The four quarters of a box, south-west, south-east, north-west, north-east. */
export function quartersOf(box: DegreeBox): DegreeBox[] {
  const middleX = (box.west + box.east) / 2;
  const middleY = (box.south + box.north) / 2;
  return [
    { west: box.west, south: box.south, east: middleX, north: middleY },
    { west: middleX, south: box.south, east: box.east, north: middleY },
    { west: box.west, south: middleY, east: middleX, north: box.north },
    { west: middleX, south: middleY, east: box.east, north: box.north },
  ];
}
