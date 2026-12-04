import {
  type City,
  cityVersionManifestSchema,
  type Place,
  travelModes,
} from '@promenade/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import {
  FixedPopularity,
  TEST_POPULARITY_PROVENANCE,
} from '../popularity/testing/fixed-popularity.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import {
  AmbiguousCityInputError,
  CityBuild,
  type CityBuildRequest,
  type CityBuildSettings,
  dayInZone,
  defaultCityBuildSettings,
  MAP_INPUT_ROLE,
  NoNetworkBuiltError,
  NotADayError,
  PopularityOutOfRangeError,
  UnknownCityError,
} from './city-build.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { currentFallbackRules } from './fallback-rules.ts';
import {
  type MapCutterDouble,
  mapCutterDouble,
  type NetworkBuilderDouble,
  networkBuilderDouble,
} from './testing/builders-double.ts';
import { type InMemoryBase, inMemoryBase, inventedCity } from './testing/in-memory-base.ts';
import { placeOfBase, rulesWith } from './testing/places-of-base.ts';

const CITY = 'city-a';
/** A Monday of a year no calendar of a test reaches. */
const firstDay = '2031-01-06';
const now = new Date('2031-01-06T09:00:00Z');

interface World {
  readonly town: InMemoryBase;
  readonly files: InMemoryObjectStore;
  readonly blobs: CityVersionBlobs;
  readonly networks: NetworkBuilderDouble;
  readonly maps: MapCutterDouble;
  readonly popularity: FixedPopularity;
  readonly snapshots: InMemorySourceSnapshots;
  settings: CityBuildSettings;
  build(request?: Partial<CityBuildRequest>): ReturnType<CityBuild['buildCity']>;
  /** Builds with no first day given: the horizon starts on the day of the instant. */
  buildAt(instant: Date): ReturnType<CityBuild['buildCity']>;
}

/** A Place of the city as the base holds it. */
function place(placeId: string, changes: Partial<Place> = {}): Place {
  return placeOfBase(placeId, { cityId: CITY, ...changes }).place;
}

const known = rulesWith({ openingHours: '10:00-20:00', hoursConfidence: 'known' });

/** A city with a garden Territory, three Places a Route can use and three it cannot. */
function world(city: City = inventedCity(CITY)): World {
  const town = inMemoryBase();
  const files = new InMemoryObjectStore();
  const blobs = new CityVersionBlobs(files);
  const networks = networkBuilderDouble(files);
  const maps = mapCutterDouble(files);
  const popularity = new FixedPopularity();
  // Nothing here asks for a file on the machine: the folder of the cache is never made.
  const snapshots = new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots');

  town.putCity(city);
  for (const one of [
    place('1', { kindId: 'nature', accessRules: known, tags: { leisure: 'garden' } }),
    place('2', { parentTerritoryId: '1', tags: { amenity: 'fountain' } }),
    place('3', { kindId: 'venue', curatorSelected: true, tags: { amenity: 'cafe' } }),
    place('4', { kindId: 'venue' }),
    place('5', { hidden: true }),
    place('6', { parentTerritoryId: '1', manual: true }),
    place('10', { kindId: 'lodging', experience: 'inside' }),
  ]) {
    town.putPlace(one);
  }

  const cityBuild = () =>
    new CityBuild(
      town.base,
      town.territories,
      town.hours,
      town.unitOfWork,
      town.register,
      blobs,
      networks,
      maps,
      made.settings,
      popularity,
      snapshots,
    );
  const made: World = {
    town,
    files,
    blobs,
    networks,
    maps,
    popularity,
    snapshots,
    settings: defaultCityBuildSettings,
    build: (request = {}) => cityBuild().buildCity({ cityId: CITY, firstDay, now, ...request }),
    buildAt: (instant) => cityBuild().buildCity({ cityId: CITY, now: instant }),
  };

  return made;
}

/** Every object of both buckets by its key, with its bytes as text. */
async function everyBlob(files: InMemoryObjectStore): Promise<Record<string, string>> {
  const blobs: Record<string, string> = {};
  for (const bucket of ['public', 'private'] as const) {
    const page = await files.list(bucket, 'city-versions');
    for (const object of page.objects) {
      const stored = await files.get(object);
      blobs[`${bucket}/${object.key}`] = new TextDecoder().decode(stored?.content);
    }
  }
  return blobs;
}

