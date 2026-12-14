import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import {
  transliterationSchemeSchema,
  type TransliterationScheme,
} from '../names/transliteration.ts';
import {
  type CuratorDecisions,
  curatorDecisionsSchema,
  type GatheringFile,
  gatheringFileSchema,
  GatheringFileError,
  parsedAs,
} from './gathering-file.ts';

async function jsonAt(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new GatheringFileError(path, [error instanceof Error ? error.message : String(error)]);
  }
}

/** A gathering file with the schemes it names, read. */
export interface ReadGathering {
  readonly file: GatheringFile;
  readonly path: string;
  readonly transliteration: readonly TransliterationScheme[];
}

/**
 * Reads the files of a gathering (S1.3-04): the file of a country, the
 * transliteration schemes it names — paths from its own folder — and a file
 * of a Curator's decisions. Beside the readers of a seed, of a city file and
 * of recorded answers, a file of the module that reads from the disk
 * (`.dependency-cruiser.cjs`): only what came with the image.
 */
export const gatheringFiles = {
  async read(path: string): Promise<ReadGathering> {
    const file = parsedAs(gatheringFileSchema, await jsonAt(path), path);
    const transliteration: TransliterationScheme[] = [];
    for (const scheme of file.names.transliteration) {
      const at = resolve(dirname(path), scheme);
      transliteration.push(parsedAs(transliterationSchemeSchema, await jsonAt(at), at));
    }
    return { file, path, transliteration };
  },

  async readDecisions(path: string): Promise<CuratorDecisions> {
    return parsedAs(curatorDecisionsSchema, await jsonAt(path), path);
  },
};
