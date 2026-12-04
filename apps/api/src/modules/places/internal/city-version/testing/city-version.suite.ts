import type { CityVersionManifest, CityVersionPlace } from '@promenade/contracts';
import { beforeAll, describe, expect, it } from 'vitest';

import type { Database, UnitOfWork } from '../../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import type {
  HoursApi,
  HoursHorizon,
  PlacesApi,
  SeedApi,
  SeedSummary,
  TerritoriesApi,
} from '../../../places.api.ts';
import { PlacesBase } from '../../base/places-base.ts';
import type { CityMapCutter, CityNetworkBuilder } from '../../city-build/city-build.api.ts';
import { PlacesService } from '../../places.service.ts';
import { STARTING_POPULARITY_CONFIG } from '../../popularity/popularity-config.ts';
import { PopularityService } from '../../popularity/popularity.service.ts';
import { SqlPopularityPlaces } from '../../popularity/popularity-places.ts';
import { FilePopularityRecordings } from '../../popularity/recorded-popularity-file.ts';
import { SqlPopularityStore } from '../../popularity/sql-popularity-store.ts';
import { FixedPopularity } from '../../popularity/testing/fixed-popularity.ts';
import { openBaseDoubles } from '../../popularity/testing/source-doubles.ts';
import type { Seed } from '../../seed-format.ts';
import { readSeed } from '../../seed/seed-files.ts';
import { generatedSeed } from '../../seed/testing/generated-seed.ts';
import { type SeedContent, smallSeed } from '../../seed/testing/small-seed.ts';
import { InMemorySourceSnapshots } from '../../sources/testing/in-memory-source-snapshots.ts';
import {
  type TownExpectations,
  townExpectationsSchema,
} from '../../seed/testing/town-expectations.ts';
import {
  CityBuild,
  type CityBuildReport,
  defaultCityBuildSettings,
  UnknownCityError,
} from '../city-build.ts';
import { CityVersionBlobs } from '../city-version-blobs.ts';
import { CityVersionRegister } from '../city-version-register.ts';
import { PublishedCities } from '../published-cities.ts';
import { KIND_SELECTED_BY_CURATOR } from '../version-places.ts';

/**
 * The published city version against a real Postgres (S1.1-06): the fixed
 * town loaded from its seed into an empty base, built and published; built
 * again; changed and built again; a second invented city added by loading
 * its data and nothing else, after which the town is built again the same but
 * for its popularity, and once more with the popularity its Sources are
 * recorded to give (S1.1-11); and a city of thousands of generated Places
 * loaded and built in bulk, each timed (S1.1-10). `apps/api/integration/`
 * runs this suite with the migrations applied and nothing in the database.
 *
 * The towns are data: the suite is handed the folder of the fixed town and
 * what is expected of it, names its Places by the keys of the seed, and takes
 * the second city from the small seed of the loader's tests.
 *
 * The network and the map come from whatever the context hands over — the
 * doubles of `builders-double.ts`, or the real builders once they are bound.
 * Nothing here reads what their files hold. Popularity and the snapshots of
 * Sources are the doubles of their parts, set by the suite itself — but for
 * the replay of the town's recordings, which runs the composite as the
 * module binds it, over the tables, with a double of each connector that is
 * never asked.
 */
export interface CityVersionContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  readonly seed: SeedApi;
  readonly territories: TerritoriesApi;
  readonly hours: HoursApi;
  /** The store the versions are written to and read from. */
  readonly files: ObjectStore;
  readonly networks: CityNetworkBuilder;
  readonly maps: CityMapCutter;
  /** The folder of the fixed town's seed. */
  readonly townSeedDir: string;
  /** The content of `expected.json` beside the seed, as JSON gives it. */
  readonly expectations: unknown;
  /** Writes the files of a seed into a folder of its own and answers with its path. */
  readonly writeSeed: (content: SeedContent) => Promise<string>;
}

/** A Monday of a year the calendar of the town does not reach. */
const firstDay = '2031-01-06';
const now = new Date('2031-01-06T09:00:00Z');

/**
 * The generated city: about as many Places as the base holds for the first
 * city (research report 06 counts some four thousand routable ones).
 */
const LARGE_CITY = { cityId: 'city-large', places: 6000, territories: 150 } as const;
/** "Minutes, not hours": what loading or building the generated city may take at most. */
const LARGE_CITY_LIMIT_MS = 5 * 60_000;

