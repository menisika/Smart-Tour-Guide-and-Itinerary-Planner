import { beforeEach, describe, expect, it } from 'vitest';

import { FaultyObjectStore } from '../../../../ports/object-store/testing/faulty-object-store.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { PlacesService } from '../places.service.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { CityBuild, defaultCityBuildSettings } from './city-build.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { PublishedCities } from './published-cities.ts';
import {
  mapCutterDouble,
  type NetworkBuilderDouble,
  networkBuilderDouble,
} from './testing/builders-double.ts';
import { type InMemoryBase, inMemoryBase, inventedCity } from './testing/in-memory-base.ts';
import { placeOfBase } from './testing/places-of-base.ts';

const CITY = 'city-a';
const firstDay = '2031-01-06';
const now = new Date('2031-01-06T09:00:00Z');

describe('the published version of a city, read', () => {
  let town: InMemoryBase;
  let files: InMemoryObjectStore;
  let faulty: FaultyObjectStore;
  let networks: NetworkBuilderDouble;
  let build: CityBuild;
  let published: PublishedCities;
  let places: PlacesService;

  /** How many times the store was asked for an object, whatever came of it. */
  const fetched = (): number => faulty.calls.filter((call) => call === 'get').length;

  beforeEach(() => {
    town = inMemoryBase();
    files = new InMemoryObjectStore();
    faulty = new FaultyObjectStore(files);
    networks = networkBuilderDouble(files);

    town.putCity(inventedCity(CITY));
    town.putPlace(placeOfBase('1', { cityId: CITY }).place);
    town.putPlace(placeOfBase('2', { cityId: CITY, kindId: 'lodging' }).place);

    build = new CityBuild(
      town.base,
      town.territories,
      town.hours,
      town.unitOfWork,
      town.register,
      new CityVersionBlobs(files),
      networks,
      mapCutterDouble(files),
      defaultCityBuildSettings,
      new FixedPopularity(),
      new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
    );

    published = new PublishedCities(town.register, new CityVersionBlobs(faulty));
    places = new PlacesService(published);
  });

  describe('through PlacesApi', () => {
    it('a city with no published version has none, and neither has a city nobody loaded', async () => {
      expect(await places.publishedCityVersion(CITY)).toBeNull();
      expect(await places.publishedCity(CITY, 'foot')).toBeNull();
      expect(await places.publishedCityVersion('city-nobody-loaded')).toBeNull();
    });

    it('names the version that was published last', async () => {
      const first = await build.buildCity({ cityId: CITY, firstDay, now });
      expect(await places.publishedCityVersion(CITY)).toEqual({
        cityId: CITY,
        versionId: first.manifest.versionId,
      });

      networks.streets = 'the streets with a new bridge';
      const second = await build.buildCity({ cityId: CITY, firstDay, now });
      expect(await places.publishedCityVersion(CITY)).toEqual({
        cityId: CITY,
        versionId: second.manifest.versionId,
      });
    });

    it('gives the manifest, the Places in their order and the bytes of the network on foot', async () => {
      const { manifest } = await build.buildCity({ cityId: CITY, firstDay, now });
      const [network] = manifest.networks;
      if (network === undefined) throw new Error('The version has no network.');

      const city = await places.publishedCity(CITY, 'foot');

      expect(city?.manifest).toEqual(manifest);
      expect(city?.places.map((place) => place.placeId)).toEqual(['1', '2']);
      expect(city?.graph).toEqual((await files.get(network.graph))?.content);
      expect(city?.nodes).toEqual((await files.get(network.nodes))?.content);
      expect(city?.matrix).toEqual((await files.get(network.matrix))?.content);
    });

    it('gives nothing for a Travel Mode the version has no network for (NFR-37)', async () => {
      await build.buildCity({ cityId: CITY, firstDay, now });

      expect(await places.publishedCity(CITY, 'bicycle')).toBeNull();
      expect(await places.publishedCity(CITY, 'car')).toBeNull();
      // Nothing was fetched to find that out.
      expect(fetched()).toBe(0);
    });
  });

  describe('what it keeps', () => {
    it('fetches the files of a version once, however often the city is read', async () => {
      await build.buildCity({ cityId: CITY, firstDay, now });

      const first = await published.city(CITY, 'foot');
      const afterFirst = fetched();
      const second = await published.city(CITY, 'foot');
      await published.places(CITY);

      // The Places, the graph, the nodes and the matrix.
      expect(afterFirst).toBe(4);
      expect(fetched()).toBe(4);
      expect(second?.graph).toBe(first?.graph);
      expect(second?.places).toBe(first?.places);
    });

    it('fetches once for two requests that arrive together', async () => {
      await build.buildCity({ cityId: CITY, firstDay, now });

      await Promise.all([published.city(CITY, 'foot'), published.city(CITY, 'foot')]);

      expect(fetched()).toBe(4);
    });

    it('reads the Places alone without fetching a network', async () => {
      const { manifest } = await build.buildCity({ cityId: CITY, firstDay, now });

      const read = await published.places(CITY);

      expect(read?.manifest).toEqual(manifest);
      expect(read?.places).toHaveLength(2);
      expect(fetched()).toBe(1);
    });

    it('reads the new version as soon as it is published, and lets the old files go', async () => {
      await build.buildCity({ cityId: CITY, firstDay, now });
      const old = await published.city(CITY, 'foot');

      networks.streets = 'the streets with a new bridge';
      const { manifest } = await build.buildCity({ cityId: CITY, firstDay, now });
      const current = await published.city(CITY, 'foot');

      expect(current?.manifest.versionId).toBe(manifest.versionId);
      expect(current?.graph).not.toEqual(old?.graph);
    });

    it('does not keep a failure: the next request fetches again', async () => {
      await build.buildCity({ cityId: CITY, firstDay, now });
      faulty.inject('get', { kind: 'fail' });

      await expect(published.city(CITY, 'foot')).rejects.toThrow();
      expect((await published.city(CITY, 'foot'))?.places).toHaveLength(2);
    });
  });
});
