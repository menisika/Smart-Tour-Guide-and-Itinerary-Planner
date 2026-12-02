// @ts-check
/**
 * What `cut.mjs` is asked for and what it asks of the `pmtiles` tool, as
 * functions of their inputs: the script itself only runs them.
 *
 * The area is a parameter. No place is named here or in a test: which piece
 * of the world a fixture holds is written in the record beside the fixture,
 * which is data.
 */

/**
 * @typedef {readonly [west: number, south: number, east: number, north: number]} Box
 *
 * @typedef {object} Request
 * @property {Box} box the area, in degrees
 * @property {string} source the address or the path of the archive it is cut from
 * @property {number} minZoom
 * @property {number} maxZoom
 * @property {string} out the file the cut is written to
 * @property {string | null} put the key it is also put under in the public bucket of the local environment
 * @property {string} tool the `pmtiles` tool
 *
 * @typedef {object} Store the public bucket of the local environment
 * @property {string} endpoint its S3 interface
 * @property {string} bucket
 * @property {string} publicBaseUrl where a browser or a phone reads the bucket
 * @property {string} accessKeyId
 * @property {string} secretAccessKey
 */

/** The deepest zoom of a published build (ADR-0008, point 1). */
const DEEPEST_ZOOM = 15;
/** A test area is small: about three kilometres a side at the most, at the equator. */
const WIDEST_SIDE = 0.03;

export const USAGE = `Cuts a small test area out of an archive of vector tiles, into a fixture.

  node apps/mobile/scripts/map-test-area/cut.mjs --bbox <west,south,east,north> [options]

  --bbox <w,s,e,n>   the area, in degrees; at most ${WIDEST_SIDE}° a side
  --source <address> the archive to cut from: an address or a path
                     (default: $CITY_MAP_SOURCE)
  --minzoom <n>      the shallowest zoom kept (default: 14)
  --maxzoom <n>      the deepest zoom kept (default: ${DEEPEST_ZOOM})
  --out <file>       where the cut is written (default: the fixture of this folder)
  --put [key]        also put it into the public bucket of the local environment
                     (default key: map-test-area/test-area.pmtiles)

The tool is $PMTILES_BIN, or \`pmtiles\` on the path.`;

/** @param {string} text @param {string} name */
function number(text, name) {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) {
    throw new Error(`${name} must be a number, and "${text}" is not one.`);
  }
  return value;
}

/**
 * @param {string | undefined} text
 * @returns {Box}
 */
export function boxOf(text) {
  if (text === undefined) throw new Error('--bbox <west,south,east,north> says which area to cut.');
  const parts = text.split(',');
  if (parts.length !== 4) {
    throw new Error(`--bbox takes four numbers — west,south,east,north — and got "${text}".`);
  }
  const [west, south, east, north] = /** @type {[number, number, number, number]} */ (
    parts.map((part) => number(part, '--bbox'))
  );
  if (west < -180 || east > 180 || south < -85 || north > 85) {
    throw new Error(`--bbox ${text} lies outside the map of the world.`);
  }
  if (west >= east || south >= north) {
    throw new Error(`--bbox ${text} is not west,south,east,north: it has no area.`);
  }
  if (east - west > WIDEST_SIDE || north - south > WIDEST_SIDE) {
    throw new Error(
      `--bbox ${text} is wider than ${WIDEST_SIDE}° a side: a test area is small, so that its fixture is.`,
    );
  }
  return [west, south, east, north];
}

/**
 * @param {readonly string[]} argv the arguments after the name of the script
 * @param {Readonly<Record<string, string | undefined>>} env
 * @param {string} fixture the default of `--out`
 * @returns {Request}
 */
export function requestOf(argv, env, fixture) {
  /** @type {Map<string, string | true>} */
  const given = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index] ?? '';
    if (!name.startsWith('--')) throw new Error(`"${name}" is not an option.`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      given.set(name, true);
    } else {
      given.set(name, value);
      index += 1;
    }
  }
  const known = ['--bbox', '--source', '--minzoom', '--maxzoom', '--out', '--put'];
  for (const name of given.keys()) {
    if (!known.includes(name)) throw new Error(`"${name}" is not an option.`);
  }
  /** @param {string} name */
  const text = (name) => {
    const value = given.get(name);
    if (value === true) throw new Error(`${name} needs a value.`);
    return value;
  };

  const source = text('--source') ?? env['CITY_MAP_SOURCE'];
  if (source === undefined || source === '') {
    throw new Error(
      '--source <address or path>, or CITY_MAP_SOURCE, says which archive to cut from.',
    );
  }
  const minZoom = number(text('--minzoom') ?? '14', '--minzoom');
  const maxZoom = number(text('--maxzoom') ?? String(DEEPEST_ZOOM), '--maxzoom');
  if (
    !Number.isInteger(minZoom) ||
    !Number.isInteger(maxZoom) ||
    minZoom < 0 ||
    minZoom > maxZoom ||
    maxZoom > DEEPEST_ZOOM
  ) {
    throw new Error(
      `The zooms run from 0 to ${DEEPEST_ZOOM}, the shallowest first; got ${minZoom} to ${maxZoom}.`,
    );
  }
  const put = given.get('--put');
  return {
    box: boxOf(text('--bbox')),
    source,
    minZoom,
    maxZoom,
    out: text('--out') ?? fixture,
    put: put === undefined ? null : put === true ? 'map-test-area/test-area.pmtiles' : put,
    tool: env['PMTILES_BIN'] ?? 'pmtiles',
  };
}

