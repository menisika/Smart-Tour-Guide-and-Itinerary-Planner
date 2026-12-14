import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type OsmJsonElement, osmPbfOf } from '../../sources/testing/osm-pbf-writer.ts';

/**
 * The Sources of the fixed town as its gathering reads them
 * (`fixtures/small-fixed-city/sources`; S1.3-04): every Place of its seed
 * drawn as an object of the map, with the unnamed artwork, its Wikidata, and
 * the decisions its Curator made, beside the gathering file of its invented
 * country and the index of answers its doubles serve.
 */
const fixturesDir = join(import.meta.dirname, '../../../../../../fixtures');
export const townDir = join(fixturesDir, 'small-fixed-city');
export const townSourcesDir = join(townDir, 'sources');
export const townSeedDir = join(townDir, 'seed');
export const townGatheringFile = join(townSourcesDir, 'gathering.json');
export const townRecordings = join(townSourcesDir, 'recordings.json');
export const townDecisionsFile = join(townSourcesDir, 'curator-decisions.json');
/**
 * The town's extract as a file: its Places with the streets of
 * `small-fixed-city/streets`, written from the elements and compared with
 * them byte for byte. After a change of the elements, write it again:
 *
 *     UPDATE_TOWN_EXTRACT=1 pnpm vitest run town-sources
 */
export const townExtractFile = join(townSourcesDir, 'town.osm.pbf');

function elementsOf(path: string): OsmJsonElement[] {
  return (JSON.parse(readFileSync(path, 'utf8')) as { elements: OsmJsonElement[] }).elements;
}

/** Every element of the town's extract: its Places, then its streets. */
export function townElements(): OsmJsonElement[] {
  return [
    ...elementsOf(join(townSourcesDir, 'town.osm.json')),
    ...elementsOf(join(townDir, 'streets/streets.osm.json')),
  ];
}

/** The town's extract as the bytes of a `.osm.pbf` file. */
export function townExtract(elements: readonly OsmJsonElement[] = townElements()): Uint8Array {
  return osmPbfOf(elements);
}
