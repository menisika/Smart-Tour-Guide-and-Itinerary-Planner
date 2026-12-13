import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  citiesEndpoint,
  cityListSchema,
  cityMapAddressSchema,
  cityMapEndpoint,
  CLIENT_VERSION_HEADER,
  type CityVersionManifest,
  errorEnvelopeSchema,
  MAX_NEARBY_PLACES,
  MAX_NEARBY_RADIUS_METERS,
  nearbyPlacesSchema,
  placesNearEndpoint,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { APP_CONFIG } from '../../../../platform/config/app-config.ts';
import { ConfigModule } from '../../../../platform/config/config.module.ts';
import { HttpBoundaryModule } from '../../../../platform/http/http.module.ts';
import { OBJECT_STORE } from '../../../../ports/object-store/index.ts';
import { FaultyObjectStore } from '../../../../ports/object-store/testing/faulty-object-store.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { testConfig } from '../../../../testing/start-api.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { CityBuild, defaultCityBuildSettings } from './city-build.ts';
import { cityVersionControllers } from './city-version.providers.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { CityVersionRegister } from './city-version-register.ts';
import { PublishedCities } from './published-cities.ts';
import { mapCutterDouble, networkBuilderDouble } from './testing/builders-double.ts';
import { inMemoryBase, inventedCity, rectangle } from './testing/in-memory-base.ts';
import { placeOfBase } from './testing/places-of-base.ts';

/**
 * The three public endpoints of a published city, through the boundary of the
 * API as every request passes it — the client's version, the schemas of the
 * endpoint, the error envelope — over a base that lives in memory.
 */
const PUBLISHED = 'city-a';
const NOT_PUBLISHED = 'city-b';
const CURRENT = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };

/** A point of the city; a thousandth of a degree is about 111 m either way there. */
const centre = { latitude: 0.15, longitude: 0.15 };
const north = (thousandths: number) => ({
  latitude: centre.latitude + thousandths / 1000,
  longitude: centre.longitude,
});

