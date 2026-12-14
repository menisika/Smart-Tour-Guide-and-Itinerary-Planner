import type { StyleSpecification } from 'maplibre-gl';

import dark from '../../../../design/system/map/style.dark.json';
import light from '../../../../design/system/map/style.light.json';

/** The source of the base map in the approved styles: the tiles of the city. */
const BASEMAP_SOURCE = 'basemap';

/** Where the glyph ranges of the names on the map are served from (`vite.config.ts`). */
export const GLYPHS_PATH = '/map-files/glyphs/{fontstack}/{range}.pbf';

interface ApprovedStyle {
  readonly metadata: { readonly 'promenade:name-layers': readonly string[] };
  readonly layers: readonly {
    readonly id: string;
    readonly source?: string;
    readonly layout?: object;
  }[];
  readonly sources: Readonly<Record<string, object>>;
}

/**
 * The approved style of the map (`design/system/map`, ADR-0008) as the
 * console draws it: the base map of the city's archive — read by range
 * requests, with no tile server —, names in the language of the console where
 * the map has them and the local ones otherwise (ADR-0008, point 5), and none
 * of the layers of a Route, which the console does not draw. What the console
 * draws over it — a Place, its boundary, its Entrances — it adds itself.
 */
export function consoleStyle(options: {
  readonly scheme: 'light' | 'dark';
  readonly archiveUrl: string | null;
  readonly language: string;
  readonly origin: string;
}): StyleSpecification {
  const approved = (options.scheme === 'dark' ? dark : light) as unknown as ApprovedStyle &
    StyleSpecification;
  const named = new Set(approved.metadata['promenade:name-layers']);
  const layers = approved.layers
    .filter((layer) => layer.source !== 'route')
    .filter((layer) => options.archiveUrl !== null || layer.source !== BASEMAP_SOURCE)
    .map((layer) =>
      named.has(layer.id)
        ? {
            ...layer,
            layout: {
              ...layer.layout,
              'text-field': ['coalesce', ['get', `name:${options.language}`], ['get', 'name']],
            },
          }
        : layer,
    );
  const basemap = approved.sources[BASEMAP_SOURCE] ?? {};
  return {
    ...approved,
    glyphs: `${options.origin}${GLYPHS_PATH}`,
    sources:
      options.archiveUrl === null
        ? {}
        : {
            [BASEMAP_SOURCE]: {
              ...basemap,
              type: 'vector',
              url: `pmtiles://${options.archiveUrl}`,
            },
          },
    layers,
  } as unknown as StyleSpecification;
}