describe('the build of a city version', () => {
  let given: World;

  beforeEach(() => {
    given = world();
  });

  describe('what it publishes', () => {
    it('a manifest that names the Places, a network on foot and the map, by hash', async () => {
      const { manifest, outcome } = await given.build();

      expect(outcome).toBe('published');
      expect(cityVersionManifestSchema.safeParse(manifest).error).toBeUndefined();
      expect(manifest).toMatchObject({
        formatVersion: 1,
        cityId: CITY,
        timeZone: 'Etc/GMT-3',
        horizon: { firstDay, days: 14 },
        placeCount: 5,
        scoreVersions: [currentFallbackRules.id],
        // A city that records no inputs and has no popularity yet: the fixed town, for one.
        inputs: [],
        popularity: null,
      });
      expect(manifest.networks.map((network) => network.travelMode)).toEqual(['foot']);
      expect(manifest.networks[0]?.cutOffSeconds).toBe(
        defaultCityBuildSettings.walkingCutOffSeconds,
      );
      expect(manifest.map.archive.bucket).toBe('public');

      for (const blob of [
        manifest.places,
        manifest.map.archive,
        ...manifest.networks.flatMap((network) => [network.graph, network.nodes, network.matrix]),
      ]) {
        expect(blob.key).toContain(blob.sha256);
        expect(await given.blobs.read(blob)).toHaveLength(blob.size);
      }
    });

    it('is the version the register answers with for the city', async () => {
      const { manifest } = await given.build();

      expect(await given.town.register.publishedManifest(CITY)).toEqual(manifest);
    });

    it('holds the routable Places in ascending order of identifier, and says what it left out', async () => {
      const report = await given.build();
      const places = await given.blobs.readPlaces(report.manifest.places);

      // "10" after "4": by number, as the base issued them, not by their text.
      expect(places.map((one) => one.placeId)).toEqual(['1', '2', '3', '4', '10']);
      expect(report.placesInBase).toBe(7);
      expect(report.leftOut).toEqual([
        { placeId: '5', reason: 'hidden' },
        { placeId: '6', reason: 'nested-and-manual' },
      ]);
    });

    it('keeps the bound of a Territory on a Place that states no hours of its own', async () => {
      const { manifest } = await given.build();
      const places = await given.blobs.readPlaces(manifest.places);
      const garden = places.find((one) => one.placeId === '1');
      const fountain = places.find((one) => one.placeId === '2');
      const cafe = places.find((one) => one.placeId === '3');

      expect(garden?.hoursConfidence).toBe('known');
      expect(garden?.intervals).toHaveLength(14);
      expect(fountain?.hoursConfidence).toBe('unknown');
      expect(fountain?.intervals).toEqual(garden?.intervals);
      expect(cafe?.hoursConfidence).toBe('unknown');
      expect(cafe?.intervals).toBeNull();
    });

    it('scores a Place nothing has scored by its kind and tags', async () => {
      const { manifest } = await given.build();
      const places = await given.blobs.readPlaces(manifest.places);

      expect(places.find((one) => one.placeId === '3')?.themeScores).toEqual([
        { themeId: 'food', score: 800 },
      ]);
    });
  });

  describe('how it goes about it', () => {
    it('computes the parents before it resolves the hours, and publishes last', async () => {
      await given.build();

      expect(given.town.log).toEqual([
        `assignParents ${CITY}`,
        `resolveHoursOfCity ${CITY}`,
        `publish ${CITY}`,
      ]);
    });

    it('asks for the network of each of the three Travel Modes, and keeps those that are built (NFR-37)', async () => {
      const { manifest } = await given.build();

      expect(given.networks.requests.map((request) => request.travelMode)).toEqual([
        ...travelModes,
      ]);
      expect(manifest.networks.map((network) => network.travelMode)).toEqual(['foot']);
    });

    it('a mode that gets a network later lands in the manifest with no change here', async () => {
      const files = new InMemoryObjectStore();
      const later = world();
      const build = new CityBuild(
        later.town.base,
        later.town.territories,
        later.town.hours,
        later.town.unitOfWork,
        later.town.register,
        new CityVersionBlobs(files),
        networkBuilderDouble(files, ['foot', 'bicycle', 'car']),
        mapCutterDouble(files),
        defaultCityBuildSettings,
        later.popularity,
        later.snapshots,
      );
      const { manifest } = await build.buildCity({ cityId: CITY, firstDay, now });

      expect(manifest.networks.map((network) => network.travelMode)).toEqual([
        'foot',
        'bicycle',
        'car',
      ]);
    });

    it('hands the network the Places of the version, in their order, with the cut-off of the settings', async () => {
      given.settings = { ...defaultCityBuildSettings, walkingCutOffSeconds: 1200 };
      await given.build();
      const [request] = given.networks.requests;

      expect(request?.city.cityId).toBe(CITY);
      expect(request?.cutOffSeconds).toBe(1200);
      expect(request?.places.map((one) => one.placeId)).toEqual(['1', '2', '3', '4', '10']);
      expect(request?.places[0]?.location).toEqual({ latitude: 0.15, longitude: 0.15 });
    });

    it('lists the Places that reach no other, and publishes all the same', async () => {
      given.networks.unreachablePlaceIds = ['10', '5'];
      const report = await given.build();

      // "5" is hidden: it is not in the version, so the network never heard of it.
      expect(report.unreachable).toEqual([{ travelMode: 'foot', placeIds: ['10'] }]);
      expect(report.outcome).toBe('published');
    });

    it('cuts the map of the city once', async () => {
      await given.build();

      expect(given.maps.cut).toEqual([CITY]);
    });
  });

  describe('the horizon', () => {
    it('starts on the day the build is given', async () => {
      const { manifest } = await given.build({ firstDay: '2031-02-10' });

      expect(manifest.horizon).toEqual({ firstDay: '2031-02-10', days: 14 });
    });

    it('starts, when none is given, on the day the instant falls on in the city', async () => {
      const lateEvening = new Date('2031-01-05T22:30:00Z');
      const east = await given.buildAt(lateEvening);
      const west = await world(inventedCity(CITY, { timeZone: 'Etc/GMT+5' })).buildAt(lateEvening);

      // Three hours ahead of UTC it is already Monday; five hours behind, still Sunday.
      expect(east.manifest.horizon.firstDay).toBe('2031-01-06');
      expect(west.manifest.horizon.firstDay).toBe('2031-01-05');
    });

    it('is as long as the settings say', async () => {
      given.settings = { ...defaultCityBuildSettings, horizonDays: 3 };
      const { manifest } = await given.build();
      const places = await given.blobs.readPlaces(manifest.places);

      expect(manifest.horizon.days).toBe(3);
      expect(places.find((one) => one.placeId === '1')?.intervals).toHaveLength(3);
    });

    it('refuses a first day that no calendar has', async () => {
      await expect(given.build({ firstDay: '2031-02-30' })).rejects.toBeInstanceOf(NotADayError);
      await expect(given.build({ firstDay: 'tomorrow' })).rejects.toBeInstanceOf(NotADayError);
    });
  });

  describe('what it refuses', () => {
    it('a city the base does not hold', async () => {
      await expect(given.build({ cityId: 'city-nobody-loaded' })).rejects.toBeInstanceOf(
        UnknownCityError,
      );
      expect(given.files.writes).toBe(0);
    });

    it('a city no Travel Mode has a network for: nothing is published', async () => {
      const files = new InMemoryObjectStore();
      const build = new CityBuild(
        given.town.base,
        given.town.territories,
        given.town.hours,
        given.town.unitOfWork,
        given.town.register,
        new CityVersionBlobs(files),
        networkBuilderDouble(files, []),
        mapCutterDouble(files),
        defaultCityBuildSettings,
        given.popularity,
        given.snapshots,
      );

      await expect(build.buildCity({ cityId: CITY, firstDay, now })).rejects.toBeInstanceOf(
        NoNetworkBuiltError,
      );
      expect(await given.town.register.publishedManifest(CITY)).toBeNull();
    });
  });
});

