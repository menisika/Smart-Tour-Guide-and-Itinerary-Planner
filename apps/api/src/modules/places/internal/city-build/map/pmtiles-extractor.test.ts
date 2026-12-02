import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MapSourceUnavailableError, MapToolError } from './map-extractor.ts';
import { cityMapSettings } from './map-settings.ts';
import { PmtilesExtractor } from './pmtiles-extractor.ts';

/**
 * The extractor against a stand-in for the tool: a script that is started as
 * the tool is, and does what its `source` argument tells it. What the real
 * tool makes of a real archive is `city-map-cutter.tool.test.ts`.
 */
const STAND_IN = `#!${process.execPath}
const { writeFileSync } = require('node:fs');
const [command, source, output, ...flags] = process.argv.slice(2);

if (source === 'gone') {
  console.log('2026/01/01 00:00:00 main.go:185: Failed to extract, Failed to create range reader for gone, 404 Not Found');
  process.exit(1);
}
if (source === 'crashes') {
  console.error('panic: something inside the tool');
  process.exit(2);
}
if (source === 'never-answers') {
  setTimeout(() => {}, 60_000);
} else if (source !== 'writes-nothing') {
  writeFileSync(output, JSON.stringify({ command, source, output, flags, cwd: process.cwd() }));
}
`;

const area = { west: 2, south: 1, east: 2.5, north: 1.25 };

let directory: string;
let tool: string;
let scratch: string;
const temporaryBefore = process.env['TMPDIR'];

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'promenade-stand-in-'));
  tool = join(directory, 'stand-in.cjs');
  await writeFile(tool, STAND_IN);
  await chmod(tool, 0o755);

  // The system's temporary directory, for this file alone: whatever a cut
  // leaves behind is then seen here, and nothing another test makes is.
  scratch = join(directory, 'tmp');
  await mkdir(scratch);
  process.env['TMPDIR'] = scratch;
});

afterAll(async () => {
  if (temporaryBefore === undefined) delete process.env['TMPDIR'];
  else process.env['TMPDIR'] = temporaryBefore;
  await rm(directory, { recursive: true, force: true });
});

const extractor = (timeoutSeconds?: number): PmtilesExtractor =>
  new PmtilesExtractor(cityMapSettings({ source: 'unused here', tool, timeoutSeconds }));

interface Run {
  readonly command: string;
  readonly source: string;
  readonly output: string;
  readonly flags: readonly string[];
}

/** What the stand-in was started with, which it writes as its "archive". */
async function started(source: string): Promise<Run> {
  const bytes = await extractor().extract({ source, area });
  return JSON.parse(new TextDecoder().decode(bytes)) as Run;
}

/** What lies in the temporary directory: nothing, once a cut is over. */
const leftBehind = (): Promise<string[]> => readdir(scratch);

describe('cutting with the pmtiles tool', () => {
  it('asks the tool to extract the box of the area from the source into a file', async () => {
    const run = await started('https://builds.example/20260101.pmtiles');

    expect(run.command).toBe('extract');
    expect(run.source).toBe('https://builds.example/20260101.pmtiles');
    expect(run.output).toMatch(/\.pmtiles$/);
    expect(run.flags).toEqual(['--bbox=2.0000000,1.0000000,2.5000000,1.2500000']);
  });

  it('hands a source over as it is, a path as well as an address', async () => {
    expect((await started('/somewhere/a town.pmtiles')).source).toBe('/somewhere/a town.pmtiles');
    // No shell reads the arguments: what would be a command to one is a name here.
    expect((await started('town.pmtiles; echo $HOME')).source).toBe('town.pmtiles; echo $HOME');
  });

  it('answers with the bytes the tool wrote and keeps nothing on the disk', async () => {
    const run = await started('a-source');

    expect(dirname(dirname(run.output))).toBe(scratch);
    await expect(stat(dirname(run.output))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await leftBehind()).toEqual([]);
  });

  it('cuts in a directory of its own each time', async () => {
    const [first, second] = await Promise.all([started('a-source'), started('a-source')]);

    expect(dirname(first.output)).not.toBe(dirname(second.output));
  });

  it('says the source is unavailable, in the tool’s words, and names Planetiler', async () => {
    const failure = await extractor()
      .extract({ source: 'gone', area })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MapSourceUnavailableError);
    expect(failure).toMatchObject({ source: 'gone' });
    const { message, detail } = failure as MapSourceUnavailableError;
    // The words of the tool, without the stamp it puts before them.
    expect(detail).toBe(
      'main.go:185: Failed to extract, Failed to create range reader for gone, 404 Not Found',
    );
    expect(message).toContain('"gone"');
    expect(message).toContain('404 Not Found');
    expect(message).toContain('Planetiler');
    expect(await leftBehind()).toEqual([]);
  });

  it('says so too when the tool breaks on the source', async () => {
    await expect(extractor().extract({ source: 'crashes', area })).rejects.toThrow(
      /unavailable: panic: something inside the tool/,
    );
  });

  it.each(['', '--bucket=elsewhere', '-q'])(
    'refuses the source "%s" without starting the tool',
    async (source) => {
      await expect(extractor().extract({ source, area })).rejects.toBeInstanceOf(
        MapSourceUnavailableError,
      );
      expect(await leftBehind()).toEqual([]);
    },
  );

  it('says the tool is missing when it is not where the configuration says', async () => {
    const missing = new PmtilesExtractor(
      cityMapSettings({ source: 'unused here', tool: join(directory, 'no-such-tool') }),
    );

    await expect(missing.extract({ source: 'a-source', area })).rejects.toThrow(MapToolError);
    await expect(missing.extract({ source: 'a-source', area })).rejects.toThrow(
      /cannot be started/,
    );
    expect(await leftBehind()).toEqual([]);
  });

  it('stops a tool that does not finish in time', async () => {
    const failure = await extractor(0.3)
      .extract({ source: 'never-answers', area })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MapToolError);
    expect((failure as Error).message).toMatch(
      /did not finish cutting "never-answers" in 0\.3 seconds/,
    );
    expect(await leftBehind()).toEqual([]);
  });

  it('does not take the word of a tool that reports success and wrote nothing', async () => {
    await expect(extractor().extract({ source: 'writes-nothing', area })).rejects.toThrow(
      /reported success and wrote no archive/,
    );
  });
});

describe('the settings of the cut', () => {
  it('take the tool from the PATH and wait a quarter of an hour unless told otherwise', () => {
    expect(cityMapSettings({})).toEqual({ source: null, tool: 'pmtiles', timeoutSeconds: 900 });
    expect(cityMapSettings({ source: '', tool: undefined })).toMatchObject({ source: null });
    expect(
      cityMapSettings({ source: 'a.pmtiles', tool: '/opt/pmtiles', timeoutSeconds: 5 }),
    ).toEqual({ source: 'a.pmtiles', tool: '/opt/pmtiles', timeoutSeconds: 5 });
  });
});
