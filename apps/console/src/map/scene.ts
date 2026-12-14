import type { Boundary, GeoPoint } from '@promenade/contracts';

/** The tools of the map of a Place: looking, drawing its boundary, placing its points. */
export type MapTool =
  'look' | 'boundary' | 'edit-boundary' | 'entrance' | 'point' | 'car' | 'bicycle';

/** A tool that puts one point where the person clicks, or presses Enter. */
export const POINT_TOOLS: readonly MapTool[] = ['entrance', 'point', 'car', 'bicycle'];

/** A numbered mark: a nested Place, a record of a merge. */
export interface MapMark {
  readonly id: string;
  readonly at: GeoPoint;
  readonly label: string;
  readonly is?: 'chosen' | 'off' | 'warn';
}

/** What the map draws over its ground. */
export interface MapScene {
  /** The Place itself. */
  readonly place?: GeoPoint | null;
  readonly boundary?: Boundary | null;
  readonly entrances?: readonly GeoPoint[];
  /** The circle in which a Story starts, in metres around the Place. */
  readonly radiusMeters?: number | null;
  readonly parking?: readonly GeoPoint[];
  readonly marks?: readonly MapMark[];
  /** Many Places as dots: the list on the map, each with the name it shows on hover and on focus. */
  readonly dots?: readonly MapDot[];
}

/** A Place as a dot of the map of a list. */
export interface MapDot {
  readonly id: string;
  readonly at: GeoPoint;
  readonly name: string;
}

/**
 * The name of the dot the pointer is over, or the one nearest the middle of
 * a map that has the focus of the keyboard: where it stands on the map, in
 * pixels from its top left corner, and how big the map is.
 */
export interface MapTip {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly by: 'pointer' | 'keyboard';
}
