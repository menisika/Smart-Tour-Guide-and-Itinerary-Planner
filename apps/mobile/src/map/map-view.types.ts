import type { LocaleCode } from '@promenade/contracts';

import type { IconName } from '../ui/icons.generated';

/**
 * The interface of the one map component of the application (ADR-0008,
 * point 7; S1.1-09): what a screen gives the map and what the map tells it.
 * The phone renders it with MapLibre Native and the web with MapLibre GL JS;
 * a screen sees neither.
 *
 * A position is `[longitude, latitude]` in degrees — the order of GeoJSON, in
 * which the API answers a walking line and a map draws one.
 */
export type MapPosition = readonly [longitude: number, latitude: number];

/** West, south, east, north, in degrees: what the map shows when nothing else says. */
export type MapBounds = readonly [west: number, south: number, east: number, north: number];

/**
 * The base map of a city: the address of its archive in the public bucket,
 * read by range requests with no tile server, and the attribution that stays
 * visible on the map at all times (`NFR-19`). It is the answer of
 * `GET /api/cities/:cityId/map`.
 */
export interface MapSource {
  readonly archiveUrl: string;
  readonly attribution: string;
}

/**
 * - `next` — a stop still ahead, and every stop of a Route that is only offered;
 * - `current` — the one being visited;
 * - `done` — one behind;
 * - `skipped` — one taken out.
 */
export type MapStopState = 'next' | 'current' | 'done' | 'skipped';

/**
 * A city or an area of it, as the polygons of its boundary: each an outer
 * ring and its holes, as GeoJSON writes a MultiPolygon.
 */
export type MapArea = readonly (readonly (readonly MapPosition[])[])[];

/** A stop of a Route on the map: a numbered mark on the line. */
export interface MapStop {
  /** The Place of the stop, or the Break option: what `onStopPress` names. */
  readonly id: string;
  /** Its number on the Route, from 1. */
  readonly order: number;
  readonly position: MapPosition;
  readonly kind: 'place' | 'break';
  readonly state?: MapStopState;
  /** What a screen reader says for the mark: the name of the Place. */
  readonly label: string;
  /**
   * A Place beside the Route that is no stop of it — one of `choices`: its
   * mark carries this sign in place of a number, so that it is never read as
   * a stop; `current` is the one chosen.
   */
  readonly sign?: IconName;
}

/** A Route on the map: its stops in order, and the walking line of each leg (`RTE-19`). */
export interface MapRoute {
  readonly id: string;
  /** One line per leg, in the order of the legs. */
  readonly legLines: readonly (readonly MapPosition[])[];
  /**
   * What is written on the line of each leg of the Route being looked at — its
   * walking time, "7 min" —, in the order of the legs; `null` where nothing is.
   */
  readonly legLabels?: readonly (string | null)[];
  readonly stops: readonly MapStop[];
  /**
   * - `chosen` — the Route being looked at, drawn in full;
   * - `other` — an option offered beside it, drawn faint;
   * - `choices` — Places beside the Route that can be chosen, with no line:
   *   each mark carries its `sign` in place of a number and takes a press.
   */
  readonly emphasis: 'chosen' | 'other' | 'choices';
}

/**
 * The parts of the frame of the map that something lies over — a sheet over
 * the bottom, a bar over the top —, in points from each edge.
 */
export interface MapPadding {
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly left?: number;
}

export interface MapViewProps {
  /** The base map, or `null` while its address is not known: the map then shows its ground only. */
  readonly source: MapSource | null;
  /** Labels are in this language where the map data has the name, and local otherwise (`I18N-2`). */
  readonly language: LocaleCode;
  /** What to show at first, and again whenever it changes: the city, or a Route. */
  readonly bounds: MapBounds | null;
  readonly routes?: readonly MapRoute[];
  /**
   * What covers the map: what it is asked to show is fitted into the part of
   * the frame that is left, and the attribution stands above the covered
   * bottom, where it stays in sight (`NFR-19`).
   */
  readonly padding?: MapPadding;
  /**
   * The city a point is being picked in, or an end lies outside of: its edge
   * is drawn and what lies outside it is dimmed, so that where a point can be
   * picked is there to see.
   */
  readonly area?: MapArea | null;
  /** The start and the finish of a request or of a Route, when they are set. */
  readonly start?: MapPosition | null;
  readonly finish?: MapPosition | null;
  /**
   * The person's position, for the dot on the map. It never leaves the device
   * through the map: the component sends it nowhere (invariant 8 of §3.6).
   */
  readonly me?: MapPosition | null;
  /** A point the person picked on the map, by a tap where no stop is. */
  readonly onPick?: (position: MapPosition) => void;
  /**
   * While a point is picked, how a keyboard puts it: on the web the map then
   * shows a mark at its middle with these words, and Enter puts the point
   * there. A phone picks by touch alone.
   */
  readonly pickKeys?: string;
  readonly onStopPress?: (routeId: string, stopId: string) => void;
  /** What a screen reader calls the map on this screen. */
  readonly accessibilityLabel: string;
}
