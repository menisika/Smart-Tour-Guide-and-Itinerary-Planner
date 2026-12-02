#!/usr/bin/env node
// @ts-check
/**
 * Cuts a small test area out of an archive of vector tiles — a published
 * Protomaps build, or any archive in its schema — into a fixture, and on
 * request puts the fixture into the public bucket of the local environment,
 * where the map of the application reads it by range requests.
 *
 *     node apps/mobile/scripts/map-test-area/cut.mjs \
 *       --bbox <west,south,east,north> --source <address of a build> [--put]
 *
 * The area is a parameter: this script names no place. `--help` lists the
 * options; README.md says what the fixture is for.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  addressOf,
  extractArguments,
  localStore,
  recordOf,
  recordText,
  requestOf,
  uploadArguments,
  USAGE,
} from './area.mjs';

const FIXTURE = fileURLToPath(new URL('./fixture/test-area.pmtiles', import.meta.url));

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

/** @type {import('./area.mjs').Request} */
let request;
try {
  request = requestOf(argv, process.env, FIXTURE);
} catch (error) {
  console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  process.exit(1);
}

/**
 * @param {string[]} args @param {Record<string, string>} [env]
 * @param {'inherit' | 'pipe'} [output]
 */
function tool(args, env = {}, output = 'inherit') {
  try {
    return execFileSync(request.tool, args, {
      env: { ...process.env, ...env },
      stdio: ['ignore', output, 'inherit'],
      encoding: 'utf8',
    });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      console.error(
        `The pmtiles tool "${request.tool}" cannot be run. Name it with PMTILES_BIN, or put it on the path (docs/development.md, "The map").`,
      );
      process.exit(1);
    }
    throw error;
  }
}

mkdirSync(dirname(request.out), { recursive: true });
tool(extractArguments(request));

const metadata = JSON.parse(tool(['show', request.out, '--metadata'], {}, 'pipe') || '{}');
const record = request.out.replace(/\.pmtiles$/, '') + '.json';
writeFileSync(record, recordText(recordOf(request, metadata)));
console.log(`Cut ${statSync(request.out).size} bytes into ${request.out}, described in ${record}.`);

if (request.put !== null) {
  const store = localStore(process.env);
  const upload = uploadArguments(request.out, request.put, store);
  tool(upload.args, upload.env);
  console.log(`Put into the public bucket: ${addressOf(store, request.put)}`);
}
