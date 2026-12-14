import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  transliterationSchemeSchema,
  type TransliterationScheme,
} from '../names/transliteration.ts';
import { type StatusSignals, statusSignalsSchema } from '../status/status-signals.ts';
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

/** The table of signals and statuses of the image: `apps/api/data/status-signals.json`. */
export const STATUS_SIGNALS_FILE = fileURLToPath(
  new URL('../../../../../data/status-signals.json', import.meta.url),
);

/**
 * Reads the files of a gathering (S1.3-04): the file of a country, the
 * transliteration schemes it names — paths from its own folder — a file of a
 * Curator's decisions, and the table of the signals of the Sources and the
 * statuses they propose (S1.3-07; ADR-0031, point 8). Beside the readers of a
 * seed, of a city file and of recorded answers, a file of the module that
 * reads from the disk (`.dependency-cruiser.cjs`): only what came with the image.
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

  async readStatusSignals(path: string = STATUS_SIGNALS_FILE): Promise<StatusSignals> {
    return parsedAs(statusSignalsSchema, await jsonAt(path), path);
  },
};
