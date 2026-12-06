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

/**
 * Moves points that are closer than `apart` away from each other, as little
 * as needed. A point that is `fixed` stays where it is, and the other of a
 * pair takes the whole move.
 */
function spread(points: readonly Point[], apart: number, fixed: readonly boolean[]): Point[] {
  const moved = points.map((point) => ({ ...point }));
  for (let pass = 0; pass < PASSES; pass += 1) {
    let touched = false;
    for (const [i, one] of moved.entries()) {
      for (const [j, other] of moved.entries()) {
        if (j <= i) continue;
        const holdsOne = fixed[i] === true;
        const holdsOther = fixed[j] === true;
        if (holdsOne && holdsOther) continue;
        const dx = other.x - one.x;
        const dy = other.y - one.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= apart) continue;
        // At one point there is no line between two marks to move them along:
        // each such pair takes a direction of its own, the same every time.
        const together = distance < 0.001;
        const alongX = together ? Math.cos((i + j) * TURN) : dx / distance;
        const alongY = together ? Math.sin((i + j) * TURN) : dy / distance;
        const gap = apart - distance;
        const pushOne = holdsOne ? 0 : holdsOther ? gap : gap / 2;
        const pushOther = holdsOther ? 0 : holdsOne ? gap : gap / 2;
        one.x -= alongX * pushOne;
        one.y -= alongY * pushOne;
        other.x += alongX * pushOther;
        other.y += alongY * pushOther;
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
 * system. A mark that is `fixed` — the start, the finish — keeps its point,
 * and the stops around it move away from it. While the zoom is not known,
 * nothing is moved.
 */
export function arrange(
  positions: readonly MapPosition[],
  zoom: number | null,
  target: number,
  fixed: readonly boolean[] = [],
): Arranged[] {
  if (zoom === null || positions.length < 2) {
    return positions.map(() => ({ offset: AT_ITS_PLACE, side: target }));
  }
  const truly = positions.map((position) => onScreen(position, zoom));
  const offsets = spread(truly, APART, fixed).map((mark, index): [number, number] => {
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

/** The square a stop is drawn in: its centre, in points from a point of the screen, and half its side. */
export interface Square {
  readonly x: number;
  readonly y: number;
  readonly half: number;
}

/**
 * The squares of the stops as they are drawn — each moved by its offset —,
 * in points from `center`, for a map at `zoom`. While the zoom is not known,
 * there are none.
 */
export function squaresAround(
  center: MapPosition,
  stops: readonly { readonly position: MapPosition; readonly arranged: Arranged | undefined }[],
  zoom: number | null,
): Square[] {
  if (zoom === null) return [];
  const from = onScreen(center, zoom);
  return stops.map(({ position, arranged }) => {
    const at = onScreen(position, zoom);
    const [x, y] = arranged?.offset ?? AT_ITS_PLACE;
    return {
      x: at.x + x - from.x,
      y: at.y + y - from.y,
      half: (arranged?.side ?? LEAST_TARGET) / 2,
    };
  });
}

/** The box of a name written beside a sign: how far from the sign's centre it begins, and its size. */
export interface NameBox {
  readonly gap: number;
  readonly width: number;
  readonly height: number;
}

/** The side of a sign of the start or the finish its name is written on, or `none`. */
export type NameSide = 'right' | 'left' | 'above' | 'below' | 'none';

/**
 * How far the sign of a start or a finish stands from each edge of the part
 * of the map in sight — the frame, less what covers it —, in points: what a
 * name written beside it may take before an edge cuts it or a control stands
 * over it.
 */
export interface Room {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** How far a name keeps from the edge of the part of the map in sight, in points. */
export const EDGE_CLEARANCE = 8;

/**
 * The side of a sign of the start or the finish its name is written on: the
 * first of the right, the left, above and below where no stop `around` it
 * stands under the name and, where the `room` in sight is known, no edge of
 * it cuts the name nor a control covers it; else `none`: the name is not
 * written, and the sign, which a screen reader names, stands alone. A stop is
 * never moved or covered for a name.
 */
export function nameSide(around: readonly Square[], name: NameBox, room?: Room | null): NameSide {
  const halfWidth = name.width / 2;
  const halfHeight = name.height / 2;
  const boxes: readonly (readonly [Exclude<NameSide, 'none'>, Box])[] = [
    ['right', { x: name.gap + halfWidth, y: 0, halfWidth, halfHeight }],
    ['left', { x: -name.gap - halfWidth, y: 0, halfWidth, halfHeight }],
    ['above', { x: 0, y: -name.gap - halfHeight, halfWidth, halfHeight }],
    ['below', { x: 0, y: name.gap + halfHeight, halfWidth, halfHeight }],
  ];
  // A name keeps a little way from the edge of the part in sight: one that ends on the edge reads as cut.
  const inSight = (box: Box) =>
    room == null ||
    (box.x - box.halfWidth >= -room.left + EDGE_CLEARANCE &&
      box.x + box.halfWidth <= room.right - EDGE_CLEARANCE &&
      box.y - box.halfHeight >= -room.top + EDGE_CLEARANCE &&
      box.y + box.halfHeight <= room.bottom - EDGE_CLEARANCE);
  const clear = (box: Box) =>
    inSight(box) &&
    around.every((square) =>
      apart(box, { x: square.x, y: square.y, halfWidth: square.half, halfHeight: square.half }),
    );
  return boxes.find(([, box]) => clear(box))?.[0] ?? 'none';
}

/** A box on the screen: its centre, in points, and half its width and its height. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** Two boxes share no ground; boxes that only touch share none. */
const apart = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) >= a.halfWidth + b.halfWidth ||
  Math.abs(a.y - b.y) >= a.halfHeight + b.halfHeight;

/**
 * Which of the words written on a line can be read: each must stand clear of
 * every mark and of the words kept before it, and one that would not is left
 * out. A mark is never moved for a word.
 */
export function clearWords(words: readonly Box[], marks: readonly Box[]): boolean[] {
  const kept: Box[] = [];
  return words.map((word) => {
    const clear = [...marks, ...kept].every((other) => apart(word, other));
    if (clear) kept.push(word);
    return clear;
  });
}
