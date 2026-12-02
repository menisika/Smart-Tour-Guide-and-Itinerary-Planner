/// <reference types="node" />
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  addressOf,
  boxOf,
  creditOf,
  extractArguments,
  localStore,
  recordOf,
  recordText,
  requestOf,
  uploadArguments,
} from '../../scripts/map-test-area/area.mjs';

/**
 * The script that cuts a test area of the map into a fixture
 * (`scripts/map-test-area`). The area is its parameter; the boxes below lie in
 * no city.
 */
const FIXTURE = '/fixtures/test-area.pmtiles';
const BUILD = 'https://builds.example/20990101.pmtiles';
const asked = (...argv: string[]) => requestOf(argv, {}, FIXTURE);

describe('what the script is asked for', () => {
  it('cuts the area it is given out of the archive it is given, into the fixture', () => {
    const request = asked('--bbox', '2.001,1.002,2.011,1.009', '--source', BUILD);

    expect(request).toEqual({
      box: [2.001, 1.002, 2.011, 1.009],
      source: BUILD,
      minZoom: 14,
      maxZoom: 15,
      out: FIXTURE,
      put: null,
      tool: 'pmtiles',
    });
    expect(extractArguments(request)).toEqual([
      'extract',
      BUILD,
      FIXTURE,
      '--bbox=2.001,1.002,2.011,1.009',
      '--minzoom=14',
      '--maxzoom=15',
    ]);
  });

  it('takes the archive and the tool from the variables the API reads them from', () => {
    const request = requestOf(
      ['--bbox', '-0.01,-0.01,0.01,0.01', '--minzoom', '12', '--out', 'cut.pmtiles'],
      { CITY_MAP_SOURCE: '/archives/build.pmtiles', PMTILES_BIN: '/opt/pmtiles' },
      FIXTURE,
    );

    expect(request.source).toBe('/archives/build.pmtiles');
    expect(request.tool).toBe('/opt/pmtiles');
    expect(request.minZoom).toBe(12);
    expect(request.out).toBe('cut.pmtiles');
  });

  it.each([
    [[], /--bbox/],
    [['--bbox', '2,1,2.01'], /four numbers/],
    [['--bbox', '2,1,east,1.01'], /must be a number/],
    [['--bbox', '2.01,1,2,1.01'], /no area/],
    [['--bbox', '2,1.01,2.01,1'], /no area/],
    [['--bbox', '179.99,1,180.01,1.01'], /outside the map/],
    [['--bbox', '2,1,2.5,1.01'], /small/],
    [['--bbox', '2,1,2.01,1.01', '--maxzoom', '16'], /zooms/],
    [['--bbox', '2,1,2.01,1.01', '--minzoom', '15', '--maxzoom', '14'], /zooms/],
    [['--bbox', '2,1,2.01,1.01', '--area', 'somewhere'], /not an option/],
    [['--bbox'], /needs a value/],
  ] as const)('refuses %j', (argv, message) => {
    expect(() => asked('--source', BUILD, ...argv)).toThrow(message);
  });

  it('refuses to cut from nowhere', () => {
    expect(() => requestOf(['--bbox', '2,1,2.01,1.01'], {}, FIXTURE)).toThrow(/CITY_MAP_SOURCE/);
  });

  it('reads a box of four numbers, west first', () => {
    expect(boxOf(' 2 , 1 ,2.01, 1.01')).toEqual([2, 1, 2.01, 1.01]);
  });
});

describe('putting the fixture into the public bucket of the local environment', () => {
  it('is asked for with `--put`, under a key of its own', () => {
    expect(asked('--bbox', '2,1,2.01,1.01', '--source', BUILD, '--put').put).toBe(
      'map-test-area/test-area.pmtiles',
    );
    expect(
      asked('--bbox', '2,1,2.01,1.01', '--put', 'map-test-area/another.pmtiles', '--source', BUILD)
        .put,
    ).toBe('map-test-area/another.pmtiles');
  });

  it('uses the bucket of the compose environment, and whatever the variables of the API say instead', () => {
    expect(localStore({})).toEqual({
      endpoint: 'http://127.0.0.1:8333',
      bucket: 'promenade-public',
      publicBaseUrl: 'http://localhost:8333/promenade-public',
      accessKeyId: 'promenade-local',
      secretAccessKey: 'promenade-local-secret',
    });
    const moved = localStore({
      PROMENADE_OBJECT_STORAGE_PORT: '9333',
      OBJECT_STORE_PUBLIC_BUCKET: 'another-public',
    });
    expect(moved.endpoint).toBe('http://127.0.0.1:9333');
    expect(moved.publicBaseUrl).toBe('http://localhost:9333/another-public');
  });

  it('hands the tool the bucket, and the keys in the variables it reads them from', () => {
    const store = localStore({});
    const { args, env } = uploadArguments(FIXTURE, 'map-test-area/test-area.pmtiles', store);

    expect(args.slice(0, 3)).toEqual(['upload', FIXTURE, 'map-test-area/test-area.pmtiles']);
    const bucket = new URL((args[3] ?? '').replace('--bucket=', ''));
    expect(bucket.protocol).toBe('s3:');
    expect(bucket.host).toBe('promenade-public');
    expect(bucket.searchParams.get('endpoint')).toBe('http://127.0.0.1:8333');
    expect(bucket.searchParams.get('use_path_style')).toBe('true');
    expect(env).toEqual({
      AWS_ACCESS_KEY_ID: 'promenade-local',
      AWS_SECRET_ACCESS_KEY: 'promenade-local-secret',
    });
    // The keys travel in the environment of the tool, never on its command line.
    expect(args.join(' ')).not.toContain('promenade-local-secret');
  });

  it('says where the map then reads it from', () => {
    expect(addressOf(localStore({}), 'map-test-area/test-area.pmtiles')).toBe(
      'http://localhost:8333/promenade-public/map-test-area/test-area.pmtiles',
    );
  });
});

