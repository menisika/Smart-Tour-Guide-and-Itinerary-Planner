import { mkdtemp } from 'node:fs/promises';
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
import type { ExtractDatabaseSettings } from './extract-database.ts';
import { EXTRACT_ROLE, ExtractStreets } from './extract-streets.ts';
import {
  fixedTownExtract,
  fixedTownStreetsFile,
  testExtractDatabaseSettings,
} from './testing/fixed-town-extract.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';

/**
 * The streets of a city read from the extract it records (ADR-0031,
 * point 16), on the small extract of an invented town: its streets are those
 * of the fixed town's fixture, and the graph built from them must be the one
 * the fixture gives, byte for byte.
 */
const townDir = join(import.meta.dirname, '../../../../../fixtures/small-fixed-city');
const seed = await readSeed(join(townDir, 'seed'));
const [onlyCity] = seed.cities;
if (onlyCity === undefined) throw new Error('The seed holds no city.');
const town: City = onlyCity;
const places: NetworkPlace[] = seed.places.map((place) => ({
  placeId: place.key,
  location: place.location,
}));

const EXTRACT_ADDRESS = 'https://extracts.example.test/town.osm.pbf';

/** The bytes of the graph, its nodes and its matrix, built from the streets a source gives. */
async function networkFrom(streets: StreetExtractSource): Promise<Uint8Array[]> {
  const files = new InMemoryObjectStore();
  const built = await new PedestrianNetworkBuilder(files, streets).buildNetwork({
    city: town,
    travelMode: 'foot',
    places,
    cutOffSeconds: 3600,
  });
  if (built.outcome !== 'built') throw new Error(`The town was not built: ${built.outcome}.`);
  const bytesOf = async (blob: CityBlob): Promise<Uint8Array> => {
    const stored = await files.get(blob);
    if (stored === null) throw new Error(`The store holds no ${blob.key}.`);
    return stored.content;
  };
  return [await bytesOf(built.graph), await bytesOf(built.nodes), await bytesOf(built.matrix)];
}

/** A source that fails the test when it is asked. */
const unused: StreetExtractSource = {
  streetsOf: () => Promise.reject(new Error('The fallback was asked.')),
  identityOf: () => Promise.reject(new Error('The fallback was asked.')),
};

describe('the streets of a city read from its extract', () => {
  let settings: ExtractDatabaseSettings;
  let snapshots: InMemorySourceSnapshots;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
    snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-cache-')));
    snapshots.serve(EXTRACT_ADDRESS, fixedTownExtract());
    const extract = await snapshots.fetch({
      sourceId: 'invented-extracts',
      address: EXTRACT_ADDRESS,
      mediaType: 'application/x-protobuf',
      extension: 'pbf',
    });
    await snapshots.recordCityInput(town.cityId, EXTRACT_ROLE, extract.snapshotId);
  });

  it('give the graph of the fixture the extract stands for, byte for byte', async () => {
    const fromFixture = await networkFrom(new StreetExtractFile(fixedTownStreetsFile));
    const fromExtract = await networkFrom(
      new ExtractStreets(snapshots, unused, () => Promise.resolve(settings)),
    );
    expect(fromExtract).toEqual(fromFixture);
  }, 60_000);

  it('hold every street way of the fixture and every node they pass through, once', async () => {
    const fixture = await new StreetExtractFile(fixedTownStreetsFile).streetsOf();
    const read = await new ExtractStreets(snapshots, unused, () =>
      Promise.resolve(settings),
    ).streetsOf(town);

    const streetIds = fixture.ways.filter((way) => way.tags['highway'] !== undefined);
    expect(read.ways.map((way) => way.id)).toEqual(
      streetIds.map((way) => way.id).sort((a, b) => a - b),
    );
    for (const way of read.ways) {
      const drawn = fixture.ways.find((one) => one.id === way.id);
      expect(way.nodeIds).toEqual(drawn?.nodeIds);
      expect(way.tags).toEqual(drawn?.tags);
    }
    const ids = read.nodes.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of read.nodes) {
      expect(fixture.nodes.find((one) => one.id === node.id)).toEqual(node);
    }
  }, 60_000);

  it('leave out the ways that lie beyond the margin of the city', async () => {
    const narrow: City = { ...town, graphMarginMeters: 0, boundary: tinyBoundaryAt(town) };
    const read = await new ExtractStreets(snapshots, unused, () =>
      Promise.resolve(settings),
    ).streetsOf(narrow);
    const fixture = await new StreetExtractFile(fixedTownStreetsFile).streetsOf();
    expect(read.ways.length).toBeLessThan(
      fixture.ways.filter((way) => way.tags['highway'] !== undefined).length,
    );
  }, 60_000);

  it('come from the file the configuration names for a city that records no extract', async () => {
    const fallback = new StreetExtractFile(fixedTownStreetsFile);
    const elsewhere: City = { ...town, cityId: `${town.cityId}-without-extract` };
    const read = await new ExtractStreets(snapshots, fallback, () =>
      Promise.reject(new Error('DuckDB was opened.')),
    ).streetsOf(elsewhere);
    expect(read).toEqual(await fallback.streetsOf());
  });
});

/** A boundary of a few meters around the first corner of the town's own. */
function tinyBoundaryAt(city: City): City['boundary'] {
  const [longitude, latitude] = city.boundary.coordinates[0]?.[0]?.[0] ?? [0, 0];
  const step = 0.00001;
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [longitude, latitude],
          [longitude + step, latitude],
          [longitude + step, latitude + step],
          [longitude, latitude + step],
          [longitude, latitude],
        ],
      ],
    ],
  };
}
