import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { City, CityBlob } from '@promenade/contracts';
import { beforeAll, describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import type { NetworkPlace } from '../city-build/city-build.api.ts';
import { PedestrianNetworkBuilder } from '../city-build/graph/pedestrian-network-builder.ts';
import type { StreetExtractSource } from '../city-build/graph/street-extract.ts';
import { StreetExtractFile } from '../city-build/graph/street-extract-file.ts';
import { readSeed } from '../seed/seed-files.ts';
import type { ExtractDatabaseSettings } from '../sources/extract-database.ts';
import { EXTRACT_ROLE, ExtractStreets } from '../sources/extract-streets.ts';
import { MapConnector } from '../sources/map/map-connector.ts';
import { defaultSourceClientSettings, SourceClient } from '../sources/source-client.ts';
import { RecordedSourceAnswers, SourceRecordingsError } from '../sources/source-recordings.ts';
import { SourceRuns } from '../sources/source-runs.ts';
import { ManualClock } from '../sources/testing/fake-sources.ts';
import {
  fixedTownStreetsFile,
  testExtractDatabaseSettings,
} from '../sources/testing/fixed-town-extract.ts';
import { InMemorySourceLedger } from '../sources/testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { gatheringFiles } from './gathering-files.ts';
import {
  townExtract,
  townExtractFile,
  townGatheringFile,
  townRecordings,
  townSeedDir,
} from './testing/town-sources.ts';

/**
 * The Sources of the fixed town as its gathering reads them
 * (`fixtures/small-fixed-city/sources`; S1.3-04): the extract its map double
 * serves is what its elements give, byte for byte; the graph and the matrix
 * built from the snapshot of its map Source are those the hand-drawn streets
 * give (S1.3-03); and its recorded answers serve the map and Wikidata, and
 * nothing else.
 *
 * After a change of the elements, write the extract again:
 *
 *     UPDATE_TOWN_EXTRACT=1 pnpm vitest run town-sources
 */
const seed = await readSeed(townSeedDir);
const [onlyCity] = seed.cities;
if (onlyCity === undefined) throw new Error('The seed holds no city.');
const town: City = onlyCity;
const places: NetworkPlace[] = seed.places.map((place) => ({
  placeId: place.key,
  location: place.location,
}));

describe('the extract of the fixed town its gathering reads', () => {
  it('is what the elements give, byte for byte', async () => {
    const bytes = townExtract();
    if (process.env['UPDATE_TOWN_EXTRACT'] === '1') await writeFile(townExtractFile, bytes);
    expect(Buffer.from(bytes).equals(await readFile(townExtractFile))).toBe(true);
  });
});

/** The bytes of the graph, its nodes and its matrix, built from the streets a source gives. */
async function networkFrom(streets: StreetExtractSource): Promise<Uint8Array[]> {
  const files = new InMemoryObjectStore();
  const built = await new PedestrianNetworkBuilder(files, streets).buildNetwork({
    city: town,
    travelMode: 'foot',
    places,
    cutOffSeconds: 2700,
  });
  if (built.outcome !== 'built') throw new Error(`The town was not built: ${built.outcome}.`);
  const bytesOf = async (blob: CityBlob): Promise<Uint8Array> => {
    const stored = await files.get(blob);
    if (stored === null) throw new Error(`The store holds no ${blob.key}.`);
    return stored.content;
  };
  return [await bytesOf(built.graph), await bytesOf(built.nodes), await bytesOf(built.matrix)];
}

describe('the map Source of the fixed town, from its double', () => {
  let settings: ExtractDatabaseSettings;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
  });

  it('feeds the graph and the matrix the hand-drawn streets feed, byte for byte', async () => {
    const { file } = await gatheringFiles.read(townGatheringFile);
    const snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-town-')));
    snapshots.serve(file.extract.address, new Uint8Array(await readFile(townExtractFile)));
    const ledger = new InMemorySourceLedger();
    const connector = new MapConnector(
      {
        sourceId: file.extract.sourceId,
        extract: {
          address: file.extract.address,
          upstreamDate: file.extract.upstreamDate,
          licence: file.extract.licence,
        },
        languages: file.languages,
        embankmentWords: file.embankmentWords,
      },
      snapshots,
      () => Promise.resolve(settings),
    );

    const run = await new SourceRuns({ snapshots, ledger }).run(connector, {
      areaId: file.regionId,
      boundary: file.boundary,
    });
    if (run.state !== 'succeeded') throw new Error(run.failure);
    const [extract] = run.fullCopies;
    // As the gathering records it for the cities whose streets its extract gives.
    for (const cityId of file.streetsFor) {
      await snapshots.recordCityInput(cityId, EXTRACT_ROLE, extract?.snapshotId ?? '');
    }

    expect(file.streetsFor).toEqual([town.cityId]);
    const fromSnapshot = await networkFrom(
      new ExtractStreets(
        snapshots,
        {
          streetsOf: () => Promise.reject(new Error('The streets file was read.')),
          identityOf: () => Promise.reject(new Error('The streets file was read.')),
        },
        () => Promise.resolve(settings),
      ),
    );
    const fromFixture = await networkFrom(new StreetExtractFile(fixedTownStreetsFile));
    expect(fromSnapshot).toEqual(fromFixture);
    // Every Place of the seed, and the unnamed artwork beside them.
    expect(run.records).toHaveLength(seed.places.length + 1);
  }, 60_000);
});

describe('the recorded answers of the fixed town’s Sources', () => {
  it('serve the extract, its checksum and Wikidata whatever it is asked, and nothing else', async () => {
    const { file } = await gatheringFiles.read(townGatheringFile);
    const answers = await RecordedSourceAnswers.read(townRecordings);
    const client = new SourceClient(
      answers.fetch,
      { ...defaultSourceClientSettings, userAgent: 'promenade-tests/1' },
      new ManualClock(),
    );
    const extract = new Uint8Array(
      await (await client.send('a-source', file.extract.address)).arrayBuffer(),
    );
    expect(Buffer.from(extract).equals(await readFile(townExtractFile))).toBe(true);
    const checksum = await (
      await client.send('a-source', file.extract.checksumAddress ?? '')
    ).text();
    expect(checksum.split(/\s+/)[0]).toBe(createHash('md5').update(extract).digest('hex'));

    const query = await client.send(
      'wikidata',
      'https://query-next.wikidata.org/sparql?query=SELECT%20%3Fitem',
    );
    expect(((await query.json()) as { results: unknown }).results).toBeDefined();
    const entities = await client.send(
      'wikidata',
      'https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q1&format=json',
    );
    expect(((await entities.json()) as { entities: unknown }).entities).toBeDefined();

    await expect(
      client.send('wikidata', 'https://www.wikidata.org/w/api.php?action=query'),
    ).rejects.toThrow('answered 404');
    await expect(client.send('a-source', 'https://extracts.example.test/other')).rejects.toThrow(
      'answered 404',
    );
  });

  it('refuse an index that answers an address twice, or names no file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-recordings-'));
    const twice = join(dir, 'twice.json');
    const answer = { address: 'https://source.example.test/a', md5Of: 'twice.json' };
    await writeFile(twice, JSON.stringify({ answers: [answer, answer] }));
    await expect(RecordedSourceAnswers.read(twice)).rejects.toThrow('is answered twice');
    const nameless = join(dir, 'nameless.json');
    await writeFile(
      nameless,
      JSON.stringify({ answers: [{ address: 'https://source.example.test/a' }] }),
    );
    await expect(RecordedSourceAnswers.read(nameless)).rejects.toBeInstanceOf(
      SourceRecordingsError,
    );
  });
});
