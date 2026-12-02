/// <reference types="node" />
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { approvedStyles } from './approved-styles';
import { PHONE_MAP_FILES, WEB_MAP_FILES, WEB_MAP_FOLDER } from './map-files';
import { copyWebFiles } from './shipping/copy-web-files.mjs';

/**
 * The files of the map reach both targets as files of the application, at the
 * addresses the component asks for them by. At the gate of S1.0 the image
 * answered 404 for every typeface while the development server served them
 * all: these tests put the files where a build puts them and then ask for
 * each by the address the map uses.
 */
const require = createRequire(import.meta.url);
const APPLICATION = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE = join(APPLICATION, 'assets', 'map', 'glyphs');

/** Every face a layer of an approved style writes with. */
const faces = [
  ...new Set(
    Object.values(approvedStyles).flatMap((style) =>
      style.layers.flatMap((layer) => (layer.layout?.['text-font'] as string[] | undefined) ?? []),
    ),
  ),
];
/** The ranges of 256 characters that ship: whatever lies in the folder of a face. */
const rangesOf = (face: string) =>
  readdirSync(join(SOURCE, face))
    .filter((file) => file.endsWith('.pbf'))
    .map((file) => file.replace(/\.pbf$/, ''));

/** The address MapLibre asks for, once it has written the face and the range in. */
const asked = (template: string, face: string, range: string) =>
  template.replace('{fontstack}', face).replace('{range}', range);

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'promenade-map-files-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('the files of the map on the web', () => {
  it('lie in the folder of static files at the addresses the map asks for them by', () => {
    copyWebFiles(folder);

    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(rangesOf(face)).toEqual(expect.arrayContaining(['0-255', '1024-1279']));
      for (const range of rangesOf(face)) {
        const served = join(folder, asked(WEB_MAP_FILES.glyphs, face, range));
        expect(existsSync(served), served).toBe(true);
        expect(readFileSync(served).equals(readFileSync(join(SOURCE, face, `${range}.pbf`)))).toBe(
          true,
        );
      }
    }
  });

  it('carry the worker of the MapLibre GL JS the application depends on, byte for byte', () => {
    copyWebFiles(folder);

    const library = dirname(require.resolve('maplibre-gl/package.json'));
    const served = readFileSync(join(folder, WEB_MAP_FILES.worker));
    expect(served.equals(readFileSync(join(library, 'dist', 'maplibre-gl-worker.mjs')))).toBe(true);
  });

  it('says what it wrote as paths of the site, every one under the folder of the map', () => {
    const written = copyWebFiles(folder);

    expect(written).toContain(WEB_MAP_FILES.worker);
    expect(written).toContain(
      asked(WEB_MAP_FILES.glyphs, encodeURIComponent(faces[0] ?? ''), '1024-1279'),
    );
    expect(written.every((path) => path.startsWith(`${WEB_MAP_FOLDER}/`))).toBe(true);
    // Each face goes with its licence.
    expect(written.some((path) => path.endsWith('/OFL.txt'))).toBe(true);
  });

  it('leaves nothing of an earlier copy behind, and nothing else in the folder touched', () => {
    copyWebFiles(folder);
    const stale = join(folder, WEB_MAP_FOLDER, 'glyphs', 'a-face-no-longer-shipped.pbf');
    writeFileSync(stale, 'stale');
    const beside = join(folder, 'favicon.ico');
    writeFileSync(beside, 'not of the map');

    copyWebFiles(folder);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(beside)).toBe(true);
  });
});

describe('the files of the map on the phone', () => {
  interface Plugin {
    (config: Record<string, unknown>): {
      mods?: { android?: { dangerous?: (config: unknown) => Promise<unknown> } };
    };
    copyMapFiles: (projectRoot: string, into: string) => string;
    FOLDER: string;
  }
  const withMapFiles = require('./shipping/with-map-files.cjs') as Plugin;

  /** `asset://…`, as the path of the file under the folder a platform reads its assets from. */
  const assetOf = (address: string) => {
    expect(address.startsWith('asset://')).toBe(true);
    return address.slice('asset://'.length);
  };

  it('are put into the assets of the Android project when it is generated, where `asset://` finds them', async () => {
    const config = withMapFiles({ name: 'application', slug: 'application' });
    const generate = config.mods?.android?.dangerous;
    if (generate === undefined) throw new Error('The plugin adds nothing to the Android project.');

    await generate({
      name: 'application',
      slug: 'application',
      modRequest: {
        projectRoot: APPLICATION,
        platformProjectRoot: folder,
        modName: 'dangerous',
        platform: 'android',
        introspect: false,
      },
      modResults: null,
      modRawConfig: {},
    });

    const assets = join(folder, 'app', 'src', 'main', 'assets');
    for (const face of faces) {
      for (const range of rangesOf(face)) {
        const bundled = join(assets, assetOf(asked(PHONE_MAP_FILES.glyphs, face, range)));
        expect(existsSync(bundled), bundled).toBe(true);
        expect(readFileSync(bundled).equals(readFileSync(join(SOURCE, face, `${range}.pbf`)))).toBe(
          true,
        );
      }
    }
  });

  it('are copied whole into the resources of the iOS bundle, under the same folder', () => {
    const written = withMapFiles.copyMapFiles(APPLICATION, folder);

    for (const face of faces) {
      for (const range of rangesOf(face)) {
        expect(
          existsSync(join(folder, assetOf(asked(PHONE_MAP_FILES.glyphs, face, range)))),
          `${face}, ${range}`,
        ).toBe(true);
      }
    }
    expect(written).toBe(join(folder, withMapFiles.FOLDER));
    // Only what the map reads is bundled: the notes of the folder stay behind.
    expect(readdirSync(written)).toEqual(['glyphs']);
  });
});
