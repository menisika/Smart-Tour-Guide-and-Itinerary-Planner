#!/usr/bin/env node
// @ts-check
/**
 * Puts the files of the map that the web asks for by address into the folder
 * of static files of the web build:
 *
 *     node apps/mobile/src/map/shipping/copy-web-files.mjs [--to <folder>]
 *
 * The folder is `apps/mobile/public` unless another is named. Expo serves
 * what lies there as it is — its development server does, and so does the
 * web export the image carries — which is the documented way to ship a file
 * that a bundler does not carry. The copies are made, never edited: the
 * glyph ranges come from `apps/mobile/assets/map`, the worker of MapLibre GL
 * JS from the package the application depends on, so that the two halves of
 * the library are always of one version.
 *
 * It runs before the development server and before the web export; the
 * addresses it fills are those of `map-files.ts`.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (/** @type {string} */ path) => fileURLToPath(new URL(path, import.meta.url));

/** @type {{ folder: string, source: string, glyphs: string, worker: string }} */
const shipped = JSON.parse(readFileSync(here('./map-files.json'), 'utf8'));

/** The folder of the application, `apps/mobile`. */
const APPLICATION = here('../../../');
/** The folder of static files of the web build: Expo's `public`. */
export const WEB_STATIC_FOLDER = join(APPLICATION, 'public');

/** The folder of the glyphs: what stands before the first name MapLibre writes into the address. */
const GLYPHS = shipped.glyphs.split('/{')[0] ?? '';

/** The worker of MapLibre GL JS, in the package this application depends on. */
function workerOfTheLibrary() {
  const library = dirname(createRequire(import.meta.url).resolve('maplibre-gl/package.json'));
  return join(library, 'dist', shipped.worker);
}

/** Every file under a folder, by its path from the folder, in a fixed order. @param {string} folder */
function filesUnder(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();
}

/**
 * Fills `<staticFolder>/map-files` and returns what it wrote, as paths of the site.
 * What was there before goes first: the folder holds copies and nothing else.
 * @param {string} [staticFolder]
 * @returns {string[]}
 */
export function copyWebFiles(staticFolder = WEB_STATIC_FOLDER) {
  const folder = join(staticFolder, shipped.folder);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  cpSync(join(APPLICATION, shipped.source, GLYPHS), join(folder, GLYPHS), { recursive: true });
  cpSync(workerOfTheLibrary(), join(folder, shipped.worker));

  return filesUnder(folder).map(
    (file) => `/${shipped.folder}/${file.split(/[\\/]/).map(encodeURIComponent).join('/')}`,
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === here('./copy-web-files.mjs')) {
  const to = process.argv.indexOf('--to');
  const named = to === -1 ? undefined : process.argv[to + 1];
  if (to !== -1 && named === undefined) {
    console.error('--to needs the folder of static files.');
    process.exit(1);
  }
  const into = named === undefined ? WEB_STATIC_FOLDER : resolve(named);
  const written = copyWebFiles(into);
  console.log(
    `The files of the map for the web: ${written.length} under /${shipped.folder}/ of ${into}.`,
  );
}
