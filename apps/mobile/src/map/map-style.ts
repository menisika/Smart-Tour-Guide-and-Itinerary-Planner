import type { RouteCollection } from './route-data';

/**
 * The style the map is drawn with: the approved style of a theme, told three
 * things — where the tiles are, where the glyphs are, and which language the
 * names are in (design/system/README.md, "The map component rewrites three
 * things in a style") — and given the Route to draw. It is the same on the
 * phone and on the web; `phoneStyle` only lays it out the way the phone's
 * component takes it.
 *
 * Everything here is data in, data out: no renderer is named.
 */

/** A layer of a MapLibre style, as far as the map component reads one. */
export interface MapStyleLayer {
  readonly id: string;
  readonly type: string;
  readonly source?: string;
  readonly 'source-layer'?: string;
  readonly minzoom?: number;
  readonly maxzoom?: number;
  readonly filter?: unknown;
  readonly layout?: Readonly<Record<string, unknown>>;
  readonly paint?: Readonly<Record<string, unknown>>;
}

/** A MapLibre style, version 8, with what the design system writes into its metadata. */
export interface MapStyle {
  readonly version: 8;
  readonly name?: string;
  readonly metadata: Readonly<Record<string, unknown>> & {
    /** The layers whose text is a name of the map data, and so has a language. */
    readonly 'promenade:name-layers': readonly string[];
  };
  readonly glyphs: string;
  readonly sources: Readonly<Record<string, unknown>>;
  readonly light?: unknown;
  readonly layers: readonly MapStyleLayer[];
}

/** The source of the base map in the approved styles: the tiles of the city. */
export const BASEMAP_SOURCE = 'basemap';
/** The source of what the product draws over the base map: the Route. */
export const ROUTE_SOURCE = 'route';

/** The layer of the Route's line in the approved styles; the line of another option is drawn like it. */
const LINE_LAYER = 'line';
/** The first layer of the Route's lines: another option lies beneath all of them. */
const FIRST_LINE_LAYER = 'line-walked';
/** The line of an option that is offered beside the one being looked at. */
export const OTHER_LINE_LAYER = 'line-other';
/** How much of the line's colour another option keeps. */
const OTHER_LINE_OPACITY = 0.38;

export interface StyleGiven {
  /** The address of the city's archive in the public bucket, or `null` while it is not known. */
  readonly archiveUrl: string | null;
  /** Where the glyph ranges are, with `{fontstack}` and `{range}` in it. */
  readonly glyphs: string;
  /** The language of the names: the person's. */
  readonly language: string;
  readonly route: RouteCollection;
}

/**
 * The name of a thing on the map in the person's language where the map data
 * has it, and its local name otherwise (`I18N-2`; ADR-0008, point 5).
 */
export function nameIn(language: string): unknown {
  return ['coalesce', ['get', `name:${language}`], ['get', 'name']];
}

/**
 * An archive in the public bucket as a MapLibre source: the `pmtiles`
 * protocol reads it by range requests, with no tile server (ADR-0008,
 * point 3) — MapLibre Native by itself, MapLibre GL JS through the reader of
 * the `pmtiles` package.
 */
export function archiveSource(archiveUrl: string): string {
  return `pmtiles://${archiveUrl}`;
}

/** The line of another option: the Route's own line, faint. */
function otherLine(layers: readonly MapStyleLayer[]): MapStyleLayer | undefined {
  const line = layers.find((layer) => layer.id === LINE_LAYER);
  if (line === undefined) return undefined;
  return {
    ...line,
    id: OTHER_LINE_LAYER,
    filter: ['==', ['get', 'part'], 'other'],
    paint: { ...line.paint, 'line-opacity': OTHER_LINE_OPACITY },
  };
}

/**
 * The approved style with the tiles, the glyphs, the language and the Route
 * in place. With no archive the base map goes and its ground stays: the
 * Route is still drawn, over the colour of the ground.
 */
export function composeStyle(approved: MapStyle, given: StyleGiven): MapStyle {
  const named = new Set(approved.metadata['promenade:name-layers']);
  const other = otherLine(approved.layers);

  const layers = approved.layers
    .filter((layer) => given.archiveUrl !== null || layer.source !== BASEMAP_SOURCE)
    .flatMap((layer) => {
      const told = named.has(layer.id)
        ? { ...layer, layout: { ...layer.layout, 'text-field': nameIn(given.language) } }
        : layer;
      return layer.id === FIRST_LINE_LAYER && other !== undefined ? [other, told] : [told];
    });

  const { [BASEMAP_SOURCE]: _basemap, ...others } = approved.sources;
  return {
    ...approved,
    glyphs: given.glyphs,
    sources: {
      ...others,
      ...(given.archiveUrl === null
        ? {}
        : { [BASEMAP_SOURCE]: { type: 'vector', url: archiveSource(given.archiveUrl) } }),
      [ROUTE_SOURCE]: { type: 'geojson', data: given.route },
    },
    layers,
  };
}

/** A layer of the Route as the phone's component adds it: beneath a layer of the base map, or on top. */
export interface PlacedLayer {
  readonly layer: MapStyleLayer;
  /** The layer of the base map this one lies directly beneath; none when it lies on top. */
  readonly beforeId?: string;
}

export interface PhoneStyle {
  /** The base map alone: what the phone's map view is given as its style. */
  readonly base: MapStyle;
  /** The layers of the Route, bottom first, each with its place among the layers of the base map. */
  readonly routeLayers: readonly PlacedLayer[];
}

/**
 * The same style, laid out for the phone. MapLibre Native takes a style as
 * one document and loads it anew whenever it changes; were the Route inside,
 * every other option would reload the base map. So the Route's source and
 * layers are taken out and added to the running map as components, each
 * beneath the layer of the base map it lay beneath in the approved style —
 * the line under the names of the streets, the stops over everything.
 */
export function phoneStyle(style: MapStyle): PhoneStyle {
  const { [ROUTE_SOURCE]: _route, ...sources } = style.sources;
  const base = style.layers.filter((layer) => layer.source !== ROUTE_SOURCE);

  const routeLayers = style.layers.flatMap((layer, index): PlacedLayer[] => {
    if (layer.source !== ROUTE_SOURCE) return [];
    const above = style.layers.slice(index + 1).find((next) => next.source !== ROUTE_SOURCE);
    return [above === undefined ? { layer } : { layer, beforeId: above.id }];
  });

  return { base: { ...style, sources, layers: base }, routeLayers };
}
