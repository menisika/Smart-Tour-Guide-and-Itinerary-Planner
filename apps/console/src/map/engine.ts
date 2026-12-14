import 'maplibre-gl/dist/maplibre-gl.css';

// The half of MapLibre GL JS that runs in a worker, served beside the bundle by Vite.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import type { Boundary, GeoPoint } from '@promenade/contracts';
import {
  addProtocol,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
} from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import {
  type GeoJSONStoreFeatures,
  type HexColor,
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';

import { type MapScene, type MapTip, type MapTool, POINT_TOOLS } from './scene.ts';
import { consoleStyle } from './style.ts';

/**
 * MapLibre GL JS and terra-draw, and everything that names them. Loaded by
 * `ConsoleMap.tsx` with `import()` once a map is on the page, so that the
 * rest of the console, its components page and its tests never load a
 * renderer.
 */

let prepared = false;

/** Once for the page: an archive in a bucket is read by range requests (ADR-0008, point 3). */
function prepare(): void {
  if (prepared) return;
  prepared = true;
  setWorkerUrl(new URL(workerUrl, window.location.origin).href);
  addProtocol('pmtiles', new Protocol().tile);
}

const SCENE = 'console-scene';

/** The colours of a token, as the page has them: the map takes its colours from the design too. */
function token(element: HTMLElement, name: string): string {
  return getComputedStyle(element).getPropertyValue(name).trim();
}

const hex = (value: string): HexColor | undefined =>
  /^#[0-9a-fA-F]{6}$/.test(value) ? (value as HexColor) : undefined;

/** A circle of `meters` around a point, as a ring of positions. */
function circle(center: GeoPoint, meters: number): [number, number][] {
  const ring: [number, number][] = [];
  const latitudeStep = meters / 111_320;
  const longitudeStep = meters / (111_320 * Math.cos((center.latitude * Math.PI) / 180));
  for (let step = 0; step <= 64; step += 1) {
    const angle = (step / 64) * 2 * Math.PI;
    ring.push([
      center.longitude + longitudeStep * Math.cos(angle),
      center.latitude + latitudeStep * Math.sin(angle),
    ]);
  }
  return ring;
}

/** The features of the scene that MapLibre draws itself. */
function sceneFeatures(scene: MapScene): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (scene.boundary != null) {
    features.push({
      type: 'Feature',
      properties: { part: 'boundary' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: scene.boundary.coordinates.map((polygon) =>
          polygon.map((ring) => ring.map(([x, y]) => [x, y])),
        ),
      },
    });
  }
  if (scene.place != null && scene.radiusMeters != null) {
    features.push({
      type: 'Feature',
      properties: { part: 'radius' },
      geometry: { type: 'LineString', coordinates: circle(scene.place, scene.radiusMeters) },
    });
  }
  for (const point of scene.parking ?? []) {
    features.push({
      type: 'Feature',
      properties: { part: 'parking' },
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
    });
  }
  if (scene.place != null) {
    features.push({
      type: 'Feature',
      properties: { part: 'place' },
      geometry: { type: 'Point', coordinates: [scene.place.longitude, scene.place.latitude] },
    });
  }
  for (const dot of scene.dots ?? []) {
    features.push({
      type: 'Feature',
      properties: { part: 'dot', id: dot.id, name: dot.name },
      geometry: { type: 'Point', coordinates: [dot.at.longitude, dot.at.latitude] },
    });
  }
  return { type: 'FeatureCollection', features };
}

export interface MapEvents {
  readonly point: (tool: MapTool, point: GeoPoint) => void;
  readonly boundary: (boundary: Boundary) => void;
  readonly refused: () => void;
  readonly cancel: () => void;
  readonly choose: (id: string) => void;
  readonly drawn: () => void;
  /** The name of a dot to show, or none: on hover, and on the focus of the keyboard. */
  readonly tip: (tip: MapTip | null) => void;
}

/** How far from the middle of the map, in pixels, the keyboard finds a dot. */
const KEYBOARD_REACH = 48;

/** The polygons of a boundary, each a feature of terra-draw, which keeps no MultiPolygon. */
function polygonsOf(boundary: Boundary): GeoJSONStoreFeatures[] {
  return boundary.coordinates.map((rings, index) => ({
    id: `boundary-${String(index)}`,
    type: 'Feature',
    properties: { mode: 'polygon' },
    geometry: { type: 'Polygon', coordinates: rings.map((ring) => ring.map(([x, y]) => [x, y])) },
  })) as unknown as GeoJSONStoreFeatures[];
}

/** The polygons terra-draw holds, joined back into the one boundary of the Place. */
function boundaryOf(features: readonly GeoJSONStoreFeatures[]): Boundary | null {
  const polygons = features
    .filter((feature) => feature.geometry.type === 'Polygon')
    .map((feature) => feature.geometry.coordinates as [number, number][][]);
  return polygons.length === 0 ? null : { type: 'MultiPolygon', coordinates: polygons };
}

