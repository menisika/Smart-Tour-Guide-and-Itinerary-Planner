// Copies the extract a city version was made from out of the object store
// (GET only) to the folder Valhalla builds its tiles from, after checking its
// hash against the manifest. Run through `walk.sh`.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { DATA_DIR, loadCity, readObject } from './city.ts';

const { values } = parseArgs({
  options: { city: { type: 'string' }, version: { type: 'string' }, name: { type: 'string', default: 'extract.osm.pbf' } },
});
if (values.city === undefined) {
  console.error('Usage: fetch-extract.ts --city <id> [--version <id>] [--name <file>]');
  process.exit(2);
}
const city = await loadCity(values.city, values.version);
const extract = city.manifest.inputs.find((input) => input.role === 'extract');
if (extract === undefined || extract.sha256 === null) throw new Error('The version records no extract.');

const bytes = await readObject('private', `sources/${extract.sourceId}/${extract.sha256}.pbf`, false);
const sha256 = createHash('sha256').update(bytes).digest('hex');
if (sha256 !== extract.sha256) throw new Error('The extract in the store is not the one the version records.');
const folder = join(DATA_DIR, 'valhalla', 'custom_files');
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, values.name), bytes);
console.log(`extract ${extract.snapshotId} (${bytes.byteLength} bytes) written to ${join(folder, values.name)}`);
