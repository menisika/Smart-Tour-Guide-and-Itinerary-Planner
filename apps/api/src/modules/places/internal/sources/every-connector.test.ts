import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { DuckDbQRankReader } from '../popularity/connectors/qrank-file.ts';
import { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import { openBaseConnectors } from '../popularity/popularity.providers.ts';
import { PopularityService } from '../popularity/popularity.service.ts';
import { InMemoryPopularityPlaces } from '../popularity/testing/in-memory-popularity-places.ts';
import { InMemoryPopularityStore } from '../popularity/testing/in-memory-popularity-store.ts';
import { inventedTown, townSources } from '../popularity/testing/invented-town.ts';
import { readSeed } from '../seed/seed-files.ts';
import { MapConnector, mapSourceOfCity } from './map/map-connector.ts';
import type { SourceArea } from './source-connector.ts';
import type { SourceRunLine } from './source-ledger.ts';
import type { SourceRecord } from './source-records.ts';
import { SourceRuns } from './source-runs.ts';
import { sourceClientOf } from './testing/fake-sources.ts';
import {
  fixedTownCityFile,
  fixedTownExtractFile,
  testExtractDatabaseSettings,
} from './testing/fixed-town-extract.ts';
import { InMemorySourceLedger } from './testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';
import { TOWN_WIKIDATA_SETTINGS, wikidataOfTown } from './testing/wikidata-of-town.ts';
import { WikidataConnector } from './wikidata/wikidata-connector.ts';

/**
 * Every connector — the map, Wikidata and each Source of popularity — run
 * against its double on the one framework: each run writes a snapshot and
 * one line of the ledger, and every record it keeps carries its Source, its
 * licence and its retrieval reference (S1.3-03, "Done when").
 */
const fixtures = join(import.meta.dirname, '../../../../../fixtures');
const [town] = (await readSeed(join(fixtures, 'small-fixed-city/seed'))).cities;
if (town === undefined) throw new Error('The seed holds no city.');
const area: SourceArea = { areaId: town.cityId, boundary: town.boundary };

describe('every connector against its double', () => {
  const ledger = new InMemorySourceLedger();
  /** The runs each Source was run by: they read its records back from where they were kept. */
  const runsOf = new Map<string, SourceRuns>();
  let lines: readonly SourceRunLine[];

  beforeAll(async () => {
    const city = fixedTownCityFile();
    const settings = await testExtractDatabaseSettings();

    // The map and Wikidata, over the fixed town.
    const snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-all-')));
    snapshots.serve(city.extract.address, new Uint8Array(await readFile(fixedTownExtractFile)));
    const wikidata = sourceClientOf(wikidataOfTown());
    const runs = new SourceRuns({ snapshots, ledger, tally: (one) => wikidata.tally(one) });
    const map = new MapConnector(mapSourceOfCity(city), snapshots, () => Promise.resolve(settings));
    const items = new WikidataConnector(TOWN_WIKIDATA_SETTINGS, new WikimediaClient(wikidata));
    for (const outcome of [await runs.run(map, area), await runs.run(items, area)]) {
      if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
      runsOf.set(outcome.line.sourceId, runs);
    }

    // The Sources of popularity, over the Places of the invented town, through the network double.
    const popularity = sourceClientOf(townSources());
    const through = new InMemorySourceSnapshots(
      await mkdtemp(join(tmpdir(), 'promenade-all-')),
    ).throughNetwork((address, init) =>
      popularity.send(init.sourceId, address, { headers: init.headers }),
    );
    const popularityRuns = new SourceRuns({
      snapshots: through,
      ledger,
      tally: (one) => popularity.tally(one),
    });
    const invented = inventedTown();
    const connectors = openBaseConnectors(
      new WikimediaClient(popularity),
      through,
      new DuckDbQRankReader(),
    );
    await new PopularityService(
      new InMemoryPopularityStore(),
      new InMemoryPopularityPlaces().set(invented.cityId, invented.places, invented.cityNames),
      connectors,
      undefined,
      undefined,
      popularityRuns,
    ).refreshCity(invented.cityId);
    for (const connector of connectors) runsOf.set(connector.sourceId, popularityRuns);

    lines = await ledger.lines();
  }, 120_000);

  it('runs each of them once, and each run succeeds with one line and one snapshot', () => {
    expect(lines.map((one) => one.sourceId).sort()).toEqual(
      [
        fixedTownCityFile().extract.sourceId,
        'wikidata',
        'osm-tags',
        'qrank',
        'wikidata-heritage',
        'wikidata-languages',
        'wikivoyage-listings',
      ].sort(),
    );
    for (const line of lines) {
      expect(line.state).toBe('succeeded');
      expect(line.snapshotId).not.toBeNull();
      expect(line.records?.fetched).toBeGreaterThan(0);
    }
  });

  it('keeps records that each carry their Source, licence and retrieval reference', async () => {
    for (const line of lines) {
      const inForce = await runsOf
        .get(line.sourceId)
        ?.inForce<SourceRecord>(line.sourceId, line.areaId);
      expect(inForce?.snapshot.snapshotId).toBe(line.snapshotId);
      for (const record of inForce?.records ?? []) {
        expect(record.sourceId).toBe(line.sourceId);
        expect(record.licence).toEqual(line.licence);
        expect(record.licence.name).toMatch(/^(ODbL-1\.0|CC0-1\.0|CC-BY-SA-4\.0)$/);
        expect(record.retrieval.address.length).toBeGreaterThan(0);
        expect(record.retrieval.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // How to fetch it again: the dated extract kept whole, the revision of the item, or
        // the file the Source of popularity read — the base itself for the tags of the map.
        if (record.type === 'map-object') {
          expect(record.retrieval.upstreamDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(record.retrieval.snapshotId).not.toBeNull();
        } else if (record.type === 'wikidata-item') {
          expect(record.retrieval.revision).toMatch(/^\d+$/);
        } else if (record.sourceId === 'osm-tags') {
          expect(record.retrieval.address).toBe('derived:places-base');
        } else {
          expect(record.retrieval.snapshotId).not.toBeNull();
        }
      }
    }
  });

  it('writes the licence each Source has: ODbL for the map, CC0 for Wikidata and QRank', () => {
    const licenceOf = (sourceId: string) =>
      lines.find((one) => one.sourceId === sourceId)?.licence.name;
    expect(licenceOf(fixedTownCityFile().extract.sourceId)).toBe('ODbL-1.0');
    expect(licenceOf('wikidata')).toBe('CC0-1.0');
    expect(licenceOf('qrank')).toBe('CC0-1.0');
    expect(licenceOf('wikidata-heritage')).toBe('CC0-1.0');
    expect(licenceOf('wikivoyage-listings')).toBe('CC-BY-SA-4.0');
    expect(licenceOf('osm-tags')).toBe('ODbL-1.0');
  });
});