export async function startMap(options: {
  readonly container: HTMLElement;
  readonly archiveUrl: string | null;
  readonly language: string;
  readonly scheme: 'light' | 'dark';
  readonly frame: readonly GeoPoint[];
  readonly events: MapEvents;
}) {
  prepare();
  const { container, events } = options;
  const map = new MapLibreMap({
    container,
    style: consoleStyle({
      scheme: options.scheme,
      archiveUrl: options.archiveUrl,
      language: options.language,
      origin: window.location.origin,
    }),
    // The pane of the map states the attribution of the city's map itself (ADR-0008, point 6).
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    keyboard: true,
  });
  map.touchZoomRotate.disableRotation();

  const bounds = new LngLatBounds();
  for (const point of options.frame) bounds.extend([point.longitude, point.latitude]);
  // Room around what the frame holds: a step of the spacing of the design.
  const room = Number.parseInt(token(container, '--space-40'), 10) || 0;
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: room, maxZoom: 18, duration: 0 });

  await new Promise<void>((resolve, reject) => {
    map.once('load', () => {
      resolve();
    });
    map.once('error', (event) => {
      if (!map.loaded())
        reject(event.error instanceof Error ? event.error : new Error('The map did not load.'));
    });
  });

  // A page left while its map loaded: nothing is drawn on a map no longer on it.
  if (!container.isConnected) {
    map.remove();
    throw new Error('The map was taken off the page before it loaded.');
  }

  const accent = token(container, '--accent');
  const ink = token(container, '--ink');
  const surface = token(container, '--surface');
  const warn = token(container, '--warn');
  map.addSource(SCENE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: `${SCENE}-area`,
    type: 'fill',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'boundary'],
    paint: { 'fill-color': accent, 'fill-opacity': 0.28 },
  });
  map.addLayer({
    id: `${SCENE}-edge`,
    type: 'line',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'boundary'],
    paint: { 'line-color': accent, 'line-width': 2.5 },
  });
  map.addLayer({
    id: `${SCENE}-radius`,
    type: 'line',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'radius'],
    paint: { 'line-color': ink, 'line-width': 1.5, 'line-dasharray': [2, 2] },
  });
  map.addLayer({
    id: `${SCENE}-dots`,
    type: 'circle',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'dot'],
    paint: {
      'circle-radius': 6,
      'circle-color': accent,
      'circle-stroke-color': surface,
      'circle-stroke-width': 1.5,
    },
  });
  // The dot the keyboard is on: a ring in the colour of focus, as every focus of the console has.
  map.addLayer({
    id: `${SCENE}-dot-focus`,
    type: 'circle',
    source: SCENE,
    filter: ['==', ['get', 'id'], ''],
    paint: {
      'circle-radius': 10,
      'circle-color': surface,
      'circle-opacity': 0,
      'circle-stroke-color': token(container, '--focus'),
      'circle-stroke-width': 3,
    },
  });
  map.addLayer({
    id: `${SCENE}-parking`,
    type: 'circle',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'parking'],
    paint: {
      'circle-radius': 7,
      'circle-color': surface,
      'circle-stroke-color': ink,
      'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: `${SCENE}-place`,
    type: 'circle',
    source: SCENE,
    filter: ['==', ['get', 'part'], 'place'],
    paint: {
      'circle-radius': 8,
      'circle-color': accent,
      'circle-stroke-color': ink,
      'circle-stroke-width': 2,
    },
  });
  map.on('click', `${SCENE}-dots`, (event) => {
    const id: unknown = event.features?.[0]?.properties['id'];
    if (typeof id === 'string') events.choose(id);
  });
  map.on('mouseenter', `${SCENE}-dots`, () => {
    map.getCanvas().style.cursor = 'pointer';
  });

  // The name of a dot: over the dot the pointer is on, and over the one nearest the middle of a
  // map the keyboard has reached — whose Enter opens it.
  let keyboardDot: MapTip | null = null;
  const tipOf = (feature: GeoJSON.Feature, by: MapTip['by']): MapTip | null => {
    const id: unknown = feature.properties?.['id'];
    const name: unknown = feature.properties?.['name'];
    if (typeof id !== 'string' || typeof name !== 'string' || feature.geometry.type !== 'Point') {
      return null;
    }
    const [longitude = 0, latitude = 0] = feature.geometry.coordinates;
    const at = map.project([longitude, latitude]);
    return {
      id,
      name,
      x: at.x,
      y: at.y,
      width: container.clientWidth,
      height: container.clientHeight,
      by,
    };
  };
  const findByKeyboard = (): void => {
    const middle = map.project(map.getCenter());
    let nearest: { tip: MapTip; distance: number } | null = null;
    for (const feature of map.queryRenderedFeatures(
      [
        [middle.x - KEYBOARD_REACH, middle.y - KEYBOARD_REACH],
        [middle.x + KEYBOARD_REACH, middle.y + KEYBOARD_REACH],
      ],
      { layers: [`${SCENE}-dots`] },
    )) {
      const found = tipOf(feature, 'keyboard');
      if (found === null) continue;
      const distance = Math.hypot(found.x - middle.x, found.y - middle.y);
      if (nearest === null || distance < nearest.distance) nearest = { tip: found, distance };
    }
    keyboardDot = nearest?.tip ?? null;
    map.setFilter(`${SCENE}-dot-focus`, ['==', ['get', 'id'], keyboardDot?.id ?? '']);
    events.tip(keyboardDot);
  };
  let keyboard = false;
  map.on('mousemove', `${SCENE}-dots`, (event) => {
    const feature = event.features?.[0];
    const found = feature === undefined ? null : tipOf(feature, 'pointer');
    if (found !== null) events.tip(found);
  });
  map.on('mouseleave', `${SCENE}-dots`, () => {
    map.getCanvas().style.cursor = '';
    events.tip(keyboard ? keyboardDot : null);
  });
  container.addEventListener('focus', () => {
    // A click focuses the map too; only the keyboard's focus looks for a dot.
    if (!container.matches(':focus-visible')) return;
    keyboard = true;
    findByKeyboard();
  });
  container.addEventListener('blur', () => {
    keyboard = false;
    keyboardDot = null;
    map.setFilter(`${SCENE}-dot-focus`, ['==', ['get', 'id'], '']);
    events.tip(null);
  });
  map.on('move', () => {
    if (keyboard) findByKeyboard();
    else events.tip(null);
  });
  // A map made again while the keyboard is on it — the theme changed — goes on where it was.
  if (container.matches(':focus-visible')) keyboard = true;

  const hexAccent = hex(accent);
  const hexWarn = hex(warn);
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode({
        snapping: { toCoordinate: true, toLine: true },
        validation: (feature, context) => {
          const update: string = context.updateType;
          return update === 'finish' || update === 'commit'
            ? ValidateNotSelfIntersecting(feature)
            : { valid: true };
        },
        styles: {
          ...(hexAccent === undefined ? {} : { fillColor: hexAccent, outlineColor: hexAccent }),
          ...(hexWarn === undefined ? {} : { closingPointColor: hexWarn }),
        },
      }),
      new TerraDrawSelectMode({
        flags: {
          polygon: {
            feature: {
              coordinates: {
                draggable: true,
                midpoints: { draggable: true },
                deletable: true,
              },
              validation: (feature) => ValidateNotSelfIntersecting(feature),
            },
          },
        },
      }),
    ],
  });
  draw.start();

  let tool: MapTool = 'look';
  const marks: Marker[] = [];

  draw.on('finish', (_id, context) => {
    const boundary = boundaryOf(draw.getSnapshot());
    if (boundary === null) return;
    if (context.action === 'draw' || tool === 'edit-boundary') events.boundary(boundary);
  });

  map.on('click', (event) => {
    if (!POINT_TOOLS.includes(tool)) return;
    events.point(tool, { latitude: event.lngLat.lat, longitude: event.lngLat.lng });
  });
  container.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && tool !== 'look') {
      events.cancel();
    } else if (event.key === 'Enter' && tool === 'look' && keyboardDot !== null) {
      events.choose(keyboardDot.id);
    } else if (event.key === 'Enter' && POINT_TOOLS.includes(tool)) {
      const center = map.getCenter();
      events.point(tool, { latitude: center.lat, longitude: center.lng });
    }
  });
  map.once('idle', () => {
    events.drawn();
    if (keyboard) findByKeyboard();
  });

  return {
    show(scene: MapScene): void {
      void map
        .getSource<GeoJSONSource>(SCENE)
        ?.setData(sceneFeatures(scene))
        .then(() => {
          if (keyboard) findByKeyboard();
        });
      for (const mark of marks.splice(0)) mark.remove();
      for (const entrance of scene.entrances ?? []) {
        const element = document.createElement('i');
        element.className = 'cs-live-entrance';
        element.setAttribute('aria-hidden', 'true');
        marks.push(
          new Marker({ element }).setLngLat([entrance.longitude, entrance.latitude]).addTo(map),
        );
      }
      for (const mark of scene.marks ?? []) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = `cs-live-mark${mark.is === undefined ? '' : ` is-${mark.is}`}`;
        element.textContent = mark.label;
        element.tabIndex = -1;
        element.setAttribute('aria-hidden', 'true');
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          events.choose(mark.id);
        });
        marks.push(
          new Marker({ element }).setLngLat([mark.at.longitude, mark.at.latitude]).addTo(map),
        );
      }
    },
    use(next: MapTool, boundary: Boundary | null): void {
      tool = next;
      draw.clear();
      if (next === 'boundary') {
        draw.setMode('polygon');
      } else if (next === 'edit-boundary' && boundary !== null) {
        const added = draw.addFeatures(polygonsOf(boundary));
        if (added.some((result) => !result.valid)) events.refused();
        draw.setMode('select');
        const first = added.find((result) => result.valid);
        if (first !== undefined) draw.selectFeature(first.id as string);
      } else {
        draw.setMode('static');
      }
      map.getCanvas().style.cursor =
        POINT_TOOLS.includes(next) || next === 'boundary' ? 'crosshair' : '';
    },
    zoom(by: 1 | -1): void {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      map.zoomTo(map.getZoom() + by, { duration: still ? 0 : 200 });
    },
    remove(): void {
      draw.stop();
      map.remove();
    },
  };
}
