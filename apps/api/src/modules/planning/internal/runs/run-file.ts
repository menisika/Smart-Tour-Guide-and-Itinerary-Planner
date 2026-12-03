import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type RouteRequest, routeRequestSchema } from '@promenade/contracts';
import { z } from 'zod';

/**
 * A file of Route requests (S1.1-10): the requests of a named run, written as
 * data in `apps/api/data/route-runs/<name>.json`, which comes with the image.
 * A city is named there and only there.
 *
 * This is the one file of the module that opens a file. It reads, never
 * writes: what a run gives is kept in the base.
 *
 * A request is the request of the wire, less two fields the file states its
 * own way: the city once for the whole file, and the time the Party leaves as
 * an instant with its offset — "2026-12-12T11:00:00+03:00" — which a person
 * can read and write, where the wire takes seconds since the Unix epoch. A
 * run asks at a stated time, never "now", so that two runs of the same file
 * ask the same.
 */

/** The name of a run: what follows `job route-run`, and the name of its file without `.json`. */
export const runNameSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,127}$/, 'a name is lower-case letters, digits and hyphens');

const runRequestSchema = z.strictObject({
  /** What the request is about, as the service page shows it: "two hours from the station, art". */
  label: z.string().min(1).max(256),
  /** When the Party leaves the start: an instant with its offset. */
  leavesAt: z.iso.datetime({ offset: true }),
  request: routeRequestSchema.omit({ cityId: true, when: true }),
});

export const routeRunFileSchema = z.strictObject({
  /** For whoever reads the file: what the run is for, and how its requests were chosen. */
  about: z.string().min(1).max(4096).optional(),
  cityId: z.string().min(1).max(128),
  requests: z.array(runRequestSchema).min(1).max(100),
});
export type RouteRunFile = z.infer<typeof routeRunFileSchema>;

/** A request of a run as it is sent: the request of the wire, and its label. */
export interface RunRequest {
  readonly label: string;
  readonly request: RouteRequest;
}

/** The requests of a file, in its order, as the wire carries them. */
export function requestsOfRunFile(file: RouteRunFile): readonly RunRequest[] {
  return file.requests.map(({ label, leavesAt, request }) => ({
    label,
    request: {
      ...request,
      cityId: file.cityId,
      when: { kind: 'at', startAt: Math.floor(Date.parse(leavesAt) / 1000) },
    },
  }));
}

/** `data/route-runs/` of the API package, beside `src/` and `dist/`, wherever the package is installed. */
export const ROUTE_RUNS_DIR = fileURLToPath(
  new URL('../../../../../data/route-runs/', import.meta.url),
);

/** A file of requests that is not there, is not JSON, or does not hold what the format asks. */
export class RouteRunFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteRunFileError';
  }
}

/** The names of the runs a folder holds, in the order of the alphabet. */
async function namesIn(directory: string): Promise<readonly string[]> {
  try {
    const files = await readdir(directory);
    return files
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
      .sort();
  } catch {
    return [];
  }
}

/** Where in the file an issue lies: `requests[3].request.members[0].pace`. */
function pathOf(path: readonly PropertyKey[]): string {
  return path
    .map((step, index) =>
      typeof step === 'number' ? `[${step}]` : `${index === 0 ? '' : '.'}${String(step)}`,
    )
    .join('');
}

/**
 * Reads the file of a run by its name and checks it against the format. Every
 * problem of the file is named before it fails, and a name with no file names
 * the runs there are.
 */
export async function readRunFile(
  name: string,
  directory: string = ROUTE_RUNS_DIR,
): Promise<RouteRunFile> {
  const named = runNameSchema.safeParse(name);
  if (!named.success) {
    throw new RouteRunFileError(
      `"${name}" names no run: ${named.error.issues[0]?.message ?? 'the name is not valid'}.`,
    );
  }

  const path = join(directory, `${named.data}.json`);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    const known = await namesIn(directory);
    throw new RouteRunFileError(
      `There is no file of requests ${path}. ${
        known.length === 0 ? 'The folder holds none.' : `The runs there: ${known.join(', ')}.`
      }`,
    );
  }

  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch (error) {
    throw new RouteRunFileError(
      `${path} is not JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const parsed = routeRunFileSchema.safeParse(content);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `  - ${pathOf(issue.path) || '(the file)'}: ${issue.message}`,
    );
    throw new RouteRunFileError(`${path} does not hold a run of requests:\n${problems.join('\n')}`);
  }
  return parsed.data;
}
