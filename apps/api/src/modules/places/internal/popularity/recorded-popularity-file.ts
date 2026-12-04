import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { readSeed } from '../seed/seed-files.ts';
import {
  type PopularityRecordings,
  type PopularityRecordingsReader,
  type SourceRecording,
  sourceRecordingSchema,
  UnusableRecordingError,
} from './recorded-sources.ts';

/** The folder of a seed that holds what its Sources of popularity said: one file per Source. */
export const RECORDINGS_FOLDER = 'popularity';

/**
 * Reads the recordings of popularity kept beside a seed (S1.1-11): every
 * `.json` file of the folder `popularity` of the seed, each checked against
 * the format of `recorded-sources.ts`, and the Places of the seed their keys
 * name. A seed with no such folder has no recordings.
 *
 * It only reads what came with the image beside the seed, as the reader of
 * the seed does, and keeps nothing.
 */
@Injectable()
export class FilePopularityRecordings implements PopularityRecordingsReader {
  async read(seedDir: string): Promise<PopularityRecordings> {
    const folder = join(seedDir, RECORDINGS_FOLDER);
    let names: string[];
    try {
      names = (await readdir(folder)).filter((name) => name.endsWith('.json')).sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { recordings: [], places: [] };
      throw error;
    }

    const recordings: SourceRecording[] = [];
    for (const name of names) {
      const text = await readFile(join(folder, name), 'utf8');
      const parsed = sourceRecordingSchema.safeParse(parseJson(text, name));
      if (!parsed.success) {
        throw new UnusableRecordingError(
          `${name} does not hold a recording: ${parsed.error.message}`,
        );
      }
      recordings.push(parsed.data);
    }

    const seed = await readSeed(seedDir);
    return {
      recordings,
      places: seed.places.map((place) => ({
        key: place.key,
        kindId: place.kindId,
        localName: (place.names.find((name) => name.local) ?? place.names[0])?.name ?? '',
      })),
    };
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new UnusableRecordingError(
      `${name} is not JSON — ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