describe('a Venue no Curator selected', () => {
  it('is in the version as a Break option only; a selected one is a stop as before (PLC-6)', async () => {
    const given = world();
    const { manifest } = await given.build();
    const places = await given.blobs.readPlaces(manifest.places);

    expect(
      places
        .filter((one) => one.kindId === 'venue')
        .map((one) => [one.placeId, one.role, one.breakOnly]),
    ).toEqual([
      ['3', 'stop', false],
      ['4', 'stop', true],
    ]);
    expect(places.filter((one) => one.kindId !== 'venue').every((one) => !one.breakOnly)).toBe(
      true,
    );
  });
});

describe('the popularity of the Places', () => {
  it('is the value the composite gives each Place, and 0 for a Place it gives none', async () => {
    const given = world();
    given.popularity.set(CITY, { '1': 7200, '3': 150, '10': 0, '999': 10_000 });
    const { manifest } = await given.build();
    const places = await given.blobs.readPlaces(manifest.places);

    expect(places.map((one) => [one.placeId, one.popularity])).toEqual([
      ['1', 7200],
      ['2', 0],
      ['3', 150],
      ['4', 0],
      ['10', 0],
    ]);
  });

  it('marks the Places no Source knows: those the composite says so of, and those it gives no value', async () => {
    const given = world();
    given.popularity.set(CITY, { '1': 7200, '3': 2500, '10': 0 }, TEST_POPULARITY_PROVENANCE, [
      '3',
    ]);
    const { manifest } = await given.build();
    const places = await given.blobs.readPlaces(manifest.places);

    expect(places.map((one) => [one.placeId, one.popularity, one.unknownPopularity])).toEqual([
      ['1', 7200, false],
      ['2', 0, true],
      ['3', 2500, true],
      ['4', 0, true],
      ['10', 0, false],
    ]);
  });

  it('is named in the manifest by the configuration and the Sources it was composed from', async () => {
    const given = world();
    given.popularity.set(CITY, { '1': 7200 });
    const { manifest } = await given.build();

    expect(manifest.popularity).toEqual(TEST_POPULARITY_PROVENANCE);
  });

  it('marks a version that used a restricted Source', async () => {
    const given = world();
    given.popularity.set(
      CITY,
      { '1': 7200 },
      {
        configId: 'with-reviews-1',
        sources: [
          { sourceId: 'reviews', licence: 'restricted', snapshotId: 'reviews/run-1' },
          { sourceId: 'osm-tags', licence: 'open', snapshotId: null },
        ],
        restricted: true,
      },
    );
    const { manifest } = await given.build();

    expect(manifest.popularity).toEqual({
      configId: 'with-reviews-1',
      // In ascending order of Source, whatever order the composite gave them in.
      sources: [
        { sourceId: 'osm-tags', licence: 'open', snapshotId: null },
        { sourceId: 'reviews', licence: 'restricted', snapshotId: 'reviews/run-1' },
      ],
      restricted: true,
    });
  });

  it('is 0 for every Place, and named by nothing, while the city has no run of the composite', async () => {
    const given = world();
    const { manifest } = await given.build();
    const places = await given.blobs.readPlaces(manifest.places);

    expect(places.every((one) => one.popularity === 0)).toBe(true);
    expect(places.every((one) => one.unknownPopularity)).toBe(true);
    expect(manifest.popularity).toBeNull();
  });

  it.each([-1, 10_001, 7.5, Number.NaN])(
    'refuses a value of %s, naming the Place, and publishes nothing',
    async (value) => {
      const given = world();
      given.popularity.set(CITY, { '3': value });

      await expect(given.build()).rejects.toThrow(PopularityOutOfRangeError);
      await expect(given.build()).rejects.toThrow(/"3"/);
      expect(await given.town.register.publishedManifest(CITY)).toBeNull();
    },
  );
});

