#!/usr/bin/env node
// @ts-check
/**
 * The show's environment, `promenade-show` (S1.11-01): the real city with its
 * demo area prepared, in a compose project of its own — its own containers,
 * volumes, images and ports (`docker/show/show.env`) — apart from the owner's
 * `promenade`, the tests and the worktrees of other sessions.
 *
 *     pnpm show:up                      build the image from the working tree, start the
 *                                       environment, publish the demo area's city, prepare the area
 *     pnpm show:up --refresh-city       the same, and make the city again from its extract
 *     pnpm show:prepare                 prepare the demo area again; what is done is not done twice
 *     pnpm show:backup [<folder>]       the database and both buckets into a folder outside the repository
 *     pnpm show:candidates              the Key Places inside the demo area's outline, most popular first
 *
 * Which area, and so which city, is data: `PROMENADE_SHOW_AREA` of
 * `docker/show/show.env` names a file of `apps/api/data/demo-areas`, which
 * names its city. Run twice, `show:up` downloads nothing new and changes
 * nothing: a city that is published already is not made again unless asked,
 * and each stage of the preparation leaves alone what it has done. What it
 * downloads the first time: `docs/development.md`, "The show's environment".
 */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOW_DIR = join(ROOT, 'docker', 'show');
const ENV_FILE = join(SHOW_DIR, 'show.env');
const PROJECT = 'promenade-show';

/** The variables of `show.env`, as Compose reads them. */
function showEnvironment() {
  /** @type {Record<string, string>} */
  const values = {};
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) values[match[1]] = match[2];
  }
  return values;
}

const settings = showEnvironment();
const setting = (/** @type {string} */ name) => {
  const value = process.env[name] ?? settings[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set in ${ENV_FILE}.`);
  return value;
};

const AREA = setting('PROMENADE_SHOW_AREA');
const API = `http://localhost:${setting('PROMENADE_API_PORT')}`;

/** The demo area's file: its city and its Places. */
function area() {
  const path = join(ROOT, 'apps', 'api', 'data', 'demo-areas', `${AREA}.json`);
  return /** @type {{ cityId: string, outline: { coordinates: number[][][] } }} */ (
    JSON.parse(readFileSync(path, 'utf8'))
  );
}

/**
 * The key of the model host, read from `apps/api/.env` — the one variable,
 * never printed — and handed to Compose in its environment, so that the
 * show's containers call a real model (`docker/show/compose.show.yaml`).
 * Without it the show runs with no model: facts and photographs only.
 */
function modelKey() {
  if (process.env.GROQ_API_KEY !== undefined) return process.env.GROQ_API_KEY;
  try {
    const text = readFileSync(join(ROOT, 'apps', 'api', '.env'), 'utf8');
    return /^GROQ_API_KEY=(.*)$/m.exec(text)?.[1]?.trim() ?? '';
  } catch {
    return '';
  }
}

/** `docker compose` for the show's project, with its file and its ports. */
function compose(/** @type {readonly string[]} */ args, options = {}) {
  const all = [
    'compose',
    '-p',
    PROJECT,
    '--env-file',
    ENV_FILE,
    '-f',
    join(ROOT, 'compose.yaml'),
    '-f',
    join(SHOW_DIR, 'compose.show.yaml'),
    ...args,
  ];
  console.log(
    `\n$ docker ${all.map((one) => (one.includes(ROOT) ? relative(ROOT, one) : one)).join(' ')}`,
  );
  const run = spawnSync('docker', all, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, GROQ_API_KEY: modelKey() },
    ...options,
  });
  if (run.status !== 0) {
    console.error(`\nThe command above ended with status ${String(run.status)}.`);
    process.exit(run.status ?? 1);
  }
  return run;
}

/** The published version of a city, or `null`; `undefined` when the API does not answer. */
async function publishedVersion(/** @type {string} */ cityId) {
  try {
    const response = await fetch(`${API}/api/cities`, {
      headers: { 'x-promenade-client': 'web/1.0.0' },
    });
    if (!response.ok) return undefined;
    const cities = /** @type {{ cities: { cityId: string, versionId: string | null }[] }} */ (
      await response.json()
    ).cities;
    return cities.find((city) => city.cityId === cityId)?.versionId ?? null;
  } catch {
    return undefined;
  }
}

function prepare() {
  compose(['run', '--rm', 'job', 'demo-area', AREA]);
}

