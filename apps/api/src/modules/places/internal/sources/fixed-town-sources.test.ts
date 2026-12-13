import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { City, CityBlob } from '@promenade/contracts';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import type { NetworkPlace } from '../city-build/city-build.api.ts';
import { PedestrianNetworkBuilder } from '../city-build/graph/pedestrian-network-builder.ts';
import type { StreetExtractSource } from '../city-build/graph/street-extract.ts';
import { StreetExtractFile } from '../city-build/graph/street-extract-file.ts';
import { readSeed } from '../seed/seed-files.ts';
import type { ExtractDatabaseSettings } from './extract-database.ts';
import { EXTRACT_ROLE, ExtractStreets } from './extract-streets.ts';
import {
  FixedTownFileMismatchError,
  FixedTownMapUnavailableError,
  FixedTownSources,
} from './fixed-town-sources.ts';
import { defaultSourceClientSettings, SourceClient } from './source-client.ts';
import { RecordedSourceAnswers, SourceRecordingsError } from './source-recordings.ts';
import { SourceRuns } from './source-runs.ts';
import { ManualClock } from './testing/fake-sources.ts';
import {
  fixedTownCityFile,
  fixedTownExtractFile,
  fixedTownStreetsFile,
  testExtractDatabaseSettings,
} from './testing/fixed-town-extract.ts';
import { InMemorySourceLedger } from './testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';

/**
 * The fixed town's graph and matrix built from the snapshot of its map
 * Source, which the town's double serves, are those built from the fixture
 * extract the city build read before, byte for byte (S1.3-03, "Done when").
 * `apps/api/integration/fixed-town-version.test.ts` builds the whole version
 * both ways against the compose services.
 */
const fixtures = join(import.meta.dirname, '../../../../../fixtures');
const [onlyCity, ...others] = (await readSeed(join(fixtures, 'small-fixed-city/seed'))).cities;
if (onlyCity === undefined || others.length > 0) throw new Error('The seed holds not one city.');
const town: City = onlyCity;
const places: NetworkPlace[] = (await readSeed(join(fixtures, 'small-fixed-city/seed'))).places.map(
  (place) => ({ placeId: place.key, location: place.location }),
);
const city = fixedTownCityFile();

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

const noFallback: StreetExtractSource = {
  streetsOf: () => Promise.reject(new Error('The streets file was read.')),
};

describe('the map Source of the fixed town, from its double', () => {
  let settings: ExtractDatabaseSettings;
  let snapshots: InMemorySourceSnapshots;
  let ledger: InMemorySourceLedger;
  let sources: FixedTownSources;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
  });

  beforeEach(async () => {
    snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-town-')));
    snapshots.serve(city.extract.address, new Uint8Array(await readFile(fixedTownExtractFile)));
    ledger = new InMemorySourceLedger();
    sources = new FixedTownSources({
      cityFile: () => Promise.resolve(city),
      runs: () => Promise.resolve({ runs: new SourceRuns({ snapshots, ledger }), snapshots }),
      extractDatabase: () => Promise.resolve(settings),
      base: { findCity: (cityId) => Promise.resolve(cityId === town.cityId ? town : null) },
    });
  });

  it('feeds the graph and the matrix the fixture extract fed, byte for byte', async () => {
    const report = await sources.gatherMap(town.cityId);
    const [input] = await snapshots.cityInputs(town.cityId);
    expect(input).toMatchObject({
      role: EXTRACT_ROLE,
      snapshot: { snapshotId: report.extractSnapshotId },
    });

    const fromSnapshot = await networkFrom(
      new ExtractStreets(snapshots, noFallback, () => Promise.resolve(settings)),
    );
    const fromFixture = await networkFrom(new StreetExtractFile(fixedTownStreetsFile));
    expect(fromSnapshot).toEqual(fromFixture);
    expect((await ledger.lines()).map((one) => one.state)).toEqual(['succeeded']);
  }, 60_000);

  it('keeps the extract in force when its double fails, and says so when there is none', async () => {
    const first = await sources.gatherMap(town.cityId);
    const failing = new FixedTownSources({
      cityFile: () =>
        Promise.resolve({
          ...city,
          extract: {
            ...city.extract,
            address: 'https://extracts.example.test/not-recorded.osm.pbf',
          },
        }),
      runs: () => Promise.resolve({ runs: new SourceRuns({ snapshots, ledger }), snapshots }),
      extractDatabase: () => Promise.resolve(settings),
      base: { findCity: () => Promise.resolve(town) },
    });
    const kept = await failing.gatherMap(town.cityId);
    expect(kept.line.state).toBe('failed');
    expect(kept.extractSnapshotId).toBe(first.extractSnapshotId);

    const empty = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-town-')));
    const never = new FixedTownSources({
      cityFile: () => Promise.resolve(city),
      runs: () =>
        Promise.resolve({ runs: new SourceRuns({ snapshots: empty, ledger }), snapshots: empty }),
      extractDatabase: () => Promise.resolve(settings),
      base: { findCity: () => Promise.resolve(town) },
    });
    await expect(never.gatherMap(town.cityId)).rejects.toBeInstanceOf(FixedTownMapUnavailableError);
  }, 60_000);

  it('refuses the file of another city', async () => {
    await expect(sources.gatherMap(`${town.cityId}-elsewhere`)).rejects.toBeInstanceOf(
      FixedTownFileMismatchError,
    );
  });
});

describe('the recorded answers of the fixed town’s Sources', () => {
  it('serve the extract and its checksum at the addresses of the town’s file, and nothing else', async () => {
    const answers = await RecordedSourceAnswers.read(join(fixtures, 'sources/recordings.json'));
    expect(answers.addresses()).toEqual(
      [city.extract.address, city.extract.checksumAddress ?? ''].sort(),
    );
    const client = new SourceClient(
      answers.fetch,
      { ...defaultSourceClientSettings, userAgent: 'promenade-tests/1' },
      new ManualClock(),
    );
    const extract = new Uint8Array(
      await (await client.send('a-source', city.extract.address)).arrayBuffer(),
    );
    expect(Buffer.from(extract).equals(await readFile(fixedTownExtractFile))).toBe(true);
    const checksum = await (
      await client.send('a-source', city.extract.checksumAddress ?? '')
    ).text();
    expect(checksum.split(/\s+/)[0]).toBe(createHash('md5').update(extract).digest('hex'));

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
