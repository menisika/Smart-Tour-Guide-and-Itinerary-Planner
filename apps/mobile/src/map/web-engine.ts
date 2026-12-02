import {
  addProtocol,
  getVersion,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import { Protocol } from 'pmtiles';

import { CLOSEST_ZOOM, FRAME_PADDING, frame } from './camera';
import { WEB_MAP_FILES } from './map-files';
import type { MapStyle } from './map-style';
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

export interface WebMapOptions {
  readonly container: HTMLElement;
  readonly style: MapStyle;
  readonly bounds: MapBounds | null;
  /** What a screen reader calls the map. */
  readonly label: string;
  /** A tap on the map itself, where no mark stands. */
  readonly onPick: (position: MapPosition) => void;
}

/** A mark standing on the map: the element the component draws into, held at a position. */
export interface StandingMark {
  moveTo(position: MapPosition): void;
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

/** One map on a page of the web. */
export class WebMap {
  private readonly map: MapLibreMap;
  /** The style is being read for the first time; a change waits for it. */
  private loading = true;
  private waiting: MapStyle | null = null;

  constructor({ container, style, bounds, label, onPick }: WebMapOptions) {
    prepare();
    this.map = new MapLibreMap({
      container,
      style: this.written(style),
      ...(bounds === null
        ? {}
        : { bounds: corners(frame(bounds)), fitBoundsOptions: { padding: FRAME_PADDING } }),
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

    container.setAttribute(DRAWN_ATTRIBUTE, 'false');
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
    if (this.loading) {
      this.waiting = style;
      return;
    }
    this.map.setStyle(this.written(style));
  }

  show(bounds: MapBounds, glide: boolean): void {
    this.map.fitBounds(corners(frame(bounds)), { padding: FRAME_PADDING, animate: glide });
  }

  setLabel(label: string): void {
    this.map.getCanvas().setAttribute('aria-label', label);
  }

  /** Stands `element` on the map at `position`, centred on it. */
  stand(element: HTMLElement, position: MapPosition): StandingMark {
    const marker = new Marker({ element, anchor: 'center' })
      .setLngLat([position[0], position[1]])
      .addTo(this.map);
    return {
      moveTo: (next) => {
        marker.setLngLat([next[0], next[1]]);
      },
      remove: () => {
        marker.remove();
      },
    };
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

  remove(): void {
    const container = this.map.getContainer();
    maps.delete(container);
    container.removeAttribute(DRAWN_ATTRIBUTE);
    this.map.remove();
  }
}