describe('the record beside a fixture', () => {
  it('says what the fixture holds and how to cut it again, and credits its data in plain words', () => {
    const request = asked('--bbox', '2.001,1.002,2.011,1.009', '--source', BUILD);

    expect(
      recordOf(request, {
        attribution:
          '<a href="https://data.example/copyright" target="_blank">&copy; The Mappers</a>',
      }),
    ).toMatchObject({
      bounds: [2.001, 1.002, 2.011, 1.009],
      minZoom: 14,
      maxZoom: 15,
      source: BUILD,
      attribution: '© The Mappers',
    });
  });

  it('is written as JSON a person reads, the bounds on one line', () => {
    const record = recordOf(asked('--bbox', '2.001,1.002,2.011,1.009', '--source', BUILD), {});
    const text = recordText(record);

    expect(JSON.parse(text)).toEqual(record);
    expect(text).toContain('  "bounds": [2.001, 1.002, 2.011, 1.009],\n');
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('credits nobody when the archive states nobody', () => {
    expect(creditOf(undefined)).toBe('');
    expect(creditOf(42)).toBe('');
  });

  it('describes the committed fixture: an area small enough to cut, with a credit to show', () => {
    const record = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../scripts/map-test-area/fixture/test-area.json', import.meta.url),
        ),
        'utf8',
      ),
    ) as { bounds: number[]; attribution: string; minZoom: number; maxZoom: number };

    expect(boxOf(record.bounds.join(','))).toEqual(record.bounds);
    expect(record.attribution).not.toBe('');
    expect(record.attribution).not.toMatch(/[<>&]/);
    expect(record.minZoom).toBeLessThanOrEqual(record.maxZoom);
  });
});

/**
 * The script itself, with the real tool: it runs where the tool is —
 * `PMTILES_BIN` names it, or it is on the path — and is skipped elsewhere, as
 * the cutter of the API is. It cuts out of the committed fixture, so it needs
 * no network.
 */
const SCRIPT = fileURLToPath(new URL('../../scripts/map-test-area/cut.mjs', import.meta.url));
const COMMITTED = fileURLToPath(
  new URL('../../scripts/map-test-area/fixture/test-area.pmtiles', import.meta.url),
);
/** A variable of the environment the tests were started in; `undefined` when it is not set. */
function given(name: string): string | undefined {
  const value: unknown = process.env[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
const TOOL = given('PMTILES_BIN') ?? 'pmtiles';
const toolRuns = spawnSync(TOOL, ['version'], { stdio: 'ignore' }).status === 0;

describe.skipIf(!toolRuns)('the script, with the pmtiles tool', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'promenade-map-test-area-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('cuts an area out of an archive and writes its record beside it', () => {
    const whole = JSON.parse(readFileSync(COMMITTED.replace(/\.pmtiles$/, '.json'), 'utf8')) as {
      bounds: [number, number, number, number];
      attribution: string;
    };
    const [west, south, east, north] = whole.bounds;
    // The south-west quarter of the fixture: whichever area the fixture holds.
    const quarter = [west, south, (west + east) / 2, (south + north) / 2];
    const out = join(folder, 'quarter.pmtiles');

    execFileSync(
      process.execPath,
      [SCRIPT, '--bbox', quarter.join(','), '--source', COMMITTED, '--maxzoom', '14', '--out', out],
      { env: { ...process.env, PMTILES_BIN: TOOL }, stdio: 'pipe' },
    );

    expect(existsSync(out)).toBe(true);
    const header = JSON.parse(
      execFileSync(TOOL, ['show', out, '--header-json'], { encoding: 'utf8' }),
    ) as { maxzoom: number };
    expect(header.maxzoom).toBe(14);
    const record = JSON.parse(readFileSync(join(folder, 'quarter.json'), 'utf8')) as {
      bounds: number[];
      attribution: string;
      source: string;
    };
    expect(record.bounds).toEqual(quarter);
    expect(record.source).toBe(COMMITTED);
    expect(record.attribution).toBe(whole.attribution);
  });

  it('says what is wrong and how it is used, and cuts nothing, when the area is missing', () => {
    const run = spawnSync(process.execPath, [SCRIPT, '--source', COMMITTED], { encoding: 'utf8' });

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('--bbox');
    expect(run.stderr).toContain('cut.mjs');
  });
});
