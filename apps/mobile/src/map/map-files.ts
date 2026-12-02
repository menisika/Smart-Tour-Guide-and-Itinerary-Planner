import shipped from './shipping/map-files.json';

/**
 * Where the files of the map that ship with the application are, on each of
 * its two targets. Only the tiles of a city come over the network, from the
 * public bucket (ADR-0008, point 3); the glyph ranges — the letters of the
 * names on the map, Latin and Cyrillic — are files of the application,
 * `apps/mobile/assets/map/glyphs`.
 *
 * `{fontstack}` and `{range}` are MapLibre's: it writes the face a layer asks
 * for and the range of 256 characters it needs into the address.
 *
 * The approved styles draw no icon, so there is no sprite sheet; one would
 * lie beside the glyphs and be named here.
 *
 * The names themselves are in `shipping/map-files.json`, which the two tools
 * that put the files in place read as well.
 */

/** The folder of the web the files are served under, by the development server and by the image. */
export const WEB_MAP_FOLDER = `/${shipped.folder}`;

/**
 * On the web: paths of the site itself, filled from `assets/map` and from the
 * `maplibre-gl` package by `shipping/copy-web-files.mjs` into the folder of
 * static files of the web build.
 */
export const WEB_MAP_FILES = {
  glyphs: `${WEB_MAP_FOLDER}/${shipped.glyphs}`,
  /**
   * The half of MapLibre GL JS that runs in a worker. The library asks for it
   * by address; a bundler does not carry it (its installation notes).
   */
  worker: `${WEB_MAP_FOLDER}/${shipped.worker}`,
} as const;

/**
 * On the phone: files inside the application itself — the assets of the
 * Android package, the resources of the iOS bundle — put there when the
 * native project is generated, by the config plugin
 * `shipping/with-map-files.cjs`. MapLibre Native reads `asset://` from there.
 */
export const PHONE_MAP_FILES = {
  glyphs: `asset://${shipped.folder}/${shipped.glyphs}`,
} as const;
