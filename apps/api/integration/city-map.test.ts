import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe } from 'vitest';

import { describeCityMapCutter } from '../src/modules/places/internal/city-build/map/testing/city-map-cutter.suite.ts';
import {
  SHALLOWER_TOWN_ARCHIVE,
  TOWN_ARCHIVE,
} from '../src/modules/places/internal/city-build/map/testing/fixture-archives.ts';
import { seedCitiesSchema } from '../src/modules/places/internal/seed-format.ts';
import { S3ObjectStore } from '../src/ports/object-store/s3-object-store.adapter.ts';

/**
 * The cut of the fixed town's map with the real `pmtiles` tool, into the
 * public bucket of the compose object storage, and read back from it over
 * HTTP by ranges — the map half of the "Done when" of S1.1-06.
 *
 * It needs the tool, as the comparison of the engines needs Hermes: put it on
 * the PATH or name it in `PMTILES_BIN`. Without it the suite is skipped, and
 * the tool is exercised inside the image by the job `fixed-city`.
 */
const tool = process.env['PMTILES_BIN'] ?? 'pmtiles';
const toolIsThere = spawnSync(tool, ['version']).status === 0;

const endpoint =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

const fixturesDir = join(import.meta.dirname, '../fixtures');
const archivePath = (fileName: string): string => join(fixturesDir, 'map-archives', fileName);

describe.skipIf(!toolIsThere)('the base map of the fixed town in the public bucket', () => {
  const [town] = seedCitiesSchema.parse(
    JSON.parse(readFileSync(join(fixturesDir, 'small-fixed-city/seed/cities.json'), 'utf8')),
  );
  if (town === undefined) throw new Error('The seed holds no city.');

  const source = archivePath(TOWN_ARCHIVE.fileName);
  const otherSource = archivePath(SHALLOWER_TOWN_ARCHIVE.fileName);

  describeCityMapCutter({
    files: new S3ObjectStore({
      endpoint,
      linkEndpoint: endpoint,
      region: 'auto',
      accessKeyId: 'promenade-local',
      secretAccessKey: 'promenade-local-secret',
      publicBucket: 'promenade-public',
      privateBucket: 'promenade-private',
      publicBaseUrl: `${endpoint}/promenade-public`,
    }),
    tool,
    city: town,
    source: { path: source, bytes: readFileSync(source) },
    otherSource: { path: otherSource, bytes: readFileSync(otherSource) },
    missingSource: archivePath('no-such-archive.pmtiles'),
    publicLinksAreServed: true,
  });
});