/**
 * What `pmtiles` is run with to cut the area: it reads the archive by range
 * requests and takes only the tiles of the area.
 * @param {Request} request
 * @returns {string[]}
 */
export function extractArguments(request) {
  return [
    'extract',
    request.source,
    request.out,
    `--bbox=${request.box.join(',')}`,
    `--minzoom=${request.minZoom}`,
    `--maxzoom=${request.maxZoom}`,
  ];
}

/**
 * The public bucket of the local environment, as `compose.yaml` sets it up;
 * each value gives way to the variable the API reads the same thing from.
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {Store}
 */
export function localStore(env) {
  const port = env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333';
  const bucket = env['OBJECT_STORE_PUBLIC_BUCKET'] ?? 'promenade-public';
  return {
    endpoint: env['OBJECT_STORE_ENDPOINT'] ?? `http://127.0.0.1:${port}`,
    bucket,
    publicBaseUrl: env['OBJECT_STORE_PUBLIC_BASE_URL'] ?? `http://localhost:${port}/${bucket}`,
    accessKeyId: env['OBJECT_STORE_ACCESS_KEY_ID'] ?? 'promenade-local',
    secretAccessKey: env['OBJECT_STORE_SECRET_ACCESS_KEY'] ?? 'promenade-local-secret',
  };
}

/**
 * What `pmtiles` is run with to put the cut into the bucket, and the two
 * variables it reads the keys from.
 * @param {string} file @param {string} key @param {Store} store
 * @returns {{ args: string[], env: Record<string, string> }}
 */
export function uploadArguments(file, key, store) {
  const bucket = new URL(`s3://${store.bucket}`);
  bucket.searchParams.set('endpoint', store.endpoint);
  bucket.searchParams.set('region', 'auto');
  // The local store has one host for every bucket.
  bucket.searchParams.set('use_path_style', 'true');
  return {
    args: ['upload', file, key, `--bucket=${bucket.href}`],
    env: { AWS_ACCESS_KEY_ID: store.accessKeyId, AWS_SECRET_ACCESS_KEY: store.secretAccessKey },
  };
}

/** Where the cut is read from once it is in the bucket. @param {Store} store @param {string} key */
export function addressOf(store, key) {
  return `${store.publicBaseUrl.replace(/\/+$/, '')}/${key}`;
}

/**
 * A credit as plain text: a published build states it as a fragment of a web
 * page, and the map shows it as words (the API does the same for a city,
 * `map-attribution.ts`).
 * @param {unknown} stated
 */
export function creditOf(stated) {
  if (typeof stated !== 'string') return '';
  return stated
    .replace(/<[^>]*>/g, ' ')
    .replace(/&copy;/gi, '©')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The record written beside a fixture: what it holds and how it was cut, so
 * that a test reads the area from data and the cut can be made again.
 * @param {Request} request
 * @param {Readonly<Record<string, unknown>>} metadata the metadata of the cut archive
 */
export function recordOf(request, metadata) {
  return {
    about:
      'A test area of the map, cut by apps/mobile/scripts/map-test-area/cut.mjs. The tiles are data of the contributors named in "attribution".',
    bounds: [...request.box],
    minZoom: request.minZoom,
    maxZoom: request.maxZoom,
    source: request.source,
    attribution: creditOf(metadata['attribution']),
  };
}

/**
 * The record as the text of its file: JSON a person reads, with the four
 * numbers of the bounds on one line — the way the formatter of the
 * repository writes it, so that a fresh cut is not a formatting change.
 * @param {ReturnType<typeof recordOf>} record
 */
export function recordText(record) {
  const bounds = `[${record.bounds.join(', ')}]`;
  return `${JSON.stringify({ ...record, bounds: '<bounds>' }, null, 2).replace('"<bounds>"', bounds)}\n`;
}
