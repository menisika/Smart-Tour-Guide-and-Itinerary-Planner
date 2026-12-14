import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DemoArea, DemoAreasApi } from '../../places.api.ts';
import { DemoAreaError, demoAreaOf } from './demo-areas.ts';

/**
 * `data/demo-areas/` of the API package, beside `src/` and `dist/`, wherever
 * the package is installed: the demo areas come with the image.
 *
 * With the readers of a city's file and of a run of Routes, a file of a
 * module that reads from the disk (`.dependency-cruiser.cjs`): only what came
 * with the image.
 */
export const DEMO_AREAS_DIR = fileURLToPath(
  new URL('../../../../../data/demo-areas/', import.meta.url),
);

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The demo areas of a folder, read whole and checked (`demo-areas.ts`). */
export class DemoAreaFiles implements DemoAreasApi {
  constructor(private readonly directory: string = DEMO_AREAS_DIR) {}

  /** The names of the areas the folder holds, in the order of the alphabet. */
  async names(): Promise<readonly string[]> {
    const files = await readdir(this.directory);
    return files
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
      .sort();
  }

  async demoArea(name: string): Promise<DemoArea> {
    if (!NAME.test(name)) throw new DemoAreaError(name, 'its name is not a name of a file');
    let text: string;
    try {
      text = await readFile(join(this.directory, `${name}.json`), 'utf8');
    } catch {
      throw new DemoAreaError(name, `there is no ${name}.json in ${this.directory}`);
    }
    let content: unknown;
    try {
      content = JSON.parse(text);
    } catch (error) {
      throw new DemoAreaError(name, error instanceof Error ? error.message : String(error));
    }
    return demoAreaOf(name, content);
  }
}
