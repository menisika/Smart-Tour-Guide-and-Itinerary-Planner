import type { MapPosition } from './map-view.types';

/**
 * What the map does with marks that would overlap: it moves them apart on
 * the screen, as little as needed, and leaves the line where it truly runs.
 * It is the rule of the approved design (`spread` in
 * design/directions/shared/map.js, used by the map of the plan), worked out
 * here for a live map, where how close two stops stand depends on the zoom.
 *
 * Two stops a few metres apart — a café and the gallery above it — would
 * otherwise stand on one another: the number of the lower one could not be
 * read, and a finger or a pointer could reach only the upper one.
 *
 * A mark is as large to touch as any control where there is room, and never
 * smaller than the least target a pointer needs (WCAG 2.2, 2.5.8): marks are
 * moved exactly far enough apart for a square of that size around each.
 *
 * Everything here is arithmetic on positions: no renderer is named, and both
 * renderers stand their marks where this says.
 */

/** The least target of a pointer, in points (WCAG 2.2, success criterion 2.5.8). */
export const LEAST_TARGET = 24;

/**
 * How far apart the centres of two marks are kept, in points: far enough for
 * a square of the least target around each, whichever way one lies from the
 * other — its diagonal —, and a point more, so that drawing a mark at a
 * tenth of a point never takes the room back.
 */
const APART = Math.ceil(LEAST_TARGET * Math.SQRT2) + 1;

/** The side of the world at zoom 0, in points: MapLibre draws a tile 512 points wide. */
const WORLD = 512;

/** How many times the marks are gone over; a crowd that has not settled by then stays as it is. */
const PASSES = 60;

/** The angle between one mark and the next of several that stand at one point: the golden angle. */
const TURN = Math.PI * (3 - Math.sqrt(5));

interface Point {
  x: number;
  y: number;
}

/**
 * Where a position lies on the screen of a map that looks straight down with
 * north up, in points from the corner of the world: the Web Mercator
 * projection at a zoom. Only the differences between two such points mean
 * anything here, and those do not depend on where the camera stands.
 */
export function onScreen([longitude, latitude]: MapPosition, zoom: number): Point {
  const world = WORLD * 2 ** zoom;
  const radians = (latitude * Math.PI) / 180;
  return {
    x: ((longitude + 180) / 360) * world,
    y: ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * world,
  };
}

/** Moves points that are closer than `apart` away from each other, as little as needed. */
function spread(points: readonly Point[], apart: number): Point[] {
  const moved = points.map((point) => ({ ...point }));
  for (let pass = 0; pass < PASSES; pass += 1) {
    let touched = false;
    for (const [i, one] of moved.entries()) {
      for (const [j, other] of moved.entries()) {
        if (j <= i) continue;
        const dx = other.x - one.x;
        const dy = other.y - one.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= apart) continue;
        // At one point there is no line between two marks to move them along:
        // each such pair takes a direction of its own, the same every time.
        const together = distance < 0.001;
        const alongX = together ? Math.cos((i + j) * TURN) : dx / distance;
        const alongY = together ? Math.sin((i + j) * TURN) : dy / distance;
        const push = (apart - distance) / 2;
        one.x -= alongX * push;
        one.y -= alongY * push;
        other.x += alongX * push;
        other.y += alongY * push;
        touched = true;
      }
    }
    if (!touched) break;
  }
  return moved;
}

/** Where a mark stands, and how large it is to touch. */
export interface Arranged {
  /** How far the mark stands from its true point on the screen, in points: to the right, and down. */
  readonly offset: readonly [x: number, y: number];
  /** The side of the square a pointer or a finger can reach it by, in points. */
  readonly side: number;
}

const AT_ITS_PLACE = [0, 0] as const;

/** A tenth of a point is as fine as a screen draws. */
const fine = (value: number) => Math.round(value * 10) / 10 || 0;

/**
 * The marks of the stops at `positions`, arranged for a map at `zoom`:
 * moved apart where they would overlap, each with the largest target the
 * room around it allows, up to `target` — the target of a control on this
 * system. While the zoom is not known, nothing is moved.
 */
export function arrange(
  positions: readonly MapPosition[],
  zoom: number | null,
  target: number,
): Arranged[] {
  if (zoom === null || positions.length < 2) {
    return positions.map(() => ({ offset: AT_ITS_PLACE, side: target }));
  }
  const truly = positions.map((position) => onScreen(position, zoom));
  const offsets = spread(truly, APART).map((mark, index): [number, number] => {
    const from = truly[index] ?? mark;
    return [fine(mark.x - from.x), fine(mark.y - from.y)];
  });
  // Where each mark then stands, to the tenth of a point it is drawn at.
  const placed = truly.map((from, index) => {
    const [x, y] = offsets[index] ?? AT_ITS_PLACE;
    return { x: from.x + x, y: from.y + y };
  });

  return placed.map((mark, index) => {
    const nearest = Math.min(
      ...placed
        .filter((_, other) => other !== index)
        .map((other) => Math.hypot(other.x - mark.x, other.y - mark.y)),
    );
    // Two squares cannot share ground while the side of each is at most the
    // distance between their centres over √2, whichever way one lies from the other.
    const room = Math.floor(nearest / Math.SQRT2);
    return {
      offset: offsets[index] ?? AT_ITS_PLACE,
      side: Math.max(LEAST_TARGET, Math.min(target, room)),
    };
  });
}