describe('the files the version is built from', () => {
  /** Records an extract and a seed kept in the bucket, and a map read where it is. */
  async function recordInputs(given: World): Promise<void> {
    const extract = await given.snapshots.keep({
      sourceId: 'extract-of-region',
      address: 'https://extracts.invalid/region-a.osm.pbf',
      file: { content: new TextEncoder().encode('the streets of region a') },
      mediaType: 'application/octet-stream',
    });
    const seed = await given.snapshots.keep({
      sourceId: 'seed-of-extract',
      address: `derived:${extract.snapshotId}`,
      file: { content: new TextEncoder().encode('the places of city a') },
      mediaType: 'application/json',
    });
    const map = await given.snapshots.reference({
      sourceId: 'world-map',
      address: 'https://maps.invalid/20310101.pmtiles',
      upstreamDate: '2031-01-01',
    });
    // Recorded in no particular order: the manifest names them by role.
    await given.snapshots.recordCityInput(CITY, 'seed', seed.snapshotId);
    await given.snapshots.recordCityInput(CITY, MAP_INPUT_ROLE, map.snapshotId);
    await given.snapshots.recordCityInput(CITY, 'extract', extract.snapshotId);
  }

  it('are named in the manifest in ascending order of role, each with the hash it is kept under', async () => {
    const given = world();
    await recordInputs(given);
    const { manifest } = await given.build();
    const [extract, map, seed] = await given.snapshots.cityInputs(CITY);

    expect(manifest.inputs).toEqual([
      {
        role: 'extract',
        sourceId: 'extract-of-region',
        snapshotId: extract?.snapshot.snapshotId,
        sha256: extract?.snapshot.kept?.sha256,
      },
      // Read where it is and not kept: no hash, its address and day pin it.
      { role: 'map', sourceId: 'world-map', snapshotId: 'world-map/2031-01-01', sha256: null },
      {
        role: 'seed',
        sourceId: 'seed-of-extract',
        snapshotId: seed?.snapshot.snapshotId,
        sha256: seed?.snapshot.kept?.sha256,
      },
    ]);
    expect(map?.role).toBe(MAP_INPUT_ROLE);
  });

  it('give the map: a city that records one is cut from its address', async () => {
    const given = world();
    await recordInputs(given);
    await given.build();

    expect(given.maps.sources).toEqual(['https://maps.invalid/20310101.pmtiles']);
  });

  it('leave the map to the configuration for a city that records none', async () => {
    const given = world();
    await given.build();

    expect(given.maps.sources).toEqual([null]);
  });

  it('are refused when one role is recorded twice: which file the version is of is not known', async () => {
    const given = world();
    await recordInputs(given);
    const [one] = await given.snapshots.cityInputs(CITY);
    if (one === undefined) throw new Error('No input was recorded.');
    const build = new CityBuild(
      given.town.base,
      given.town.territories,
      given.town.hours,
      given.town.unitOfWork,
      given.town.register,
      given.blobs,
      given.networks,
      given.maps,
      given.settings,
      given.popularity,
      { cityInputs: () => Promise.resolve([one, one]) },
    );

    await expect(build.buildCity({ cityId: CITY, firstDay, now })).rejects.toBeInstanceOf(
      AmbiguousCityInputError,
    );
    expect(await given.town.register.publishedManifest(CITY)).toBeNull();
  });
});