async function up(/** @type {readonly string[]} */ flags) {
  const { cityId } = area();
  compose(['up', '--build', '--wait']);

  const published = await publishedVersion(cityId);
  if (published === undefined) throw new Error(`The API at ${API} does not answer.`);
  if (published !== null && !flags.includes('--refresh-city')) {
    console.log(
      `\n"${cityId}" is published already, as ${published}: it is not made again (--refresh-city makes it again).`,
    );
  } else {
    compose(['run', '--rm', 'job', 'city-from-extract', cityId]);
  }

  prepare();

  const version = await publishedVersion(cityId);
  console.log(
    [
      '',
      `The show is up: "${cityId}" is published as ${String(version)}, its area "${AREA}" prepared.`,
      `  The app and the public web   ${API}`,
      `  The Authentication emulator  http://localhost:${setting('PROMENADE_FIREBASE_UI_PORT')}`,
      `  The object store             http://localhost:${setting('PROMENADE_OBJECT_STORAGE_PORT')}`,
      `  Postgres                     localhost:${setting('PROMENADE_POSTGRES_PORT')}, user and password promenade`,
      `  The mail catcher             http://localhost:${setting('PROMENADE_MAIL_UI_PORT')}`,
      'The script of the show: docs/demo.md.',
    ].join('\n'),
  );
}

/** Where a backup goes: the folder named, or one of its own under the home folder; never the repository. */
function backupFolder(/** @type {string | undefined} */ named) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, 'Z');
  const folder = resolve(named ?? join(homedir(), 'promenade-show-backups', stamp));
  const inside = relative(ROOT, folder);
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) {
    throw new Error(`${folder} is inside the repository: a backup goes outside it.`);
  }
  return folder;
}

function backup(/** @type {string | undefined} */ named) {
  const folder = backupFolder(named);
  mkdirSync(folder, { recursive: true });
  console.log(`The backup goes to ${folder}.`);

  const path = join(folder, 'promenade.dump');
  const file = openSync(path, 'w');
  try {
    compose(['exec', '-T', 'postgres', 'pg_dump', '-U', 'promenade', '-d', 'promenade', '-Fc'], {
      stdio: ['ignore', file, 'inherit'],
    });
  } finally {
    closeSync(file);
  }
  console.log(`The database: ${path}, ${(statSync(path).size / 1_000_000).toFixed(1)} MB.`);

  compose([
    'run',
    '--rm',
    '--no-deps',
    '-v',
    `${join(SHOW_DIR, 'copy-buckets.mjs')}:/show/copy-buckets.mjs:ro`,
    '-v',
    `${folder}:/backup`,
    '--entrypoint',
    'node',
    'job',
    '/show/copy-buckets.mjs',
    'out',
    '/backup/buckets',
  ]);
  console.log(`\nDone. Restore: docs/development.md, "The show's environment".`);
}

function candidates() {
  const { cityId, outline } = area();
  const ring = outline.coordinates[0] ?? [];
  const wkt = `POLYGON((${ring.map(([longitude, latitude]) => `${String(longitude)} ${String(latitude)}`).join(', ')}))`;
  const query = `
    with last_run as (
      select run_id from places.popularity_run
      where city_id = '${cityId.replace(/'/g, "''")}' and finished_at is not null
      order by finished_at desc limit 1
    )
    select coalesce(json_agg(row_to_json(c) order by c.popularity desc, c.place_id), '[]'::json)
    from (
      select p.place_id::text as place_id, p.tags->>'wikidata' as item, p.kind_id as kind,
             p.key_place, pp.value as popularity,
             (select n.name from places.place_name n where n.place_id = p.place_id and n.locale = 'ru') as name_ru,
             (select n.name from places.place_name n where n.place_id = p.place_id and n.locale = 'en') as name_en,
             round(st_y(p.location)::numeric, 6) as latitude, round(st_x(p.location)::numeric, 6) as longitude
      from places.place p
      join places.place_popularity pp on pp.place_id = p.place_id and pp.run_id = (select run_id from last_run)
      where p.city_id = '${cityId.replace(/'/g, "''")}' and p.key_place is not null and not p.hidden
        and st_within(p.location, st_geomfromtext('${wkt}', 4326))
    ) c`;
  compose([
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'promenade',
    '-d',
    'promenade',
    '-At',
    '-c',
    query,
  ]);
}

const [command, ...rest] = process.argv.slice(2);
switch (command) {
  case 'up':
    await up(rest);
    break;
  case 'prepare':
    prepare();
    break;
  case 'backup':
    backup(rest[0]);
    break;
  case 'candidates':
    candidates();
    break;
  default:
    console.error(
      'Usage: node scripts/show.mjs <up [--refresh-city] | prepare | backup [<folder>] | candidates>',
    );
    process.exit(2);
}