describe('what a client reads of a published city', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let files: FaultyObjectStore;
  let manifest: CityVersionManifest;

  beforeAll(async () => {
    const town = inMemoryBase();
    files = new FaultyObjectStore(new InMemoryObjectStore());
    const blobs = new CityVersionBlobs(files);

    town.putCity(inventedCity(PUBLISHED), [
      { locale: 'en', name: 'City A' },
      { locale: 'eo', name: 'Urbo A' },
    ]);
    town.putCity(inventedCity(NOT_PUBLISHED, { languages: ['ia'] }));
    town.putArea(
      {
        areaId: 'area-old-town',
        regionId: 'province-a1',
        cityId: PUBLISHED,
        boundary: rectangle(0.12, 0.12, 0.15, 0.15),
        openedToCurator: true,
      },
      [{ locale: 'eo', name: 'Malnova urbo' }],
    );
    town.putArea({
      areaId: 'area-gardens',
      regionId: 'province-a1',
      cityId: PUBLISHED,
      boundary: rectangle(0.15, 0.15, 0.18, 0.18),
      openedToCurator: false,
    });
    town.putArea({
      areaId: 'area-countryside',
      regionId: 'province-a1',
      cityId: null,
      boundary: rectangle(0.3, 0.3, 0.4, 0.4),
      openedToCurator: false,
    });
    for (const place of [
      placeOfBase('1', { cityId: PUBLISHED, location: north(0) }),
      placeOfBase('2', { cityId: PUBLISHED, location: north(3), kindId: 'lodging' }),
      placeOfBase('3', { cityId: PUBLISHED, location: north(1), status: 'temporarily-closed' }),
      placeOfBase('4', { cityId: PUBLISHED, location: north(2), hidden: true }),
      placeOfBase('5', { cityId: PUBLISHED, location: north(40) }),
      placeOfBase('6', { cityId: NOT_PUBLISHED, location: north(0) }),
    ]) {
      town.putPlace(place.place);
    }

    const build = new CityBuild(
      town.base,
      town.territories,
      town.hours,
      town.unitOfWork,
      town.register,
      blobs,
      networkBuilderDouble(files),
      mapCutterDouble(files),
      defaultCityBuildSettings,
      new FixedPopularity(),
      new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
    );
    ({ manifest } = await build.buildCity({
      cityId: PUBLISHED,
      firstDay: '2031-01-06',
      now: new Date('2031-01-06T09:00:00Z'),
    }));

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, HttpBoundaryModule],
      controllers: cityVersionControllers,
      providers: [
        { provide: CityVersionRegister, useValue: town.register },
        { provide: PublishedCities, useValue: new PublishedCities(town.register, blobs) },
        { provide: OBJECT_STORE, useValue: files },
      ],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(testConfig)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string, headers: Record<string, string> = CURRENT) =>
    fetch(`${baseUrl}${path}`, { headers });

  const near = (cityId: string, body: unknown, headers: Record<string, string> = CURRENT) =>
    fetch(`${baseUrl}${placesNearEndpoint.path.replace(':cityId', cityId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  const mapOf = (cityId: string) => get(cityMapEndpoint.path.replace(':cityId', cityId));

  async function errorOf(response: Response): Promise<{ status: number; code: string }> {
    const envelope = errorEnvelopeSchema.parse(await response.json());
    return { status: response.status, code: envelope.error.code };
  }

  describe('the cities', () => {
    it('are listed with their areas and their published version, a city without one included', async () => {
      const response = await get(citiesEndpoint.path);
      const { cities } = cityListSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(cities.map((city) => [city.cityId, city.versionId])).toEqual([
        [PUBLISHED, manifest.versionId],
        [NOT_PUBLISHED, null],
      ]);
      expect(cities[0]).toMatchObject({
        regionId: 'province-a1',
        timeZone: 'Etc/GMT-3',
        languages: ['eo', 'en'],
        boundary: rectangle(0.1, 0.1, 0.2, 0.2),
      });
      // The areas of the city, and not the one that lies outside every city.
      expect(cities[0]?.areas.map((area) => area.areaId)).toEqual([
        'area-gardens',
        'area-old-town',
      ]);
      expect(cities[1]?.areas).toEqual([]);
    });

    it('are listed with the names of each city and area, one per language, and none where none is kept', async () => {
      const { cities } = cityListSchema.parse(await (await get(citiesEndpoint.path)).json());

      expect(cities[0]?.names).toEqual([
        { locale: 'en', name: 'City A' },
        { locale: 'eo', name: 'Urbo A' },
      ]);
      expect(cities[0]?.areas.map((area) => [area.areaId, area.names])).toEqual([
        ['area-gardens', []],
        ['area-old-town', [{ locale: 'eo', name: 'Malnova urbo' }]],
      ]);
      expect(cities[1]?.names).toEqual([]);
    });

    it('ask a client for its version, as every endpoint does', async () => {
      expect(await errorOf(await get(citiesEndpoint.path, {}))).toEqual({
        status: 400,
        code: 'client.version-missing',
      });
    });
  });

  describe('the map of a city', () => {
    it('is the archive of its published version in the public bucket, with its attribution', async () => {
      const response = await mapOf(PUBLISHED);
      const address = cityMapAddressSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(address).toEqual({
        cityId: PUBLISHED,
        versionId: manifest.versionId,
        archiveUrl: files.publicLink(manifest.map.archive.key),
        attribution: manifest.map.attribution,
      });
      expect(manifest.map.archive.bucket).toBe('public');
      expect(address.archiveUrl).toContain(manifest.map.archive.sha256);
    });

    it('is refused for a city the base does not hold', async () => {
      expect(await errorOf(await mapOf('city-nobody-loaded'))).toEqual({
        status: 404,
        code: 'places.city-unknown',
      });
    });

    it('is refused, with another code, for a city that has no published version yet', async () => {
      expect(await errorOf(await mapOf(NOT_PUBLISHED))).toEqual({
        status: 409,
        code: 'places.city-not-published',
      });
    });
  });

  describe('the Places near a point', () => {
    it('are the Places of the published version within the circle, nearest first', async () => {
      const response = await near(PUBLISHED, { point: centre, radiusMeters: 1000, limit: 50 });
      const answer = nearbyPlacesSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(answer.cityId).toBe(PUBLISHED);
      expect(answer.versionId).toBe(manifest.versionId);
      // The hidden Place is not in the version, and the far one is not in the circle.
      expect(answer.places.map((place) => [place.placeId, place.distanceMeters])).toEqual([
        ['1', 0],
        ['3', 111],
        ['2', 334],
      ]);
    });

    it('show what a map and a list show: kind, role, status, names, where it stands', async () => {
      const response = await near(PUBLISHED, { point: north(3), radiusMeters: 50, limit: 50 });
      const answer = nearbyPlacesSchema.parse(await response.json());

      expect(answer.places).toEqual([
        {
          placeId: '2',
          kindId: 'lodging',
          role: 'start-or-finish',
          experience: 'outside',
          status: 'open',
          location: north(3),
          names: [{ locale: 'eo', name: 'Loko 2' }],
          distanceMeters: 0,
        },
      ]);
    });

    it('are at most as many as asked for', async () => {
      const response = await near(PUBLISHED, { point: centre, radiusMeters: 5000, limit: 2 });
      const answer = nearbyPlacesSchema.parse(await response.json());

      expect(answer.places.map((place) => place.placeId)).toEqual(['1', '3']);
    });

    it('are none, and no error, where the city has no Place', async () => {
      const response = await near(PUBLISHED, {
        point: { latitude: -40, longitude: 100 },
        radiusMeters: 5000,
        limit: 50,
      });

      expect(response.status).toBe(200);
      expect(nearbyPlacesSchema.parse(await response.json()).places).toEqual([]);
    });

    it('are refused for a city the base does not hold, and for one with no published version', async () => {
      const body = { point: centre, radiusMeters: 1000, limit: 50 };

      expect(await errorOf(await near('city-nobody-loaded', body))).toEqual({
        status: 404,
        code: 'places.city-unknown',
      });
      // The Places of the city are in the base; no version holds them yet.
      expect(await errorOf(await near(NOT_PUBLISHED, body))).toEqual({
        status: 409,
        code: 'places.city-not-published',
      });
    });

    it.each([
      ['a circle wider than the widest', { radiusMeters: MAX_NEARBY_RADIUS_METERS + 1 }],
      ['more Places than one answer holds', { limit: MAX_NEARBY_PLACES + 1 }],
      ['a point that is not on the globe', { point: { latitude: 91, longitude: 0 } }],
      ['something the endpoint does not know', { kinds: ['sight'] }],
    ])('refuse %s as an invalid request', async (_what, change) => {
      const response = await near(PUBLISHED, {
        point: centre,
        radiusMeters: 1000,
        limit: 50,
        ...change,
      });

      expect(await errorOf(response)).toEqual({ status: 400, code: 'request.invalid' });
    });
  });

  describe('while the object store fails (NFR-11)', () => {
    it('keeps serving what does not need it: the cities, the address of a map, the Places of a version read before', async () => {
      const body = { point: centre, radiusMeters: 1000, limit: 50 };
      expect((await near(PUBLISHED, body)).status).toBe(200);
      files.injectAll({ kind: 'fail' });
      try {
        expect((await get(citiesEndpoint.path)).status).toBe(200);
        expect((await mapOf(PUBLISHED)).status).toBe(200);
        const places = nearbyPlacesSchema.parse(await (await near(PUBLISHED, body)).json());
        expect(places.versionId).toBe(manifest.versionId);
      } finally {
        files.clear();
      }
    });
  });
});