export function describeCityVersion(context: () => CityVersionContext): void {
  describe('the city version of a town loaded from its seed', () => {
    let base: PlacesBase;
    let unitOfWork: UnitOfWork;
    let hours: HoursApi;
    let files: ObjectStore;
    let register: CityVersionRegister;
    let blobs: CityVersionBlobs;
    let build: CityBuild;
    let places: PlacesApi;
    let popularity: FixedPopularity;
    let territories: TerritoriesApi;

    let town: Seed;
    let expected: TownExpectations;
    let summary: SeedSummary;
    let cityId: string;

    /** Before anything was built. */
    let versionBeforeBuild: Awaited<ReturnType<PlacesApi['publishedCityVersion']>>;
    /** The first build of the town. */
    let first: CityBuildReport;
    let version: readonly CityVersionPlace[];

    beforeAll(async () => {
      const given = context();
      unitOfWork = given.unitOfWork;
      hours = given.hours;
      files = given.files;
      base = new PlacesBase(given.database);
      register = new CityVersionRegister(given.database);
      blobs = new CityVersionBlobs(files);
      popularity = new FixedPopularity();
      territories = given.territories;
      build = new CityBuild(
        base,
        given.territories,
        hours,
        unitOfWork,
        register,
        blobs,
        given.networks,
        given.maps,
        defaultCityBuildSettings,
        popularity,
        // No city here records a snapshot, and nothing asks for a file of one.
        new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
      );
      places = new PlacesService(new PublishedCities(register, blobs));

      town = await readSeed(given.townSeedDir);
      expected = townExpectationsSchema.parse(given.expectations);

      // The seed is loaded and nothing else is done to the base: no parent is
      // computed here. The build must not rest on anyone having done so.
      summary = await unitOfWork.run((tx) => given.seed.loadSeed(tx, given.townSeedDir));
      cityId = summary.cityId;

      versionBeforeBuild = await places.publishedCityVersion(cityId);
      first = await build.buildCity({ cityId, firstDay, now });
      version = await blobs.readPlaces(first.manifest.places);
    });

    const idOf = (key: string): string => {
      const placeId = summary.placeIds[key];
      if (placeId === undefined) throw new Error(`The summary has no Place "${key}".`);
      return placeId;
    };

    const keyOf = (placeId: string): string => {
      const found = Object.entries(summary.placeIds).find(([, id]) => id === placeId);
      if (found === undefined) throw new Error(`The summary has no Place with "${placeId}".`);
      return found[0];
    };

    const inVersion = (key: string): CityVersionPlace => {
      const place = version.find((one) => one.placeId === idOf(key));
      if (place === undefined) throw new Error(`The version holds no Place "${key}".`);
      return place;
    };

    /** The bytes of every blob a manifest names, by key. */
    const blobsOf = async (manifest: CityVersionManifest): Promise<Record<string, Uint8Array>> => {
      const read: Record<string, Uint8Array> = {};
      for (const blob of [
        manifest.places,
        manifest.map.archive,
        ...manifest.networks.flatMap((network) => [network.graph, network.nodes, network.matrix]),
      ]) {
        read[`${blob.bucket}/${blob.key}`] = await blobs.read(blob);
      }
      return read;
    };

    describe('before and after the first build', () => {
      it('a town that was only loaded has no published version', () => {
        expect(versionBeforeBuild).toBeNull();
      });

      it('one build publishes a version, which PlacesApi names', async () => {
        expect(first.outcome).toBe('published');
        expect(await places.publishedCityVersion(cityId)).toEqual({
          cityId,
          versionId: first.manifest.versionId,
        });
      });

      it('the build computed the parents itself: nobody had', async () => {
        const parents: Record<string, string> = {};
        for (const place of town.places) {
          const stored = await base.findPlace(idOf(place.key));
          if (stored?.parentTerritoryId != null) {
            parents[place.key] = keyOf(stored.parentTerritoryId);
          }
        }

        expect(parents).toEqual(expected.parents);
      });

      it('the manifest carries the time zone of the city, the horizon and one network on foot', () => {
        expect(first.manifest).toMatchObject({
          formatVersion: 1,
          cityId,
          timeZone: town.cities[0]?.timeZone,
          horizon: { firstDay, days: defaultCityBuildSettings.horizonDays },
          placeCount: version.length,
        });
        expect(first.manifest.networks.map((network) => network.travelMode)).toEqual(['foot']);
      });

      it('PlacesApi gives the version with the bytes of its network on foot, and none for a mode not built', async () => {
        const [network] = first.manifest.networks;
        if (network === undefined) throw new Error('The version has no network.');

        const city = await places.publishedCity(cityId, 'foot');

        expect(city?.manifest).toEqual(first.manifest);
        expect(city?.places).toEqual(version);
        expect(city?.graph).toEqual(await blobs.read(network.graph));
        expect(city?.nodes).toEqual(await blobs.read(network.nodes));
        expect(city?.matrix).toEqual(await blobs.read(network.matrix));
        expect(await places.publishedCity(cityId, 'bicycle')).toBeNull();
      });
    });

    describe('the town read whole, as the build reads it (S1.1-10)', () => {
      it('gives every Place of the city as it gives each by itself, in ascending order of identifier', async () => {
        const whole = await base.placesOfCity(cityId);

        expect(whole.map((place) => place.placeId)).toEqual(
          town.places.map((place) => idOf(place.key)),
        );
        for (const place of whole) expect(place).toEqual(await base.findPlace(place.placeId));
      });

      it('gives the Access Rules that bind every Place in one query, as they are for each by itself', async () => {
        const whole = await base.combinedAccessRulesOfCity(cityId);

        expect(whole.size).toBe(town.places.length);
        for (const place of town.places) {
          const placeId = idOf(place.key);
          expect(whole.get(placeId), place.key).toEqual(
            await territories.combinedAccessRules(placeId),
          );
        }
        // The town nests Places in Territories: some Place is bound by more than itself.
        expect([...whole.values()].some((rules) => rules.levels.length > 1)).toBe(true);
      });

      it('gives nothing for a city the base does not hold', async () => {
        expect(await base.placesOfCity('city-nobody-loaded')).toEqual([]);
        expect((await base.combinedAccessRulesOfCity('city-nobody-loaded')).size).toBe(0);
      });
    });

    describe('the Places of the version', () => {
      it('are the routable ones, in ascending order of the identifiers the base issued', () => {
        const leftOut = new Set(first.leftOut.map((one) => one.placeId));

        expect(first.placesInBase).toBe(town.places.length);
        expect(version.map((place) => place.placeId)).toEqual(
          town.places.map((place) => idOf(place.key)).filter((placeId) => !leftOut.has(placeId)),
        );
      });

      it('leave out the Place closed for good and the nested Place that is no stop, and say so', () => {
        const closedForGood = town.places
          .filter((place) => place.status === 'permanently-closed')
          .map((place) => place.key);

        expect(closedForGood.length).toBeGreaterThan(0);
        expect(first.leftOut.map((one) => [keyOf(one.placeId), one.reason]).sort()).toEqual(
          [
            ...closedForGood.map((key) => [key, 'permanently-closed']),
            ...expected.nestedPlacesRejectedAsStops.map((key) => [key, 'nested-and-manual']),
          ].sort(),
        );
      });

      it('carry each Venue nobody selected as a Break option only, and no other Place so (PLC-6)', () => {
        const venuesNotSelected = town.places
          .filter((place) => place.kindId === KIND_SELECTED_BY_CURATOR && !place.curatorSelected)
          .map((place) => place.key);

        expect(venuesNotSelected.length).toBeGreaterThan(0);
        expect(
          version
            .filter((place) => place.breakOnly)
            .map((place) => keyOf(place.placeId))
            .sort(),
        ).toEqual([...venuesNotSelected].sort());
        for (const key of venuesNotSelected) expect(inVersion(key).role).toBe('stop');
      });

      it('land with the role of their kind, kind by kind, for every kind the base keeps', async () => {
        const kinds = await base.listKinds();
        expect(kinds.length).toBeGreaterThan(0);

        for (const kind of kinds) {
          const ofKind = version.filter((place) => place.kindId === kind.kindId);

          // The town has a routable Place of every kind the base keeps.
          expect(ofKind.length, `Places of the kind "${kind.kindId}"`).toBeGreaterThan(0);
          for (const place of ofKind) {
            expect(
              { role: place.role, excludedByDefault: place.excludedByDefault },
              `${keyOf(place.placeId)}, of the kind "${kind.kindId}"`,
            ).toEqual({ role: kind.role, excludedByDefault: kind.excludedByDefault });
          }
        }
      });

      it('a plaque is flagged as left out of Routes unless asked, lodging starts or ends a Route, a cinema is near one', () => {
        expect(inVersion('memorial-plaque')).toMatchObject({
          role: 'stop',
          excludedByDefault: true,
        });
        expect(inVersion('hotel').role).toBe('start-or-finish');
        expect(inVersion('hostel').role).toBe('start-or-finish');
        expect(inVersion('cinema').role).toBe('near-route');
        expect(inVersion('planetarium').role).toBe('stop');
        expect(inVersion('park-cafe')).toMatchObject({ role: 'stop', excludedByDefault: false });
      });

      it('keep a Place that is closed for a time, with its status, and none that is closed for good', () => {
        expect(inVersion('watchtower').status).toBe('temporarily-closed');
        expect(version.some((place) => place.status === 'permanently-closed')).toBe(false);
      });

      it('carry the names of the seed, the local one first, and where each Place stands', () => {
        for (const place of version) {
          const seeded = town.places.find((one) => one.key === keyOf(place.placeId));
          const local = seeded?.names.find((name) => name.local);

          expect(place.names[0]?.name).toBe(local?.name);
          expect([...place.names].map((name) => name.locale).sort()).toEqual(
            seeded?.names.map((name) => name.locale).sort(),
          );
          expect(place.location).toEqual(seeded?.location);
        }
      });
    });

    describe('the hours of the version', () => {
      const horizon: HoursHorizon = { firstDay, days: defaultCityBuildSettings.horizonDays };

      it('are what HoursApi resolves over the horizon, for every Place', async () => {
        for (const place of version) {
          const resolved = await hours.resolveHours(place.placeId, horizon);

          expect(place.hoursConfidence).toBe(resolved?.confidence);
          expect(place.intervals).toEqual(resolved?.intervals);
        }
      });

      it('are known exactly where the seed is expected to give known hours', () => {
        expect(
          version
            .filter((place) => place.hoursConfidence === 'known')
            .map((place) => keyOf(place.placeId))
            .sort(),
        ).toEqual(
          expected.hours.known.filter((key) => version.some((one) => one.placeId === idOf(key))),
        );
      });

      it('keep the bound of the garden on the sundial, which states no hours: unknown, and bound', () => {
        const sundial = inVersion('sundial');

        expect(sundial.hoursConfidence).toBe('unknown');
        expect(sundial.intervals).toEqual(inVersion('botanical-garden').intervals);
        expect(sundial.intervals?.length).toBe(horizon.days);
      });

      it('bound nothing where neither the Place nor a Territory above it has known hours', () => {
        expect(inVersion('old-well')).toMatchObject({
          hoursConfidence: 'unknown',
          intervals: null,
        });
      });
    });

    describe('the flags and the scores of the version', () => {
      it('a visit inside a paid Territory is paid, whatever the Place itself states', () => {
        expect(inVersion('botanical-garden').flags.paidEntry).toBe(true);
        expect(inVersion('greenhouse').flags.paidEntry).toBe(true);
        expect(inVersion('sundial').flags.paidEntry).toBe(true);
      });

      it('a Place of which no price is known is not paid, and neither is a free one', () => {
        expect(inVersion('old-well').flags.paidEntry).toBe(false);
        expect(inVersion('city-park').flags.paidEntry).toBe(false);
        expect(inVersion('viewpoint').flags.paidEntry).toBe(false);
      });

      it('the flag "inside" says what the experience says, for every Place', () => {
        for (const place of version) {
          expect(place.flags.inside).toBe(place.experience === 'inside');
        }
        expect(inVersion('history-museum').flags.inside).toBe(true);
      });

      it('a memorial and a plaque raise the flag of the cemeteries and memorials', () => {
        expect(inVersion('war-memorial').flags.cemeteryOrMemorial).toBe(true);
        expect(inVersion('memorial-plaque').flags.cemeteryOrMemorial).toBe(true);
        expect(inVersion('town-hall').flags.cemeteryOrMemorial).toBe(false);
      });

      it('a Place keeps the scores it has, and gets the fallback on the themes it has none for', () => {
        const seeded = town.places.find((place) => place.key === 'town-hall');
        const scores = new Map(
          inVersion('town-hall').themeScores.map((one) => [one.themeId, one.score]),
        );

        expect(seeded?.themeScores.length).toBeGreaterThan(0);
        for (const own of seeded?.themeScores ?? [])
          expect(scores.get(own.themeId)).toBe(own.score);
      });

      it('a Place nothing has scored is scored by its kind and tags, as whole numbers', () => {
        const scores = inVersion('clock-tower').themeScores;

        expect(scores.length).toBeGreaterThan(0);
        for (const { score } of scores) expect(Number.isInteger(score)).toBe(true);
        expect(first.manifest.scoreVersions.length).toBeGreaterThan(0);
      });
    });

    describe('what a client reads of the town', () => {
      it('the city is listed with its areas and its published version', async () => {
        const listed = (await register.listCities()).find((city) => city.cityId === cityId);
        const [seeded] = town.cities;

        expect(listed).toMatchObject({
          cityId,
          regionId: seeded?.regionId,
          timeZone: seeded?.timeZone,
          languages: seeded?.languages,
          versionId: first.manifest.versionId,
        });
        // The areas that belong to the city, and not the one outside every city.
        expect(listed?.areas.map((area) => area.areaId)).toEqual(
          town.areas
            .filter((area) => area.cityId === cityId)
            .map((area) => area.areaId)
            .sort(),
        );
        expect(town.areas.some((area) => area.cityId === null)).toBe(true);
      });

      it('the city and its areas are listed with the names the seed gives them, by language', async () => {
        const listed = (await register.listCities()).find((city) => city.cityId === cityId);
        const byLocale = (names: readonly { locale: string; name: string }[]) =>
          [...names].sort((a, b) => (a.locale < b.locale ? -1 : 1));

        expect(listed?.names).toEqual(byLocale(town.cities[0]?.names ?? []));
        for (const area of listed?.areas ?? []) {
          const seeded = town.areas.find((one) => one.areaId === area.areaId);
          expect(area.names).toEqual(byLocale(seeded?.names ?? []));
        }
      });
    });

    describe('the same inputs twice, and a changed input', () => {
      it('built again, the version has the same identifier and byte-identical blobs', async () => {
        const before = await blobsOf(first.manifest);

        const again = await build.buildCity({
          cityId,
          firstDay,
          // The instant of a build is no input when the first day is given.
          now: new Date('2033-07-19T23:59:59Z'),
        });

        expect(again.manifest).toEqual(first.manifest);
        expect(again.outcome).toBe('already-published');
        expect(await blobsOf(again.manifest)).toEqual(before);
        expect((await places.publishedCityVersion(cityId))?.versionId).toBe(
          first.manifest.versionId,
        );
      });

      it('a changed name of one Place gives a new identifier, and the new version is the published one', async () => {
        const placeId = idOf('clock-tower');
        const original = (await base.findPlace(placeId))?.names.find((name) => name.local);
        if (original === undefined) throw new Error('The Place has no local name.');

        await unitOfWork.run((tx) =>
          base.putPlaceName(tx, placeId, { ...original, name: `${original.name} (nova)` }),
        );
        const changed = await build.buildCity({ cityId, firstDay, now });

        expect(changed.outcome).toBe('published');
        expect(changed.manifest.versionId).not.toBe(first.manifest.versionId);
        expect(changed.manifest.places.sha256).not.toBe(first.manifest.places.sha256);
        expect(await places.publishedCityVersion(cityId)).toEqual({
          cityId,
          versionId: changed.manifest.versionId,
        });

        // The earlier version is still there, as it was: a version never changes.
        expect(await register.manifestOfVersion(cityId, first.manifest.versionId)).toEqual(
          first.manifest,
        );
        expect(await blobs.readPlaces(first.manifest.places)).toEqual(version);

        // Taken back, the change gives the first identifier again, and that version is published again.
        await unitOfWork.run((tx) => base.putPlaceName(tx, placeId, original));
        const back = await build.buildCity({ cityId, firstDay, now });

        expect(back.manifest).toEqual(first.manifest);
        expect(back.outcome).toBe('published');
        expect((await places.publishedCityVersion(cityId))?.versionId).toBe(
          first.manifest.versionId,
        );
      });

      it('the next day gives a new identifier: the horizon is an input', async () => {
        const nextDay = await build.buildCity({ cityId, firstDay: '2031-01-07', now });

        expect(nextDay.manifest.versionId).not.toBe(first.manifest.versionId);
        expect(nextDay.manifest.horizon.firstDay).toBe('2031-01-07');

        // Back to the first day, for the tests that follow.
        await build.buildCity({ cityId, firstDay, now });
      });

      it('a city the base does not hold is refused, and nothing is published for it', async () => {
        await expect(
          build.buildCity({ cityId: 'city-nobody-loaded', firstDay, now }),
        ).rejects.toBeInstanceOf(UnknownCityError);
        expect(await places.publishedCityVersion('city-nobody-loaded')).toBeNull();
      });
    });

    describe('a second invented city, added by loading its data only', () => {
      let second: SeedSummary;
      let built: CityBuildReport;

      beforeAll(async () => {
        const given = context();
        const folder = await given.writeSeed(smallSeed());

        second = await unitOfWork.run((tx) => given.seed.loadSeed(tx, folder));
        built = await build.buildCity({ cityId: second.cityId, firstDay, now });
      });

      it('is another city than the town', () => {
        expect(second.cityId).not.toBe(cityId);
      });

      it('is published by the same build, with its own Places and its own identifier', async () => {
        const read = await places.publishedCity(second.cityId, 'foot');

        expect(built.outcome).toBe('published');
        expect(built.manifest.cityId).toBe(second.cityId);
        expect(built.manifest.versionId).not.toBe(first.manifest.versionId);
        expect(read?.manifest).toEqual(built.manifest);
        expect(read?.places.map((place) => place.placeId)).toEqual(
          ['yard', 'statue', 'kiosk'].map((key) => second.placeIds[key]),
        );
      });

      it('has its Places bound by its own Territory and scored by the same table', async () => {
        const read = await places.publishedCity(second.cityId, 'foot');
        const statue = read?.places.find((place) => place.placeId === second.placeIds['statue']);
        const yard = read?.places.find((place) => place.placeId === second.placeIds['yard']);

        // The statue stands in the yard: it states no hours, and the yard's bind it.
        expect(statue?.hoursConfidence).toBe('unknown');
        expect(statue?.intervals).toEqual(yard?.intervals);
        expect(yard?.intervals?.length).toBe(defaultCityBuildSettings.horizonDays);
        expect(statue?.flags.paidEntry).toBe(true);
        expect(built.manifest.scoreVersions).toEqual(first.manifest.scoreVersions);
      });

      it('leaves the town as it was: its published version is the same', async () => {
        expect((await places.publishedCity(cityId, 'foot'))?.manifest).toEqual(first.manifest);
      });

      it('is listed beside the town, each with its own version', async () => {
        const listed = new Map(
          (await register.listCities()).map((city) => [city.cityId, city.versionId]),
        );

        expect(listed.get(cityId)).toBe(first.manifest.versionId);
        expect(listed.get(second.cityId)).toBe(built.manifest.versionId);
      });

      it('is listed with its names and those of its area, by language', async () => {
        const listed = (await register.listCities()).find((city) => city.cityId === second.cityId);

        expect(listed?.names).toEqual([
          { locale: 'en', name: 'City A' },
          { locale: 'eo', name: 'Local name of the city' },
        ]);
        expect(listed?.areas.map((area) => [area.areaId, area.names])).toEqual([
          [
            'area-centre',
            [
              { locale: 'en', name: 'Centre' },
              { locale: 'eo', name: 'Local name of the centre' },
            ],
          ],
        ]);
      });
    });

    describe('the town built again beside the other cities, with popularity', () => {
      let rebuilt: CityBuildReport;
      let rebuiltPlaces: readonly CityVersionPlace[];
      let listedBefore: readonly { cityId: string; versionId: string | null }[];
      /** The value the composite is set to give each Place of the town, by key. */
      const valueOf = (index: number): number => (index * 1231) % 10_001;

      beforeAll(async () => {
        popularity.set(
          cityId,
          Object.fromEntries(town.places.map((place, index) => [idOf(place.key), valueOf(index)])),
        );
        listedBefore = await register.listCities();
        rebuilt = await build.buildCity({ cityId, firstDay, now });
        rebuiltPlaces = await blobs.readPlaces(rebuilt.manifest.places);
      });

      it('holds the same Places as the first build, each the same apart from its popularity', () => {
        const withoutPopularity = (list: readonly CityVersionPlace[]) =>
          list.map((place) => ({ ...place, popularity: 0, unknownPopularity: false }));

        expect(rebuilt.outcome).toBe('published');
        expect(withoutPopularity(rebuiltPlaces)).toEqual(withoutPopularity(version));
        expect(rebuilt.leftOut).toEqual(first.leftOut);
      });

      it('gives each Place the value the composite gave it', () => {
        for (const place of rebuiltPlaces) {
          const index = town.places.findIndex((one) => idOf(one.key) === place.placeId);
          expect(place.popularity, keyOf(place.placeId)).toBe(valueOf(index));
        }
        expect(rebuiltPlaces.some((place) => place.popularity > 0)).toBe(true);
      });

      it('has the manifest of the first build but for the Places, the popularity and the identifier', () => {
        const apart = (manifest: CityVersionManifest) => ({
          ...manifest,
          versionId: null,
          places: null,
          popularity: null,
        });

        expect(apart(rebuilt.manifest)).toEqual(apart(first.manifest));
        expect(first.manifest.popularity).toBeNull();
        expect(rebuilt.manifest.popularity).not.toBeNull();
        expect(rebuilt.manifest.popularity?.restricted).toBe(false);
        expect(rebuilt.manifest.inputs).toEqual([]);
        expect(rebuilt.manifest.versionId).not.toBe(first.manifest.versionId);
      });

      it('is the published version of the town, and every other city keeps its own', async () => {
        const after = new Map(
          (await register.listCities()).map((city) => [city.cityId, city.versionId]),
        );

        expect(after.get(cityId)).toBe(rebuilt.manifest.versionId);
        for (const other of listedBefore.filter((city) => city.cityId !== cityId)) {
          expect(after.get(other.cityId), other.cityId).toBe(other.versionId);
        }
        expect(listedBefore.length).toBeGreaterThan(1);
      });
    });

    describe('the town with the popularity its Sources are recorded to give (S1.1-11)', () => {
      /** The Places of the town no Source of the recordings knows, by key. */
      const unknownKeys = [
        'old-well',
        'arcade-mosaic',
        'memorial-plaque',
        'old-bathhouse',
        'tavern',
        'tea-room',
        'hotel',
        'hostel',
        'cinema',
      ];
      const prior = Math.round(STARTING_POPULARITY_CONFIG.settings.prior * 10_000);
      let doubles: ReturnType<typeof openBaseDoubles>;
      let replayed: CityBuildReport;
      let replayedPlaces: readonly CityVersionPlace[];

      beforeAll(async () => {
        const given = context();
        doubles = openBaseDoubles();
        // Popularity as the module binds it, with a double of each connector that is never asked.
        const recorded = new PopularityService(
          new SqlPopularityStore(given.database, unitOfWork),
          new SqlPopularityPlaces(given.database),
          Object.values(doubles),
          undefined,
          new FilePopularityRecordings(),
        );
        await recorded.replayCity(cityId, given.townSeedDir);
        replayed = await new CityBuild(
          base,
          given.territories,
          hours,
          unitOfWork,
          register,
          blobs,
          given.networks,
          given.maps,
          defaultCityBuildSettings,
          recorded,
          new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
        ).buildCity({ cityId, firstDay, now });
        replayedPlaces = await blobs.readPlaces(replayed.manifest.places);
      });

      it('carries a popularity value for every Place, composed of the recordings and asking no Source', () => {
        expect(replayedPlaces.map((place) => place.placeId)).toEqual(
          version.map((place) => place.placeId),
        );
        for (const place of replayedPlaces) {
          expect(place.popularity, keyOf(place.placeId)).toBeGreaterThan(0);
        }
        for (const double of Object.values(doubles)) expect(double.requests).toEqual([]);
        expect(replayed.manifest.popularity).toMatchObject({
          configId: STARTING_POPULARITY_CONFIG.configId,
          restricted: false,
        });
        expect(replayed.manifest.popularity?.sources.map((one) => one.sourceId)).toEqual([
          'osm-tags',
          'qrank',
          'wikidata-heritage',
          'wikidata-languages',
          'wikivoyage-listings',
        ]);
      });

      it('marks the Places no Source knows, which have the prior, and no other', () => {
        const unknown = replayedPlaces.filter((place) => place.unknownPopularity);

        expect(unknown.map((place) => keyOf(place.placeId)).sort()).toEqual(
          unknownKeys.filter((key) => version.some((one) => one.placeId === idOf(key))).sort(),
        );
        for (const place of unknown) expect(place.popularity).toBe(prior);
        // Built before any run of the composite, the town knew nothing of any Place.
        expect(version.every((place) => place.unknownPopularity)).toBe(true);
      });

      it('ranks the well known above the little known', () => {
        const valueOf = (key: string): number =>
          replayedPlaces.find((place) => place.placeId === idOf(key))?.popularity ?? Number.NaN;

        expect(valueOf('town-hall')).toBeGreaterThan(valueOf('history-museum'));
        expect(valueOf('history-museum')).toBeGreaterThan(prior);
        expect(valueOf('sundial')).toBeLessThan(prior);
      });

      it('gives each Place the category its tags say, as every build does', () => {
        const categoryOfKey = (key: string): string | null =>
          replayedPlaces.find((place) => place.placeId === idOf(key))?.categoryId ?? null;

        expect(categoryOfKey('history-museum')).toBe('museum');
        expect(categoryOfKey('war-memorial')).toBe('memorial');
        expect(categoryOfKey('arcade-mosaic')).toBe('mural');
        expect(categoryOfKey('city-park')).toBe('garden');
        expect(categoryOfKey('old-well')).toBeNull();
        expect(inVersion('history-museum').categoryId).toBe('museum');
      });
    });

    describe('a city of thousands of Places beside the others, loaded and built in bulk', () => {
      const seed: Seed = generatedSeed(LARGE_CITY);
      let loaded: SeedSummary;
      let report: CityBuildReport;

      it(
        `is loaded in minutes, not hours: ${String(LARGE_CITY.places)} Places in one unit of work`,
        async () => {
          const given = context();
          const started = performance.now();
          loaded = await unitOfWork.run((tx) =>
            given.seed.loadSeed(tx, { seed, origin: '(generated)' }),
          );
          const elapsed = performance.now() - started;

          expect(loaded.cityId).toBe(LARGE_CITY.cityId);
          expect(Object.keys(loaded.placeIds)).toHaveLength(LARGE_CITY.places);
          expect(elapsed, `loading took ${String(Math.round(elapsed))} ms`).toBeLessThan(
            LARGE_CITY_LIMIT_MS,
          );
        },
        LARGE_CITY_LIMIT_MS,
      );

      it(
        'is built in minutes, not hours, and every part of the build is timed',
        async () => {
          const started = performance.now();
          report = await build.buildCity({ cityId: LARGE_CITY.cityId, firstDay, now });
          const elapsed = performance.now() - started;

          expect(report.outcome).toBe('published');
          expect(report.placesInBase).toBe(LARGE_CITY.places);
          expect(report.manifest.placeCount + report.leftOut.length).toBe(LARGE_CITY.places);
          expect(report.phases.map((one) => one.phase)).toContain('hours');
          expect(elapsed, `building took ${String(Math.round(elapsed))} ms`).toBeLessThan(
            LARGE_CITY_LIMIT_MS,
          );
        },
        LARGE_CITY_LIMIT_MS,
      );

      it('carries its Venues nobody selected as Break options, and binds Places inside its parks', async () => {
        const built = await blobs.readPlaces(report.manifest.places);
        const keyOfLarge = new Map(Object.entries(loaded.placeIds).map(([key, id]) => [id, key]));
        const unselected = seed.places.filter(
          (place) => place.kindId === KIND_SELECTED_BY_CURATOR && !place.curatorSelected,
        );

        expect(built.filter((place) => place.breakOnly)).toHaveLength(
          unselected.filter((place) => !place.hidden).length,
        );
        // A Place on the grid inside a park takes the park's hours when it states none of its own.
        const bound = built.filter(
          (place) =>
            place.intervals !== null &&
            seed.places.find((one) => one.key === keyOfLarge.get(place.placeId))?.accessRules ===
              null,
        );
        expect(bound.length).toBeGreaterThan(0);
      });

      it('leaves the town as it was', async () => {
        expect((await places.publishedCityVersion(cityId))?.versionId).toBe(
          (await register.publishedManifest(cityId))?.versionId,
        );
        expect((await register.listCities()).map((city) => city.cityId)).toContain(
          LARGE_CITY.cityId,
        );
      });
    });
  });
}