describe('how long the build takes', () => {
  it('is reported by part, in the order the parts ran, the networks that were built among them', async () => {
    const { phases } = await world().build();

    expect(phases.map((one) => one.phase)).toEqual([
      'parents',
      'hours',
      'read',
      'places',
      'network foot',
      'map',
      'publish',
    ]);
    expect(phases.every((one) => Number.isInteger(one.milliseconds) && one.milliseconds >= 0)).toBe(
      true,
    );
  });
});

describe('the same inputs give the same version, and any other input another', () => {
  it('built twice, the version has the same identifier and byte-identical blobs', async () => {
    const given = world();
    const first = await given.build();
    const blobsAfterFirst = await everyBlob(given.files);
    const writesAfterFirst = given.files.writes;

    const second = await given.build();

    expect(second.manifest).toEqual(first.manifest);
    expect(second.manifest.versionId).toBe(first.manifest.versionId);
    expect(second.outcome).toBe('already-published');
    // Not one object was written again, and none changed.
    expect(given.files.writes).toBe(writesAfterFirst);
    expect(await everyBlob(given.files)).toEqual(blobsAfterFirst);
    expect(Object.keys(blobsAfterFirst)).toHaveLength(5);
  });

  it('built in two places that share nothing, it is the same bytes under the same identifier', async () => {
    const one = world();
    const other = world();

    const first = await one.build();
    // On another day and at another hour: the instant of a build is no input when the first day is given.
    const second = await other.build({ now: new Date('2033-07-19T23:59:59Z') });

    expect(second.manifest).toEqual(first.manifest);
    expect(await everyBlob(other.files)).toEqual(await everyBlob(one.files));
  });

  /** One input changed at a time, each in a world of its own. */
  const changes: Readonly<
    Record<string, (given: World) => Partial<CityBuildRequest> | undefined | Promise<undefined>>
  > = {
    'the name of a Place': (given) => {
      given.town.putPlace(
        place('2', {
          parentTerritoryId: '1',
          tags: { amenity: 'fountain' },
          names: [{ locale: 'eo', name: 'Nova fontano', origin: 'curator', local: true }],
        }),
      );
      return undefined;
    },
    'a tag of a Place': (given) => {
      given.town.putPlace(place('2', { parentTerritoryId: '1', tags: { amenity: 'clock' } }));
      return undefined;
    },
    'the status of a Place': (given) => {
      given.town.putPlace(
        place('2', { parentTerritoryId: '1', tags: { amenity: 'fountain' }, status: 'unknown' }),
      );
      return undefined;
    },
    'where a Place stands': (given) => {
      given.town.putPlace(
        place('2', {
          parentTerritoryId: '1',
          tags: { amenity: 'fountain' },
          location: { latitude: 0.1501, longitude: 0.15 },
        }),
      );
      return undefined;
    },
    'the hours of a Territory': (given) => {
      given.town.putPlace(place('1', { kindId: 'nature', tags: { leisure: 'garden' } }));
      return undefined;
    },
    'a price': (given) => {
      given.town.putPlace(
        place('1', {
          kindId: 'nature',
          tags: { leisure: 'garden' },
          accessRules: { ...known, price: { amountMinor: 800, currency: 'XTS' } },
        }),
      );
      return undefined;
    },
    'a score a Curator set': (given) => {
      given.town.putPlace(
        place('2', {
          parentTerritoryId: '1',
          tags: { amenity: 'fountain' },
          themeScores: [{ themeId: 'art', score: 900 }],
        }),
      );
      return undefined;
    },
    'a Place a Curator hides': (given) => {
      given.town.putPlace(place('3', { kindId: 'venue', curatorSelected: true, hidden: true }));
      return undefined;
    },
    'a Venue a Curator selects': (given) => {
      given.town.putPlace(place('4', { kindId: 'venue', curatorSelected: true }));
      return undefined;
    },
    'a new Place': (given) => {
      given.town.putPlace(place('11'));
      return undefined;
    },
    'the first day of the horizon': () => ({ firstDay: '2031-01-07' }),
    'the length of the horizon': (given) => {
      given.settings = { ...given.settings, horizonDays: 7 };
      return undefined;
    },
    'the walking cut-off': (given) => {
      given.settings = { ...given.settings, walkingCutOffSeconds: 1800 };
      return undefined;
    },
    'the streets': (given) => {
      given.networks.streets = 'the streets with a new bridge';
      return undefined;
    },
    'the source of the map': (given) => {
      given.maps.source = 'the map of another day';
      return undefined;
    },
    'the margin of the city': (given) => {
      given.town.putCity(inventedCity(CITY, { graphMarginMeters: 250 }));
      return undefined;
    },
    'the time zone of the city': (given) => {
      given.town.putCity(inventedCity(CITY, { timeZone: 'Etc/GMT-4' }));
      return undefined;
    },
    'the popularity of a Place': (given) => {
      given.popularity.set(CITY, { '1': 1 });
      return undefined;
    },
    'the configuration popularity was composed with': (given) => {
      given.popularity.set(
        CITY,
        {},
        { ...TEST_POPULARITY_PROVENANCE, configId: 'test-open-base-2' },
      );
      return undefined;
    },
    'a restricted Source of popularity': (given) => {
      given.popularity.set(
        CITY,
        {},
        {
          configId: TEST_POPULARITY_PROVENANCE.configId,
          sources: [
            ...TEST_POPULARITY_PROVENANCE.sources,
            { sourceId: 'reviews', licence: 'restricted', snapshotId: 'reviews/run-1' },
          ],
          restricted: true,
        },
      );
      return undefined;
    },
    'an input the city records': async (given) => {
      const extract = await given.snapshots.keep({
        sourceId: 'extract-of-region',
        address: 'https://extracts.invalid/region-a.osm.pbf',
        file: { content: new TextEncoder().encode('the streets of region a') },
        mediaType: 'application/octet-stream',
      });
      await given.snapshots.recordCityInput(CITY, 'extract', extract.snapshotId);
      return undefined;
    },
    'the map input the city records': async (given) => {
      const map = await given.snapshots.reference({
        sourceId: 'world-map',
        address: 'https://maps.invalid/20310101.pmtiles',
        upstreamDate: '2031-01-01',
      });
      await given.snapshots.recordCityInput(CITY, MAP_INPUT_ROLE, map.snapshotId);
      return undefined;
    },
  };

  it.each(Object.keys(changes))('%s changed gives a new identifier', async (what) => {
    const unchanged = await world().build();

    const given = world();
    const request = await changes[what]?.(given);
    const changed = await given.build(request);

    expect(changed.manifest.versionId).not.toBe(unchanged.manifest.versionId);
  });

  it('every one of those changes gives an identifier of its own', async () => {
    const identifiers = [(await world().build()).manifest.versionId];
    for (const change of Object.values(changes)) {
      const given = world();
      identifiers.push((await given.build(await change(given))).manifest.versionId);
    }

    expect(new Set(identifiers).size).toBe(identifiers.length);
  });

  it('a change taken back gives the first identifier again, and publishes that version again', async () => {
    const given = world();
    const first = await given.build();

    given.networks.streets = 'the streets with a new bridge';
    const changed = await given.build();
    given.networks.streets = 'the streets as they were first drawn';
    const back = await given.build();

    expect(changed.manifest.versionId).not.toBe(first.manifest.versionId);
    expect(back.manifest).toEqual(first.manifest);
    expect(back.outcome).toBe('published');
    expect((await given.town.register.publishedManifest(CITY))?.versionId).toBe(
      first.manifest.versionId,
    );
    // Both versions stay: a Route planned on either can name it for good.
    expect(given.town.register.versions.size).toBe(2);
  });
});

