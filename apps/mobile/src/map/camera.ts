import type { MapBounds } from './map-view.types';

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
