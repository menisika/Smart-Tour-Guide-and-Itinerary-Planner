import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Inject, Injectable } from '@nestjs/common';

import { bboxArgument } from './map-area.ts';
import {
  type MapExtractor,
  type MapExtractRequest,
  MapSourceUnavailableError,
  MapToolError,
} from './map-extractor.ts';
import { CITY_MAP_SETTINGS, type CityMapSettings } from './map-settings.ts';

/** How much of what the tool printed an error carries: its last lines say what went wrong. */
const WORDS_KEPT = 2000;
/** The tool prints a line per step and a progress bar; this is far more than a cut prints. */
const OUTPUT_LIMIT_BYTES = 4 * 1024 * 1024;

interface Finished {
  /** `null` when the tool was stopped by a signal. */
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly output: string;
}

/** The tool's own words, without the bar it redraws and the stamp before each line. */
function lastWordsOf(output: string): string {
  const lines = output
    .split(/[\r\n]+/)
    .map((line) => line.replace(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2} /, '').trim())
    .filter((line) => line !== '');
  return lines.join('\n').slice(-WORDS_KEPT);
}

/**
 * Cuts with `pmtiles extract` (ADR-0008, point 1): the tool reads the
 * directories of the source, fetches the bytes of the tiles of the area — by
 * range requests when the source is an address — and writes an archive.
 *
 * This is the one file of the build of a map that starts a process and that
 * touches the disk. The tool writes its archive to a file and to nothing
 * else, so the cut is made in a directory of its own under the system's
 * temporary one, read back whole and removed, whatever happened: nothing the
 * build keeps is on the disk, and what it keeps goes through the
 * `ObjectStore` port (ADR-0010, point 3).
 *
 * The tool is started with its arguments as a list, never through a shell.
 */
@Injectable()
export class PmtilesExtractor implements MapExtractor {
  constructor(@Inject(CITY_MAP_SETTINGS) private readonly settings: CityMapSettings) {}

  async extract(request: MapExtractRequest): Promise<Uint8Array> {
    const { tool } = this.settings;
    // A source is an address or a path; one that begins as an option would be read as one.
    if (request.source === '' || request.source.startsWith('-')) {
      throw new MapSourceUnavailableError(
        request.source,
        'a source is the address or the path of an archive',
      );
    }

    const directory = await mkdtemp(join(tmpdir(), 'promenade-map-'));
    try {
      const output = join(directory, 'city.pmtiles');
      const finished = await this.run([
        'extract',
        request.source,
        output,
        `--bbox=${bboxArgument(request.area)}`,
      ]);

      if (finished.timedOut) {
        throw new MapToolError(
          tool,
          `did not finish cutting "${request.source}" in ${this.settings.timeoutSeconds} seconds and was stopped`,
        );
      }
      if (finished.exitCode !== 0) {
        throw new MapSourceUnavailableError(request.source, lastWordsOf(finished.output));
      }

      try {
        return await readFile(output);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          throw new MapToolError(tool, 'reported success and wrote no archive');
        }
        throw error;
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private run(args: readonly string[]): Promise<Finished> {
    const { tool, timeoutSeconds } = this.settings;

    return new Promise((resolve, reject) => {
      execFile(
        tool,
        args,
        { timeout: timeoutSeconds * 1000, maxBuffer: OUTPUT_LIMIT_BYTES, windowsHide: true },
        (error, stdout, stderr) => {
          const output = `${stdout}\n${stderr}`;
          if (error === null) {
            resolve({ exitCode: 0, timedOut: false, output });
          } else if (typeof error.code === 'number') {
            resolve({ exitCode: error.code, timedOut: false, output });
          } else if (error.code === 'ENOENT' || error.code === 'EACCES') {
            reject(
              new MapToolError(
                tool,
                'cannot be started: it is installed in the image, and on a machine without it the configuration names where it is',
              ),
            );
          } else if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            reject(new MapToolError(tool, 'printed more than any cut does and was stopped'));
          } else if (error.killed === true) {
            resolve({ exitCode: null, timedOut: true, output });
          } else {
            reject(new MapToolError(tool, `failed to run — ${error.message}`));
          }
        },
      );
    });
  }
}
