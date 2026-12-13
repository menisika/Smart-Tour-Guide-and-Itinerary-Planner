import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type CityFile, CityFileError, cityFileOf } from './city-file.ts';

/**
 * Where the files of the cities lie: `apps/api/data/cities`, which comes with
 * the image as the seed of the fixed town does. The same from the sources and
 * from the build, which keep this file at the same depth.
 */
export const DEFAULT_CITY_FILES_DIR = fileURLToPath(
  new URL('../../../../../data/cities/', import.meta.url),
);

const CITY_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Reads the file of a city, `<city>.json` (S1.1-10): what makes a city of the
 * extract of its country. A city is data — this is where its identifiers,
 * boundary, calendar and Sources are written — and the code that reads it
 * knows none.
 *
 * Besides the reader of a seed and of a street extract, this is the one file
 * of the module that reads from the disk (`.dependency-cruiser.cjs`, rule
 * `api-modules-not-to-filesystem`): it only reads what came with the image.
 */
export class CityFiles {
  constructor(private readonly dir: string = DEFAULT_CITY_FILES_DIR) {}

  /** The file of a city at a path of its own: the fixed town's, which lies with its fixtures. */
  async readAt(path: string): Promise<CityFile> {
    let content: unknown;
    try {
      content = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      throw new CityFileError(path, [error instanceof Error ? error.message : String(error)]);
    }
    return cityFileOf(content, path);
  }

  async read(cityId: string): Promise<CityFile> {
    if (!CITY_ID.test(cityId)) {
      throw new CityFileError(cityId, [
        'a city is named by lower-case letters and digits in words joined by hyphens',
      ]);
    }
    const path = join(this.dir, `${cityId}.json`);
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new CityFileError(path, [`there is no file of the city "${cityId}"`]);
      }
      throw error;
    }
    let content: unknown;
    try {
      content = JSON.parse(text);
    } catch (error) {
      throw new CityFileError(path, [
        `not JSON — ${error instanceof Error ? error.message : String(error)}`,
      ]);
    }
    const city = cityFileOf(content, path);
    if (city.cityId !== cityId) {
      throw new CityFileError(path, [`it is the file of "${city.cityId}", not of "${cityId}"`]);
    }
    return city;
  }
}
