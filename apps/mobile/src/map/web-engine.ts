import {
  addProtocol,
  getVersion,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import { Protocol } from 'pmtiles';

import { CLOSEST_ZOOM, frame, roomAround, sameCovered, wholeInSight, type Covered } from './camera';
import { WEB_MAP_FILES } from './map-files';
import { BASEMAP_SOURCE, type MapStyle } from './map-style';
import type { MapBounds, MapPosition } from './map-view.types';

/**
 * MapLibre GL JS, and everything that names it. This module is loaded by the
 * browser only, when a map is about to be drawn: `MapView.web.tsx` imports it
 * with `import()` inside an effect, so the server that renders a page never
 * reads it and a page without a map never downloads it.
 */

/** An address of this site, written out in full: MapLibre asks for some files from a worker. */
const onThisSite = (path: string) => `${window.location.origin}${path}`;

let prepared = false;

/** Once for the page: where the worker is, and how an archive in a bucket is read. */
function prepare(): void {
  if (prepared) return;
  prepared = true;
  // The version in the address keeps a browser from running the worker of another release.
  setWorkerUrl(`${onThisSite(WEB_MAP_FILES.worker)}?v=${getVersion()}`);
  // `pmtiles://<address>`: the archive is read by range requests, with no tile server.
  addProtocol('pmtiles', new Protocol().tile);
}

const corners = ([west, south, east, north]: MapBounds): [[number, number], [number, number]] => [
  [west, south],
  [east, north],
];

/** What covers the frame of the map, a number of points for every edge. */
export type MapCovered = Covered;

export interface WebMapOptions {
  readonly container: HTMLElement;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
  /** The parts of the frame that something lies over: what is shown is fitted into the rest. */
  readonly covered: MapCovered;
  /** What a screen reader calls the map. */
  readonly label: string;
  /**
   * A tap on the map itself, where no mark stands — or, while points are
   * picked, Enter or Space on the map: the point at the middle of what is not
   * covered, where the arrow keys have moved the map.
   */
  readonly onPick: (position: MapPosition) => void;
  /** The map took the focus from a keyboard (`true`), or lost it: the component draws the ring. */
  readonly onKeyFocus: (shown: boolean) => void;
  /** How close the map looks, told at the start and whenever it changes: marks are arranged by it. */
  readonly onZoom: (zoom: number) => void;
  /** The camera stopped: where a mark stands in the frame may have changed. */
  readonly onMoved?: () => void;
}

/** A mark standing on the map: the element the component draws into, held at a position. */
export interface StandingMark {
  moveTo(position: MapPosition): void;
  /** Draws the mark so many points to the right of its position and below it; the position is kept. */
  offsetBy(offset: readonly [x: number, y: number]): void;
  remove(): void;
}

/**
 * The maps of the page, each by the element it is drawn in: how a test in a
 * real browser reaches the map a component started.
 */
const maps = new WeakMap<HTMLElement, WebMap>();
export const mapIn = (container: HTMLElement): WebMap | undefined => maps.get(container);

/**
 * Set on the element of a map: `true` once everything asked for is drawn,
 * `false` while tiles are on their way or the camera moves. An end-to-end
 * test waits for it before it looks at the page.
 */
export const DRAWN_ATTRIBUTE = 'data-map-drawn';

/**
 * Set beside it: `true` when the style the map was last given holds a base
 * map — the archive of a city —, `false` while it is the ground alone. A map
 * that has not been told its archive yet is "drawn" too, and draws no street;
 * whoever wants to see streets waits for both to be `true`.
 */
export const BASE_ATTRIBUTE = 'data-map-base';

/**
 * How far the zoom in sight may be from the zoom the marks were arranged for,
 * and their arrangement still hold: half the step the component arranges
 * them at (`MapView.web.tsx`), whose rounding the room between marks allows
 * for (`spread.ts`).
 */
const ARRANGED_WITHIN = 1 / 32;

/** Where a mark stands on the map, and how far from there it is drawn on the screen. */
interface Placed {
  position: MapPosition;
  offset: readonly [x: number, y: number];
}

/** One map on a page of the web. */
export class WebMap {
  private readonly map: MapLibreMap;
  /** The style is being read for the first time; a change waits for it. */
  private loading = true;
  private waiting: MapStyle | null = null;
  /** What the map was last asked to show: it is shown again whenever the frame or what covers it changes. */
  private showing: MapBounds | null;
  private covered: MapCovered;
  /** The size of the frame the map was last drawn for, in points. */
  private size: { width: number; height: number };
  private readonly watcher: ResizeObserver;
  /** The marks standing on the map, each by its element: where it stands, and how far it is drawn from there. */
  private readonly marks = new Map<HTMLElement, Placed>();
  /** Watches the marks: one that grows or shrinks may come to be cut by an edge, or no longer be. */
  private readonly measurer: ResizeObserver;
  /** Points are picked from the map now: Enter and Space are the map's. */
  private picking = false;
  /** The camera is moving: the marks stand where the arrangement of another zoom put them. */
  private moving = false;
  /** The zoom the marks are arranged for (`arrangedFor`); `null` until they are. */
  private arrangedAt: number | null = null;

  constructor({
    container,
    style,
    bounds,
    covered,
    label,
    onPick,
    onKeyFocus,
    onZoom,
    onMoved,
  }: WebMapOptions) {
    prepare();
    this.showing = bounds;
    this.covered = covered;
    this.size = { width: container.clientWidth, height: container.clientHeight };
    this.map = new MapLibreMap({
      container,
      style: this.written(style),
      ...(bounds === null
        ? {}
        : { bounds: corners(frame(bounds)), fitBoundsOptions: { padding: this.room() } }),
      // The frame is watched here, so that what is shown is fitted to it again.
      trackResize: false,
      maxZoom: CLOSEST_ZOOM,
      // The plan is seen from above, north up.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      // The component credits the data itself, where it cannot fold away.
      attributionControl: false,
      locale: { 'Map.Title': label },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    maps.set(container, this);

    this.given(style);
    for (const busy of ['dataloading', 'movestart'] as const) {
      this.map.on(busy, () => {
        container.setAttribute(DRAWN_ATTRIBUTE, 'false');
      });
    }
    this.map.on('idle', () => {
      container.setAttribute(DRAWN_ATTRIBUTE, 'true');
    });

    this.map.once('style.load', () => {
      this.loading = false;
      if (this.waiting !== null) this.setStyle(this.waiting);
      this.waiting = null;
    });
    this.map.on('click', (event) => {
      // A press on a mark is the mark's own; only the map itself is picked from.
      if (event.originalEvent.target !== this.map.getCanvas()) return;
      onPick([event.lngLat.lng, event.lngLat.lat]);
    });
    this.listenToKeys(onPick, onKeyFocus);

    this.map.on('zoom', () => {
      onZoom(this.map.getZoom());
    });
    onZoom(this.map.getZoom());
    // While the camera moves, no mark is reached: the marks are arranged for
    // the zoom it left, and stand on one another or under what covers the
    // map until they are arranged for the zoom it comes to.
    this.map.on('movestart', () => {
      this.moving = true;
      this.reachAll();
    });
    // Once the camera stops, and once what it shows is drawn.
    for (const settled of ['moveend', 'idle'] as const) {
      this.map.on(settled, () => {
        if (settled === 'moveend') this.moving = false;
        this.reachAll();
      });
    }
    // A map started at what it shows has not moved to it: it tells so once it is loaded.
    for (const moved of ['load', 'moveend'] as const) {
      this.map.on(moved, () => {
        onMoved?.();
      });
    }
    this.measurer = new ResizeObserver((entries) => {
      for (const entry of entries) this.reach(entry.target as HTMLElement);
    });

    // A screen changes the size of the map — a form gives way to the map, a
    // sheet comes up. MapLibre would keep its centre and its zoom, and what
    // the screen asked to see would no longer be in the frame; so the map is
    // drawn for the new frame and what is shown is fitted to it again. The
    // first report is the size the map already has, unless the page was laid
    // out anew while the map was being made, which is then caught here too.
    this.watcher = new ResizeObserver(() => {
      const size = { width: container.clientWidth, height: container.clientHeight };
      if (size.width === this.size.width && size.height === this.size.height) return;
      this.size = size;
      this.map.resize();
      this.fit(false);
      this.reachAll();
    });
    this.watcher.observe(container);
  }

  /**
   * The keyboard's way to the map. The arrow keys move it and + and − zoom it
   * (MapLibre's own keys); while points are picked, Enter and Space put the
   * point at the middle of what is not covered. The ring of the browser is
   * not drawn: the component draws the one of the design system.
   */
  private listenToKeys(
    onPick: WebMapOptions['onPick'],
    onKeyFocus: WebMapOptions['onKeyFocus'],
  ): void {
    const canvas = this.map.getCanvas();
    canvas.style.outline = 'none';
    const fromKeys = () => {
      try {
        return canvas.matches(':focus-visible');
      } catch {
        // An engine that does not know the selector cannot tell: the ring is shown.
        return true;
      }
    };
    canvas.addEventListener('focus', () => {
      onKeyFocus(fromKeys());
    });
    canvas.addEventListener('blur', () => {
      onKeyFocus(false);
    });
    canvas.addEventListener('keydown', (event) => {
      // A key after a press of the mouse: the person now uses the keyboard.
      onKeyFocus(true);
      if (!this.picking || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      onPick(this.middle());
    });
  }

  /**
   * Whether Enter and Space pick a point, and what a screen reader is told
   * about the keys that do it: `null` while no point is picked. A press picks
   * one whenever the screen takes it.
   */
  setPicking(keys: string | null): void {
    this.picking = keys !== null;
    const canvas = this.map.getCanvas();
    if (keys === null) canvas.removeAttribute('aria-description');
    else canvas.setAttribute('aria-description', keys);
  }

  /** The point at the middle of what is not covered: where a key puts a point, and the mark shows it. */
  middle(): MapPosition {
    const { top, right, bottom, left } = this.covered;
    const { width, height } = this.size;
    const { lng, lat } = this.map.unproject([
      left + Math.max(0, width - left - right) / 2,
      top + Math.max(0, height - top - bottom) / 2,
    ]);
    return [lng, lat];
  }

  /** The room around what is shown, in the frame as it is now. */
  private room(): MapCovered {
    return roomAround(this.covered, this.size);
  }

  /** Fits the camera to what the map was last asked to show. */
  private fit(glide: boolean): void {
    if (this.showing === null) return;
    this.map.fitBounds(corners(frame(this.showing)), { padding: this.room(), animate: glide });
  }

  /** The style as MapLibre GL JS takes it, with the glyphs at their full address. */
  private written(style: MapStyle): StyleSpecification {
    return { ...style, glyphs: onThisSite(style.glyphs) } as unknown as StyleSpecification;
  }

  /**
   * Draws with another style. MapLibre compares it with the one in use and
   * changes what differs — the data of the Route, the language of the names,
   * the colours of a theme — without loading the base map again.
   */
  setStyle(style: MapStyle): void {
    this.given(style);
    if (this.loading) {
      this.waiting = style;
      return;
    }
    this.map.setStyle(this.written(style));
    // A style that changes nothing on the screen draws no frame; one is asked
    // for, so that the map says it is drawn again either way.
    this.map.triggerRepaint();
  }

  /**
   * Says on the element what the map has just been given to draw: whether it
   * holds a base map, and that it is not drawn yet. The map says "drawn"
   * itself, once everything the style asks for is on the screen.
   */
  private given(style: MapStyle): void {
    const container = this.map.getContainer();
    container.setAttribute(BASE_ATTRIBUTE, String(BASEMAP_SOURCE in style.sources));
    container.setAttribute(DRAWN_ATTRIBUTE, 'false');
  }

  show(bounds: MapBounds, glide: boolean): void {
    this.showing = bounds;
    this.fit(glide);
  }

  /** Says which parts of the frame are covered now; what is shown is fitted into the rest. */
  setCovered(covered: MapCovered, glide: boolean): void {
    if (sameCovered(covered, this.covered)) return;
    this.covered = covered;
    this.fit(glide);
    this.reachAll();
  }

  /**
   * Says which zoom the marks now stand arranged for — apart from one another
   * as far as a target needs (`spread.ts`) —, once they stand where that
   * arrangement puts them. A mark is reached only while the zoom in sight is
   * that one.
   */
  arrangedFor(zoom: number | null): void {
    this.arrangedAt = zoom;
    this.reachAll();
  }

  setLabel(label: string): void {
    this.map.getCanvas().setAttribute('aria-label', label);
  }

  /**
   * Stands `element` on the map at `position`, centred on it. While the whole
   * of it is not in sight — the edge of the frame cuts it, what the screen
   * says covers the map stands over it, or a control of the page floats over
   * it — it is seen but not reached: no finger, pointer, keyboard or screen
   * reader gets to it (`inert`), and a press there goes to what is over it,
   * or to the map. It is reached again once the map shows it whole. It is
   * judged when the camera stops and when the map is drawn, not on every
   * frame of a glide.
   */
  stand(element: HTMLElement, position: MapPosition): StandingMark {
    const marker = new Marker({ element, anchor: 'center' })
      .setLngLat([position[0], position[1]])
      .addTo(this.map);
    const placed: Placed = { position, offset: [0, 0] };
    this.marks.set(element, placed);
    this.measurer.observe(element);
    this.reach(element);
    return {
      moveTo: (next) => {
        placed.position = next;
        marker.setLngLat([next[0], next[1]]);
        this.reach(element);
      },
      offsetBy: ([x, y]) => {
        placed.offset = [x, y];
        marker.setOffset([x, y]);
        this.reach(element);
      },
      remove: () => {
        this.marks.delete(element);
        this.measurer.unobserve(element);
        element.inert = false;
        marker.remove();
      },
    };
  }

  /**
   * Lets a mark be reached when the whole of it is in sight and the camera
   * stands where the marks were arranged for, and keeps it out of reach when not.
   */
  private reach(element: HTMLElement): void {
    const placed = this.marks.get(element);
    if (placed === undefined) return;
    const point = this.map.project([placed.position[0], placed.position[1]]);
    const whole =
      this.arranged() &&
      wholeInSight(
        { x: point.x + placed.offset[0], y: point.y + placed.offset[1] },
        { width: element.offsetWidth, height: element.offsetHeight },
        this.size,
        this.covered,
      ) &&
      this.nothingOver(element);
    if (element.inert === whole) element.inert = !whole;
  }

  /**
   * Whether no part of the page outside the map stands over `element`: at
   * its corners, the middles of its sides and its middle, what a press would
   * reach first, the map's own drawing and marks left aside, is the map
   * itself or what holds it.
   */
  private nothingOver(element: HTMLElement): boolean {
    const container = this.map.getContainer();
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return true;
    // A point inside each edge, so that a neighbour touching it is not taken for one over it.
    const xs = [box.left + 1, box.left + box.width / 2, box.right - 1];
    const ys = [box.top + 1, box.top + box.height / 2, box.bottom - 1];
    return xs.every((x) =>
      ys.every((y) => {
        const first = document
          .elementsFromPoint(x, y)
          .find((found) => found === container || !container.contains(found));
        return first?.contains(container) === true;
      }),
    );
  }

  /** Whether the marks stand as their arrangement for the zoom in sight puts them. */
  private arranged(): boolean {
    return (
      !this.moving &&
      this.arrangedAt !== null &&
      Math.abs(this.map.getZoom() - this.arrangedAt) <= ARRANGED_WITHIN + 1e-9
    );
  }

  private reachAll(): void {
    for (const element of this.marks.keys()) this.reach(element);
  }

  /**
   * Resolves when everything asked for is drawn: the style, the tiles in view
   * and their names. For a test, which then reads what the map shows.
   */
  async settled(): Promise<void> {
    while (!this.map.loaded() || this.map.isMoving()) {
      await this.map.once('idle');
    }
  }

  /** The features drawn in view by the layers named. For a test. */
  drawn(layers: readonly string[]): readonly { readonly properties: Record<string, unknown> }[] {
    const present = layers.filter((layer) => this.map.getLayer(layer) !== undefined);
    return this.map.queryRenderedFeatures({ layers: present });
  }

  /**
   * The words a layer has written in view, as the renderer worked them out
   * for each feature — not as the data or the style would lead one to expect.
   * For a test.
   */
  names(layer: string): readonly string[] {
    if (this.map.getLayer(layer) === undefined) return [];
    return this.map.queryRenderedFeatures({ layers: [layer] }).map((feature) => {
      // MapLibre hands the layer back with its layout worked out for the feature.
      const layout = feature.layer.layout as Record<string, unknown> | undefined;
      const text = layout?.['text-field'];
      if (typeof text === 'string') return text;
      const sections = (text as { sections?: readonly { text: string }[] } | undefined)?.sections;
      return sections?.map((section) => section.text).join('') ?? '';
    });
  }

  /** What the camera shows: west, south, east, north. For a test. */
  view(): MapBounds {
    const bounds = this.map.getBounds();
    return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
  }

  /**
   * How far a position stands from each edge of the part of the frame in
   * sight — the frame, less what covers it —, in points; negative past an
   * edge. A name written beside a mark keeps inside it.
   */
  roomAt(position: MapPosition): Covered {
    const point = this.map.project([position[0], position[1]]);
    return {
      top: point.y - this.covered.top,
      right: this.size.width - this.covered.right - point.x,
      bottom: this.size.height - this.covered.bottom - point.y,
      left: point.x - this.covered.left,
    };
  }

  /** Where a position lies in the frame, in points from its top-left corner. For a test. */
  placeOf(position: MapPosition): { readonly x: number; readonly y: number } {
    const point = this.map.project([position[0], position[1]]);
    return { x: point.x, y: point.y };
  }

  remove(): void {
    this.watcher.disconnect();
    this.measurer.disconnect();
    this.marks.clear();
    const container = this.map.getContainer();
    maps.delete(container);
    container.removeAttribute(DRAWN_ATTRIBUTE);
    container.removeAttribute(BASE_ATTRIBUTE);
    this.map.remove();
  }
}
