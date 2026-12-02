import type { RouteEndpoint } from '@promenade/contracts';

import type { MapPosition } from '../../map';

/**
 * The cell a person's position is coarsened to before it may leave the device
 * (invariant 8 of specification §3.6; `RTE-1`; ADR-0006, point 11).
 *
 * The cells are a fixed grid over the whole globe, the same on every device
 * and on every day: rows of one height from pole to pole, and in every row
 * columns of one width that go round the parallel a whole number of times. A
 * position says which cell it is in; only the centre of that cell and the
 * size are ever sent, so two people anywhere in one cell send the same thing.
 *
 * The size is a constant of the grid, never a function of the position: a
 * size that followed the position would say something about it.
 */
export const CELL_SIZE_METERS = 125;

/** The mean radius of the Earth, in metres. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const METERS_PER_DEGREE = (Math.PI * EARTH_RADIUS_METERS) / 180;

/** The rows from the south pole to the north pole: each as near to the size as a whole number of rows allows. */
const ROWS = Math.floor((180 * METERS_PER_DEGREE) / CELL_SIZE_METERS);
const ROW_DEGREES = 180 / ROWS;

/** The index of the part `value` falls into when `[from, from + parts · step]` is cut into `parts`. */
function partOf(value: number, from: number, step: number, parts: number): number {
  return Math.min(parts - 1, Math.max(0, Math.floor((value - from) / step)));
}

/**
 * The start or the finish of a request for a position of the device: the
 * centre of the cell of the position, and the size of the cell. Nothing of
 * the position itself is in the answer.
 */
export function coarsenToCell(position: MapPosition): Extract<RouteEndpoint, { kind: 'cell' }> {
  const [longitude, latitude] = position;

  const row = partOf(latitude, -90, ROW_DEGREES, ROWS);
  const centerLatitude = -90 + (row + 0.5) * ROW_DEGREES;

  // The columns of a row are as wide as the size on the parallel through the
  // middle of the row, widened just enough to go round it a whole number of
  // times. The row at a pole has three.
  const aroundMeters = 360 * METERS_PER_DEGREE * Math.cos((centerLatitude * Math.PI) / 180);
  const columns = Math.max(1, Math.floor(aroundMeters / CELL_SIZE_METERS));
  const columnDegrees = 360 / columns;
  const column = partOf(longitude, -180, columnDegrees, columns);
  const centerLongitude = -180 + (column + 0.5) * columnDegrees;

  return { kind: 'cell', centerLatitude, centerLongitude, sizeMeters: CELL_SIZE_METERS };
}
