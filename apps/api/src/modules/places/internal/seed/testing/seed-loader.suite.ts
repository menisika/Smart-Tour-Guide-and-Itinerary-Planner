import type { Boundary, LocalizedName, Place } from '@promenade/contracts';
import { beforeAll, describe, expect, it } from 'vitest';

import { type Database, sql, type UnitOfWork } from '../../../../../platform/database/index.ts';
import type { HoursApi, SeedSummary } from '../../../places.api.ts';
import { PlacesBase } from '../../base/places-base.ts';
import type { Seed, SeedPlace } from '../../seed-format.ts';
import { readSeed } from '../seed-files.ts';
import { SeedLoader, SeedNotIntoEmptyBaseError, SeedPlaceRefusedError } from '../seed-loader.ts';
import { neighbourSeed, type SeedContent, smallSeed, smallSeedWith } from './small-seed.ts';

/**
 * What loading a seed must leave in the base, shown against a real Postgres
 * with the migrations applied and nothing in it: `apps/api/integration/` runs
 * this suite on a database of its own (`pnpm test:integration`).
 *
 * The seed it loads is the fixed town's, which it is handed as a folder and
 * knows by nothing else: it compares the base with the files, whatever they
 * hold. A module may not write a file, so the folder of a seed made for one
 * test is written by the caller.
 */
export interface SeedLoaderContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  /** The part of the module that keeps the calendars, as it is bound in the module. */
  readonly hours: Pick<HoursApi, 'putHolidayCalendarDays' | 'holidayCalendarDays'>;
  /** The folder of the fixed town's seed. */
  readonly townSeedDir: string;
  /** Writes the files of a seed into a new folder and gives its path. */
  readonly writeSeed: (content: SeedContent) => Promise<string>;
}

/** A boundary that crosses itself: the database refuses it. */
const bowTie: Boundary = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [0.12, 0.12],
        [0.14, 0.14],
        [0.14, 0.12],
        [0.12, 0.14],
        [0.12, 0.12],
      ],
    ],
  ],
};

