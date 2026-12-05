import type { MapBounds, MapPadding } from './map-view.types';

/**
 * How the map looks at what a screen asks it to show: from above, north up —
 * the camera of the plan in the approved design (`promenade:camera` in the
 * metadata of the styles). The tilted camera of the way belongs to the Outing
 * and joins with it.
 */

/** The closest the map goes: the tiles end at zoom 15 and are drawn larger beyond it (design/system/live-map.js). */
export const CLOSEST_ZOOM = 18.5;

/** Room between what is shown and the edge of the map, in points: a stop's mark stands clear of the edge. */
export const FRAME_PADDING = 48;

/** The least stretch of ground the map frames, in degrees of latitude: about two hundred metres. */
const LEAST_SPAN = 0.002;

/**
 * The bounds the camera is fitted to. A single point — a Route of one stop, a
 * start with no Route yet — has no extent, and fitting it would press the
 * camera against its closest zoom; it is given a street's worth of ground
 * around it instead.
 */
export function frame([west, south, east, north]: MapBounds): MapBounds {
  const middle = (south + north) / 2;
  // A degree of longitude shortens towards the poles.
  const leastAcross = LEAST_SPAN / Math.max(Math.cos((middle * Math.PI) / 180), 0.01);
  const up = Math.max(0, LEAST_SPAN - (north - south)) / 2;
  const across = Math.max(0, leastAcross - (east - west)) / 2;
  return [west - across, south - up, east + across, north + up];
}

/** What covers the frame of the map, a number for every edge. */
export interface Covered {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const UNCOVERED: Covered = { top: 0, right: 0, bottom: 0, left: 0 };

/** What a screen says covers the map, with nothing for the edges it does not name, and never less than nothing. */
export function coveredBy(padding: MapPadding | undefined): Covered {
  const points = (value: number | undefined) =>
    value === undefined || !Number.isFinite(value) ? 0 : Math.max(0, value);
  return {
    top: points(padding?.top),
    right: points(padding?.right),
    bottom: points(padding?.bottom),
    left: points(padding?.left),
  };
}

/**
 * The most of a side of the frame that the room for a mark may take at each
 * of its two edges: an eighth. In the strip of map over a form on a phone —
 * a hundred and fifty points high — the full room at the top and at the
 * bottom would leave a city a third of the strip, so far away that its
 * streets are too fine to be seen and the smaller ones are not in the tiles
 * at all.
 */
const MARK_ROOM_SHARE = 1 / 8;

/** The most of a side of the frame that the room around what is shown may take in all: a quarter is left to show it in. */
const MOST_ROOM = 0.75;

/**
 * The room the camera leaves around what it is fitted to, in a frame of a
 * size: what is covered, and beyond it the room a stop's mark needs to stand
 * clear of the edge — as much of it as a small frame can spare. Where what
 * covers the frame leaves too little, the room gives way in proportion, so
 * that there is always somewhere left to show the Route.
 */
export function roomAround(
  covered: Covered,
  size: { readonly width: number; readonly height: number },
): Covered {
  const within = (before: number, after: number, side: number): [number, number] => {
    const forMark = Math.min(FRAME_PADDING, Math.max(0, side * MARK_ROOM_SHARE));
    const wanted = [before + forMark, after + forMark] as const;
    const most = Math.max(0, side * MOST_ROOM);
    const all = wanted[0] + wanted[1];
    const share = all <= most ? 1 : most / all;
    return [wanted[0] * share, wanted[1] * share];
  };
  const [left, right] = within(covered.left, covered.right, size.width);
  const [top, bottom] = within(covered.top, covered.bottom, size.height);
  return { top, right, bottom, left };
}

/** How far past an edge a mark may be drawn and still count as whole: a renderer places it to a fraction of a point. */
const EDGE_SLACK = 0.5;

/**
 * Whether the whole of a mark is in sight: inside the frame of the map, and
 * clear of what covers it. `centre` is where the mark stands in the frame and
 * `size` how large it is, in points. A mark the edge of the frame cuts, or a
 * sheet stands over, is seen in part only, and the part a finger or a pointer
 * could reach may be smaller than the least target (WCAG 2.2, 2.5.8).
 */
export function wholeInSight(
  centre: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number },
  frameSize: { readonly width: number; readonly height: number },
  covered: Covered,
): boolean {
  const across = size.width / 2;
  const up = size.height / 2;
  return (
    centre.x - across >= covered.left - EDGE_SLACK &&
    centre.x + across <= frameSize.width - covered.right + EDGE_SLACK &&
    centre.y - up >= covered.top - EDGE_SLACK &&
    centre.y + up <= frameSize.height - covered.bottom + EDGE_SLACK
  );
}

export const sameCovered = (a: Covered, b: Covered) =>
  a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

export const sameBounds = (a: MapBounds, b: MapBounds) =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