describe('a second city is built by its data alone', () => {
  it('each city gets a version of its own, and neither build touches the other', async () => {
    const given = world();
    const first = await given.build();

    const second = 'city-b';
    given.town.putCity(
      inventedCity(second, { timeZone: 'Etc/GMT+8', graphMarginMeters: 400, languages: ['ia'] }),
    );
    given.town.putPlace(placeOfBase('21', { cityId: second, kindId: 'market' }).place);
    given.town.putPlace(placeOfBase('22', { cityId: second }).place);

    const other = await given.build({ cityId: second });
    const places = await given.blobs.readPlaces(other.manifest.places);

    expect(other.outcome).toBe('published');
    expect(other.manifest.cityId).toBe(second);
    expect(other.manifest.timeZone).toBe('Etc/GMT+8');
    expect(places.map((one) => one.placeId)).toEqual(['21', '22']);
    expect(other.manifest.versionId).not.toBe(first.manifest.versionId);
    expect(await given.town.register.publishedManifest(CITY)).toEqual(first.manifest);
    expect(await given.town.register.publishedManifest(second)).toEqual(other.manifest);
  });
});

describe('the day an instant falls on in a zone', () => {
  it('is read in the zone it is asked for, whatever the zone of the process', () => {
    const instant = new Date('2031-12-31T23:30:00Z');

    expect(dayInZone('Etc/UTC', instant)).toBe('2031-12-31');
    expect(dayInZone('Etc/GMT-3', instant)).toBe('2032-01-01');
    expect(dayInZone('Etc/GMT+5', instant)).toBe('2031-12-31');
  });
});