export function describeSeedLoader(context: () => SeedLoaderContext): void {
  describe('loading a seed into the base of Places', () => {
    let base: PlacesBase;
    let database: Database;
    let unitOfWork: UnitOfWork;
    let hours: SeedLoaderContext['hours'];
    let loader: SeedLoader;
    let writeSeed: SeedLoaderContext['writeSeed'];

    let townSeedDir: string;
    let town: Seed;
    let summary: SeedSummary;

    const load = (seedDir: string) => unitOfWork.run((tx) => loader.loadSeed(tx, seedDir));

    beforeAll(async () => {
      const given = context();
      database = given.database;
      unitOfWork = given.unitOfWork;
      hours = given.hours;
      writeSeed = given.writeSeed;
      townSeedDir = given.townSeedDir;
      base = new PlacesBase(given.database);
      loader = new SeedLoader(base, hours);

      town = await readSeed(townSeedDir);
      summary = await load(townSeedDir);
    });

    const cityOfTown = () => {
      const [city] = town.cities;
      if (city === undefined) throw new Error('The seed holds no city.');
      return city;
    };

    const idOf = (key: string): string => {
      const placeId = summary.placeIds[key];
      if (placeId === undefined) throw new Error(`The summary has no Place "${key}".`);
      return placeId;
    };

    describe('the fixed town, into an empty base', () => {
      it('reports the city and how much it wrote', () => {
        expect(summary.cityId).toBe(cityOfTown().cityId);
        expect(summary.places).toBe(town.places.length);
        expect(summary.territories).toBe(
          town.places.filter((place) => place.boundary !== null).length,
        );
        expect(summary.entrances).toBe(town.entrances.length);
        expect(Object.keys(summary.placeIds).sort()).toEqual(
          town.places.map((place) => place.key).sort(),
        );
      });

      it('leaves the regions with their names, the city and its areas as the files state them', async () => {
        // The base gives the names of a region in ascending order of language (S1.3-08).
        expect(await base.listRegions()).toEqual(
          [...town.regions]
            .sort((a, b) => a.regionId.localeCompare(b.regionId))
            .map((region) =>
              region.names === undefined
                ? region
                : {
                    ...region,
                    names: [...region.names].sort((a, b) => a.locale.localeCompare(b.locale)),
                  },
            ),
        );
        expect(town.regions.every((region) => (region.names?.length ?? 0) > 0)).toBe(true);
        const { names: _cityNames, ...city } = cityOfTown();
        expect(await base.findCity(city.cityId)).toEqual(city);
        for (const { names: _areaNames, ...area } of town.areas) {
          expect(await base.findArea(area.areaId)).toEqual(area);
        }
      });

      it('keeps the names of the city and of its areas, one per language (S1.1-10)', async () => {
        const byLocale = (names: readonly LocalizedName[]) =>
          [...names].sort((a, b) => a.locale.localeCompare(b.locale));

        expect(await base.namesOfCity(cityOfTown().cityId)).toEqual(byLocale(cityOfTown().names));
        for (const area of town.areas) {
          expect(await base.namesOfArea(area.areaId), area.areaId).toEqual(byLocale(area.names));
        }
      });

      it('leaves the days of the calendar the city follows', async () => {
        for (const calendar of town.holidayCalendars) {
          expect(await hours.holidayCalendarDays(calendar.holidayCalendarId)).toEqual(
            [...calendar.days].sort((a, b) => a.day.localeCompare(b.day)),
          );
        }
      });

      it('issues the identifiers of the Places in the order of their file', () => {
        const issued = town.places.map((place) => BigInt(idOf(place.key)));

        expect(issued).toEqual([...issued].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
        expect(new Set(issued).size).toBe(town.places.length);
      });

      it('leaves every Place as its file states it, in the city, with no parent', async () => {
        const kinds = new Map((await base.listKinds()).map((kind) => [kind.kindId, kind]));
        const city = cityOfTown();

        const asStored = (place: SeedPlace): Place => {
          const { key, experience, ...attributes } = place;
          const byDefault = kinds.get(place.kindId)?.defaultExperience;
          if (byDefault === undefined) throw new Error(`No kind "${place.kindId}".`);

          return {
            ...attributes,
            placeId: idOf(key),
            regionId: city.regionId,
            cityId: city.cityId,
            experience: experience ?? byDefault,
            parentTerritoryId: null,
            // The base gives the local name first, then names by language; scores by theme;
            // parking points by Travel Mode.
            names: [...place.names].sort(
              (a, b) => Number(b.local) - Number(a.local) || a.locale.localeCompare(b.locale),
            ),
            themeScores: [...place.themeScores].sort((a, b) => a.themeId.localeCompare(b.themeId)),
            parking: [...place.parking].sort((a, b) => a.travelMode.localeCompare(b.travelMode)),
          };
        };

        for (const place of town.places) {
          expect(await base.findPlace(idOf(place.key)), place.key).toEqual(asStored(place));
        }
      });

      it('leaves the Entrances at their Territories, in the order of their file', async () => {
        for (const territory of town.places.filter((place) => place.boundary !== null)) {
          const stored = await base.listEntrances(idOf(territory.key));

          expect(
            stored.map((entrance) => entrance.location),
            territory.key,
          ).toEqual(
            town.entrances
              .filter((entrance) => entrance.territory === territory.key)
              .map((entrance) => entrance.location),
          );
        }
      });

      it('counts the Places in the city and nowhere else', async () => {
        expect(await base.countPlaces()).toEqual([
          {
            regionId: cityOfTown().regionId,
            cityId: cityOfTown().cityId,
            places: town.places.length,
          },
        ]);
      });
    });

    describe('a seed is loaded whole or not at all', () => {
      it('is refused a second time, and the base stays as it was', async () => {
        await expect(load(townSeedDir)).rejects.toBeInstanceOf(SeedNotIntoEmptyBaseError);

        expect(await base.countPlaces()).toEqual([
          {
            regionId: cityOfTown().regionId,
            cityId: cityOfTown().cityId,
            places: town.places.length,
          },
        ]);
      });

      it('gives a city loaded before its names were kept the names it lacks, and keeps the others', async () => {
        const city = cityOfTown();
        const [area] = town.areas;
        const [kept, lacking] = [...city.names].sort((a, b) => a.locale.localeCompare(b.locale));
        if (area === undefined || kept === undefined || lacking === undefined) {
          throw new Error('The fixed town needs an area and a city named in two languages.');
        }
        const renamed = `${kept.name} (renamed)`;
        await database.query(sql`
          delete from places.city_name where city_id = ${city.cityId} and locale = ${lacking.locale}
        `);
        await database.query(sql`
          update places.city_name set name = ${renamed}
           where city_id = ${city.cityId} and locale = ${kept.locale}
        `);
        await database.query(sql`delete from places.area_name where area_id = ${area.areaId}`);

        const outcome = await unitOfWork.run((tx) => loader.ensureSeedLoaded(tx, townSeedDir));

        expect(outcome).toEqual({ cityId: city.cityId, loaded: false });
        expect(await base.namesOfCity(city.cityId)).toEqual(
          [{ locale: kept.locale, name: renamed }, lacking].sort((a, b) =>
            a.locale.localeCompare(b.locale),
          ),
        );
        expect(await base.namesOfArea(area.areaId)).toEqual(
          [...area.names].sort((a, b) => a.locale.localeCompare(b.locale)),
        );
        expect((await base.countPlaces()).find((count) => count.cityId === city.cityId)).toEqual({
          regionId: city.regionId,
          cityId: city.cityId,
          places: town.places.length,
        });

        await database.query(sql`
          update places.city_name set name = ${kept.name}
           where city_id = ${city.cityId} and locale = ${kept.locale}
        `);
      });

      it('leaves nothing behind when the database refuses one of its Places', async () => {
        const [yard, ...others] = smallSeed()['places.json'] as Record<string, unknown>[];
        const broken = await writeSeed(
          smallSeedWith('places.json', [...others, { ...yard, boundary: bowTie }]),
        );

        const refused = await load(broken).catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(SeedPlaceRefusedError);
        expect((refused as SeedPlaceRefusedError).key).toBe('yard');
        expect(await base.findCity('city-a')).toBeNull();
        expect(await hours.holidayCalendarDays('calendar-a')).toEqual([]);
        expect((await base.listRegions()).map((region) => region.regionId)).not.toContain(
          'country-a',
        );
        expect((await base.countPlaces()).map((count) => count.cityId)).toEqual([
          cityOfTown().cityId,
        ]);
      });
    });

    describe('a second city is data', () => {
      let second: SeedSummary;

      beforeAll(async () => {
        second = await load(await writeSeed(smallSeed()));
      });

      it('is loaded beside the first by the same loader, with nothing changed but the files', async () => {
        expect(second).toMatchObject({ cityId: 'city-a', places: 3, territories: 1, entrances: 1 });
        expect((await base.listCities()).map((city) => city.cityId).sort()).toEqual(
          [cityOfTown().cityId, 'city-a'].sort(),
        );
        expect(await base.countPlaces()).toContainEqual({
          regionId: 'province-a1',
          cityId: 'city-a',
          places: 3,
        });
        expect(await base.listEntrances(second.placeIds['yard'] ?? '')).toHaveLength(1);
      });

      it('has a Place experienced as its kind says, and one as its file says against its kind', async () => {
        const yard = await base.findPlace(second.placeIds['yard'] ?? '');
        const kiosk = await base.findPlace(second.placeIds['kiosk'] ?? '');

        // Nature is seen from outside; a Venue is visited inside unless its file says otherwise.
        expect(yard?.experience).toBe('outside');
        expect(kiosk?.experience).toBe('outside');
        expect(kiosk?.curatorSelected).toBe(true);
      });

      it("keeps its names in two languages, the same names in nobody else's", async () => {
        expect(await base.namesOfCity('city-a')).toEqual([
          { locale: 'en', name: 'City A' },
          { locale: 'eo', name: 'Local name of the city' },
        ]);
        expect(await base.namesOfArea('area-centre')).toEqual([
          { locale: 'en', name: 'Centre' },
          { locale: 'eo', name: 'Local name of the centre' },
        ]);
        expect(await base.namesOfCity(cityOfTown().cityId)).toEqual(
          [...cityOfTown().names].sort((a, b) => a.locale.localeCompare(b.locale)),
        );
      });

      it('is refused a second time too, and the refusal names its city and its area', async () => {
        const refused = await load(await writeSeed(smallSeed())).catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
        expect((refused as SeedNotIntoEmptyBaseError).held).toEqual([
          'the city "city-a"',
          'the area "area-centre"',
        ]);
      });
    });

    describe('a city of the same region, following the same calendar', () => {
      let third: SeedSummary;

      beforeAll(async () => {
        third = await load(await writeSeed(neighbourSeed()));
      });

      it('is loaded beside the city it shares them with', async () => {
        expect(third.cityId).toBe('city-a2');
        expect(await base.findCity('city-a2')).toMatchObject({
          regionId: 'province-a1',
          holidayCalendarId: 'calendar-a',
        });
        expect(await base.countPlaces()).toContainEqual({
          regionId: 'province-a1',
          cityId: 'city-a2',
          places: 3,
        });
      });

      it('leaves the region and the calendar as they were', async () => {
        expect(
          (await base.listRegions()).filter((region) => region.regionId.startsWith('country-a')),
        ).toEqual([{ regionId: 'country-a', parentRegionId: null }]);
        expect(await hours.holidayCalendarDays('calendar-a')).toEqual([
          { day: '2031-03-03', kind: 'holiday' },
          { day: '2031-03-08', kind: 'working-day' },
        ]);
      });

      it('issues its identifiers after those of every city loaded before it', () => {
        const before = Object.values(summary.placeIds).map(BigInt);
        const after = Object.values(third.placeIds).map(BigInt);

        expect(after.every((id) => before.every((earlier) => id > earlier))).toBe(true);
      });

      it('is refused when it states the calendar it shares with other days, and nothing is written', async () => {
        const content = neighbourSeed('city-a3');
        const refused = await load(
          await writeSeed({
            ...content,
            'holiday-calendars.json': [
              { holidayCalendarId: 'calendar-a', days: [{ day: '2031-03-03', kind: 'holiday' }] },
            ],
          }),
        ).catch((error: unknown) => error);

        expect((refused as SeedNotIntoEmptyBaseError).held).toEqual([
          'the calendar "calendar-a" with other days than the seed states',
        ]);
        expect(await base.findCity('city-a3')).toBeNull();
      });
    });
  });
}
