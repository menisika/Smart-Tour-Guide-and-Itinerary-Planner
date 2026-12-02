import { readFile } from 'node:fs/promises';

import {
  type StreetExtract,
  StreetExtractError,
  streetExtractOf,
  type StreetExtractSource,
} from './street-extract.ts';

/**
 * The streets of a city from one file in the OpenStreetMap JSON format — the
 * fixture of the fixed town, or a file a command made from the extract of a
 * country.
 *
 * This is the one file of the build of a network that opens a file. The
 * extract is read, never written: it is data that arrives beside the code, as
 * a seed does, and what the build writes goes through the `ObjectStore` port.
 * From S1.3-03 the snapshot of the map Source takes its place.
 */
export class StreetExtractFile implements StreetExtractSource {
  private readonly path: string;

  /** @param path the file that is read whichever city is asked for: it holds the streets of one. */
  constructor(path: string) {
    this.path = path;
  }

  async streetsOf(): Promise<StreetExtract> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new StreetExtractError(this.path, ['the file is missing']);
      }
      throw error;
    }

    let content: unknown;
    try {
      content = JSON.parse(text);
    } catch (error) {
      throw new StreetExtractError(this.path, [
        `not JSON — ${error instanceof Error ? error.message : String(error)}`,
      ]);
    }
    return streetExtractOf(content, this.path);
  }
}
