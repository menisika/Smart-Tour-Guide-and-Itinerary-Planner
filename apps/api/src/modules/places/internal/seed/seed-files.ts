import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { z } from 'zod';

import { type Seed, seedFiles } from '../seed-format.ts';

/**
 * Reads the files of a seed from a folder and checks each against the format
 * of `../seed-format.ts`.
 *
 * This is the one file of the module that opens a file. A seed is read, never
 * written: it is data that arrives beside the code — the fixture of the fixed
 * town, or a folder a command made from a city's measurements — and what the
 * module writes still goes through the `ObjectStore` port.
 */
type SeedFileName = keyof typeof seedFiles;

/** How many problems the message of an error spells out; the error itself keeps them all. */
const PROBLEMS_SPELLED_OUT = 20;

/** The problems as lines of a message, cut short when there are many. */
export function problemLines(problems: readonly string[]): string {
  const shown = problems.slice(0, PROBLEMS_SPELLED_OUT).map((problem) => `  - ${problem}`);
  const more = problems.length - shown.length;

  return (more > 0 ? [...shown, `  … and ${more} more`] : shown).join('\n');
}

/** A file of the seed is missing, is not JSON, or does not hold what the format asks. */
export class SeedFilesError extends Error {
  constructor(
    readonly seedDir: string,
    /** One line per problem, each starting with the name of its file. */
    readonly problems: readonly string[],
  ) {
    super(`The seed in ${seedDir} cannot be read:\n${problemLines(problems)}`);
    this.name = 'SeedFilesError';
  }
}

/** Where in a file an issue lies: `[3].names[0].locale`. */
function pathOf(path: readonly PropertyKey[]): string {
  return path
    .map((step, index) =>
      typeof step === 'number' ? `[${step}]` : `${index === 0 ? '' : '.'}${String(step)}`,
    )
    .join('');
}

function issuesOf(name: SeedFileName, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = pathOf(issue.path);
    return `${name}${where === '' ? '' : `, ${where}`}: ${issue.message}`;
  });
}

/** A file of the seed as it was found: its content as JSON gives it, or why there is none. */
type Found = { readonly content: unknown } | { readonly problem: string };

/**
 * Checks every file against its schema, in the order of the files, and puts
 * the seed together. Every problem of every file is collected before it
 * fails.
 */
function seedOf(seedDir: string, found: Readonly<Record<SeedFileName, Found>>): Seed {
  const problems: string[] = [];

  const part = <Schema extends z.ZodType>(
    name: SeedFileName,
    schema: Schema,
  ): z.output<Schema> | undefined => {
    const file = found[name];
    if ('problem' in file) {
      problems.push(file.problem);
      return undefined;
    }

    const parsed = schema.safeParse(file.content);
    if (parsed.success) return parsed.data;

    problems.push(...issuesOf(name, parsed.error));
    return undefined;
  };

  const regions = part('regions.json', seedFiles['regions.json']);
  const holidayCalendars = part('holiday-calendars.json', seedFiles['holiday-calendars.json']);
  const cities = part('cities.json', seedFiles['cities.json']);
  const areas = part('areas.json', seedFiles['areas.json']);
  const places = part('places.json', seedFiles['places.json']);
  const entrances = part('entrances.json', seedFiles['entrances.json']);

  if (
    regions === undefined ||
    holidayCalendars === undefined ||
    cities === undefined ||
    areas === undefined ||
    places === undefined ||
    entrances === undefined
  ) {
    throw new SeedFilesError(seedDir, problems);
  }

  return { regions, holidayCalendars, cities, areas, places, entrances };
}

/**
 * A seed from the content of its files, already parsed as JSON. It checks
 * each file by itself; what the files must agree on is `seedProblems`.
 */
export function seedOfContent(
  content: Readonly<Record<SeedFileName, unknown>>,
  seedDir = '(memory)',
): Seed {
  return seedOf(seedDir, {
    'regions.json': { content: content['regions.json'] },
    'holiday-calendars.json': { content: content['holiday-calendars.json'] },
    'cities.json': { content: content['cities.json'] },
    'areas.json': { content: content['areas.json'] },
    'places.json': { content: content['places.json'] },
    'entrances.json': { content: content['entrances.json'] },
  });
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** One file of the folder, read and parsed as JSON. */
async function find(seedDir: string, name: SeedFileName): Promise<Found> {
  let text: string;
  try {
    text = await readFile(join(seedDir, name), 'utf8');
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    return { problem: `${name}: the file is missing` };
  }

  try {
    return { content: JSON.parse(text) as unknown };
  } catch (error) {
    return {
      problem: `${name}: not JSON — ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * Reads the seed in the folder. Every problem of every file is collected
 * before it fails, so that a seed made by a command is corrected in one pass.
 * Other files in the folder are not looked at.
 */
export async function readSeed(seedDir: string): Promise<Seed> {
  return seedOf(seedDir, {
    'regions.json': await find(seedDir, 'regions.json'),
    'holiday-calendars.json': await find(seedDir, 'holiday-calendars.json'),
    'cities.json': await find(seedDir, 'cities.json'),
    'areas.json': await find(seedDir, 'areas.json'),
    'places.json': await find(seedDir, 'places.json'),
    'entrances.json': await find(seedDir, 'entrances.json'),
  });
}
