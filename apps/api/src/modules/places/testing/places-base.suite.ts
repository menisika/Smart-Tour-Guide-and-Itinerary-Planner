import {
  type Area,
  type Boundary,
  type City,
  hoursConfidences,
  type PlaceName,
  placeKinds,
  placeNameOrigins,
  placeStatuses,
  type PlaceThemeScore,
  SCORE_SCALE,
  themeIds,
  travelModes,
} from '@promenade/contracts';
import { beforeAll, describe, expect, it } from 'vitest';

import { type Database, sql, type UnitOfWork } from '../../../platform/database/index.ts';
import {
  type NewPlace,
  NotATerritoryError,
  PlacesBase,
  UnknownPlaceError,
  UnknownPlaceKindError,
  UnknownTimeZoneError,
} from '../internal/base/places-base.ts';
import { placeAttributes } from '../internal/base/provenance.ts';

/**
 * What the base of Places must keep, shown against a real Postgres with the
 * migrations applied: `apps/api/integration/` runs this suite on a database
 * of its own (`pnpm test:integration`). A module does not hold the pool, so
 * the suite is given the two database services it would be injected with.
 *
 * Everything here is invented and lies at a point of open sea: the suite
 * names no city, and its languages and time zones belong to none.
 */
export interface PlacesBaseContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
}

/** A rectangle of open sea, as a boundary. */
function rectangle(west: number, south: number, east: number, north: number): Boundary {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    ],
  };
}

/** The data of two cities: everything that tells them apart is in these rows. */
const calendars = ['calendar-a', 'calendar-b'];
const regions = [
  { regionId: 'country-a', parentRegionId: null },
  { regionId: 'province-a1', parentRegionId: 'country-a' },
  { regionId: 'country-b', parentRegionId: null },
  // A country without a city: its Places are counted by the region alone.
  { regionId: 'country-c', parentRegionId: null },
];
const cities: readonly City[] = [
  {
    cityId: 'city-a',
    regionId: 'province-a1',
    boundary: rectangle(0.1, 0.1, 0.2, 0.2),
    timeZone: 'Etc/GMT-3',
    holidayCalendarId: 'calendar-a',
    graphMarginMeters: 1500,
    languages: ['eo', 'en'],
  },
  {
    cityId: 'city-b',
    regionId: 'country-b',
    // Two parts: a city with an exclave.
    boundary: {
      type: 'MultiPolygon',
      coordinates: [
        ...rectangle(0.5, 0.5, 0.6, 0.6).coordinates,
        ...rectangle(0.7, 0.5, 0.75, 0.55).coordinates,
      ],
    },
    timeZone: 'Etc/GMT+5',
    holidayCalendarId: 'calendar-b',
    graphMarginMeters: 0,
    languages: ['la', 'zz-invented', 'en'],
  },
];
const areas: readonly Area[] = [
  {
    areaId: 'area-centre',
    regionId: 'province-a1',
    cityId: 'city-a',
    boundary: rectangle(0.12, 0.12, 0.15, 0.15),
    openedToCurator: true,
  },
  {
    // Belongs to the city and lies outside its boundary.
    areaId: 'area-beyond',
    regionId: 'province-a1',
    cityId: 'city-a',
    boundary: rectangle(0.3, 0.3, 0.35, 0.35),
    openedToCurator: false,
  },
  {
    // Outside every city.
    areaId: 'area-country',
    regionId: 'country-b',
    cityId: null,
    boundary: rectangle(0.9, 0.9, 0.95, 0.95),
    openedToCurator: false,
  },
];

const sight: NewPlace = {
  regionId: 'province-a1',
  cityId: 'city-a',
  kindId: 'sight',
  status: 'open',
  typicalVisitSeconds: 600,
  parentTerritoryId: null,
  manual: false,
  triggerRadiusMeters: null,
  hidden: false,
  themeScores: [],
  location: { latitude: 0.15, longitude: 0.15 },
  boundary: null,
  names: [{ locale: 'eo', name: 'Local name', origin: 'source', local: true }],
  accessRules: null,
  parking: [],
};

const noReferences = { setBy: null, confirmedBy: null };

export function describePlacesBase(context: () => PlacesBaseContext): void {
  describe('the base of Places', () => {
    let base: PlacesBase;
    let unitOfWork: UnitOfWork;

    beforeAll(async () => {
      const given = context();
      unitOfWork = given.unitOfWork;
      base = new PlacesBase(given.database);

      await unitOfWork.run(async (tx) => {
        for (const calendar of calendars) await base.addHolidayCalendar(tx, calendar);
        for (const region of regions) await base.addRegion(tx, region);
        for (const city of cities) await base.addCity(tx, city);
        for (const area of areas) await base.addArea(tx, area);
      });
    });

    const create = (place: NewPlace) => unitOfWork.run((tx) => base.createPlace(tx, place));

    describe('regions, cities and areas', () => {
      it('keeps two cities with different time zones, languages and calendars, from data alone', async () => {
        for (const city of cities) expect(await base.findCity(city.cityId)).toEqual(city);

        expect(await base.listCities()).toEqual(cities);
        expect(new Set(cities.map((city) => city.timeZone)).size).toBe(2);
        expect(new Set(cities.map((city) => city.holidayCalendarId)).size).toBe(2);
        expect(cities[0]?.languages).not.toEqual(cities[1]?.languages);
      });

      it('does not know a city that was not loaded', async () => {
        expect(await base.findCity('city-nowhere')).toBeNull();
      });

      it('keeps a region under a region, and a country under nothing', async () => {
        expect(await base.listRegions()).toEqual(
          [...regions].sort((a, b) => a.regionId.localeCompare(b.regionId)),
        );
      });

      it('keeps an area opened to a Curator, one beyond its city, and one outside every city', async () => {
        for (const area of areas) expect(await base.findArea(area.areaId)).toEqual(area);
      });

      it('refuses a city in a time zone that does not exist, before the database is asked', async () => {
        const city = { ...cities[0], cityId: 'city-c', timeZone: 'Nowhere/Never' } as City;

        await expect(unitOfWork.run((tx) => base.addCity(tx, city))).rejects.toBeInstanceOf(
          UnknownTimeZoneError,
        );
        expect(await base.findCity('city-c')).toBeNull();
      });

      it('refuses a city whose calendar is not in the base', async () => {
        const city = { ...cities[0], cityId: 'city-d', holidayCalendarId: 'calendar-z' } as City;

        await expect(unitOfWork.run((tx) => base.addCity(tx, city))).rejects.toThrow(
          /holiday_calendar/,
        );
      });
    });

    describe('the kinds of Place', () => {
      it('are the rows of contracts: role in a Route, default experience, excluded by default', async () => {
        const byId = (a: { kindId: string }, b: { kindId: string }) =>
          a.kindId.localeCompare(b.kindId);

        expect([...(await base.listKinds())].sort(byId)).toEqual([...placeKinds].sort(byId));
      });

      it.each(placeKinds)(
        'a Place of kind $kindId is $defaultExperience unless it is said otherwise',
        async (kind) => {
          const other = kind.defaultExperience === 'outside' ? 'inside' : 'outside';

          const byDefault = await create({ ...sight, kindId: kind.kindId });
          const said = await create({ ...sight, kindId: kind.kindId, experience: other });

          expect(byDefault.experience).toBe(kind.defaultExperience);
          expect(said.experience).toBe(other);
        },
      );

      it('refuses a Place of a kind the base does not keep', async () => {
        await expect(create({ ...sight, kindId: 'kind-unheard-of' })).rejects.toBeInstanceOf(
          UnknownPlaceKindError,
        );
      });
    });

    describe('the identifier of a Place', () => {
      it('is issued by the base, and one that was issued is never issued again', async () => {
        const first = await create(sight);

        // An identifier is spent even when the transaction that took it is rolled back.
        let spent = '';
        await expect(
          unitOfWork.run(async (tx) => {
            spent = (await base.createPlace(tx, sight)).placeId;
            throw new Error('rolled back on purpose');
          }),
        ).rejects.toThrow('rolled back on purpose');
        expect(await base.findPlace(spent)).toBeNull();

        const second = await create(sight);

        expect(BigInt(spent)).toBeGreaterThan(BigInt(first.placeId));
        expect(BigInt(second.placeId)).toBeGreaterThan(BigInt(spent));
      });

      it('cannot be chosen by a caller', async () => {
        await expect(
          unitOfWork.run((tx) =>
            tx.query(sql`
              insert into places.place
                (place_id, region_id, kind_id, experience, typical_visit_seconds, location)
              values (
                ${'1000000'}, ${'country-a'}, ${'sight'}, ${'outside'}, ${0},
                ST_SetSRID(ST_MakePoint(0.15, 0.15), 4326)
              )
            `),
          ),
        ).rejects.toThrow(/place_id/);
      });

      it('that is not one of ours finds nothing', async () => {
        expect(await base.findPlace('place-1')).toBeNull();
        expect(await base.findPlace('999999999999')).toBeNull();
      });
    });

    describe('a Place', () => {
      it('is stored with every attribute and given back as it was', async () => {
        const territory: NewPlace = {
          regionId: 'province-a1',
          cityId: 'city-a',
          kindId: 'nature',
          experience: 'inside',
          status: 'temporarily-closed',
          typicalVisitSeconds: 5400,
          parentTerritoryId: null,
          manual: true,
          triggerRadiusMeters: 80,
          hidden: true,
          curatorSelected: true,
          tags: { 'a-key': 'a value' },
          themeScores: [
            { themeId: 'theme-a', score: 700 },
            { themeId: 'theme-b', score: 0 },
          ],
          location: { latitude: 0.131, longitude: 0.137 },
          boundary: rectangle(0.13, 0.13, 0.14, 0.14),
          names: [
            { locale: 'eo', name: 'Ĝardeno', origin: 'source', local: true },
            { locale: 'en', name: 'A garden', origin: 'transliterated', local: false },
          ],
          accessRules: {
            openingHours: 'Tu-Su 10:00-20:00',
            hoursConfidence: 'known',
            price: { amountMinor: 1500, currency: 'XTS' },
            ticketRequired: true,
          },
          parking: [
            { travelMode: 'bicycle', location: { latitude: 0.1305, longitude: 0.1301 } },
            { travelMode: 'car', location: { latitude: 0.1299, longitude: 0.1302 } },
          ],
        };

        const created = await create(territory);

        expect(created).toEqual({ ...territory, placeId: created.placeId });
        expect(await base.findPlace(created.placeId)).toEqual(created);
      });

      it('outside every city lies in its region, and is counted there', async () => {
        const first = await create({ ...sight, regionId: 'country-c', cityId: null });
        await create({ ...sight, regionId: 'country-c', cityId: null });
        await create({ ...sight, regionId: 'country-b', cityId: 'city-b' });

        const counts = await base.countPlaces();

        expect(first.cityId).toBeNull();
        expect(first.regionId).toBe('country-c');
        expect(counts).toContainEqual({ regionId: 'country-c', cityId: null, places: 2 });
        expect(counts).toContainEqual({ regionId: 'country-b', cityId: 'city-b', places: 1 });
        expect(counts.find((count) => count.regionId === 'country-a')).toBeUndefined();
      });

      it('does not lie in a region the base does not know', async () => {
        await expect(create({ ...sight, regionId: 'country-z', cityId: null })).rejects.toThrow(
          /place_region_id_fkey/,
        );
      });

      it('is not selected until a Curator says so (PLC-6)', async () => {
        const venue = await create({ ...sight, kindId: 'venue' });
        const selected = await create({ ...sight, kindId: 'venue', curatorSelected: true });

        expect(venue.curatorSelected).toBe(false);
        expect(selected.curatorSelected).toBe(true);
      });

      it('keeps the tags of its source as they were written, and has none unless given', async () => {
        const tags = { 'a-key': 'a value', 'another:key': 'Значение — with ünïcode' };
        const tagged = await create({ ...sight, tags });
        const untagged = await create(sight);

        expect(tagged.tags).toEqual(tags);
        expect(untagged.tags).toEqual({});
      });

      it.each(placeStatuses)('can be %s', async (status) => {
        expect((await create({ ...sight, status })).status).toBe(status);
      });

      it.each(travelModes)(
        'can hold a parking point for the Travel Mode %s',
        async (travelMode) => {
          const parking = [{ travelMode, location: { latitude: 0.151, longitude: 0.152 } }];

          expect((await create({ ...sight, parking })).parking).toEqual(parking);
        },
      );

      it('is nested in a Territory, which is nested in a Territory', async () => {
        const outer = await create({ ...sight, boundary: rectangle(0.12, 0.12, 0.18, 0.18) });
        const inner = await create({
          ...sight,
          boundary: rectangle(0.14, 0.14, 0.16, 0.16),
          parentTerritoryId: outer.placeId,
        });
        const nested = await create({ ...sight, parentTerritoryId: inner.placeId });

        expect(inner.parentTerritoryId).toBe(outer.placeId);
        expect(nested.parentTerritoryId).toBe(inner.placeId);
      });

      it('is not its own parent', async () => {
        const place = await create(sight);

        await expect(
          unitOfWork.run((tx) =>
            tx.query(
              sql`update places.place set parent_territory_id = place_id where place_id = ${place.placeId}`,
            ),
          ),
        ).rejects.toThrow(/place_not_its_own_parent/);
      });
    });

    describe('the themes of a Place', () => {
      it('are a score per theme, for the themes of contracts and for one nobody listed', async () => {
        const themeScores: PlaceThemeScore[] = [
          ...themeIds.map((themeId, index) => ({ themeId, score: index * 50 })),
          // A theme is an identifier: a new one is a row, not a column.
          { themeId: 'zz-invented-theme', score: 1 },
        ].sort((a, b) => a.themeId.localeCompare(b.themeId));

        const place = await create({ ...sight, themeScores });

        expect(place.themeScores).toEqual(themeScores);
        expect((await base.findPlace(place.placeId))?.themeScores).toEqual(themeScores);
      });

      it('run from nothing to the whole of the scale', async () => {
        const themeScores = [
          { themeId: 'theme-a', score: 0 },
          { themeId: 'theme-b', score: SCORE_SCALE },
        ];

        expect((await create({ ...sight, themeScores })).themeScores).toEqual(themeScores);
      });

      it.each([-1, SCORE_SCALE + 1])(
        'cannot hold the score %d, whoever writes the row',
        async (score) => {
          const place = await create(sight);

          await expect(
            unitOfWork.run((tx) =>
              tx.query(sql`
                insert into places.place_theme_score (place_id, theme_id, score)
                values (${place.placeId}, ${'theme-a'}, ${score})
              `),
            ),
          ).rejects.toThrow(/place_theme_score_in_scale/);
        },
      );

      it('take a further theme later, and a new score in place of the old one', async () => {
        const place = await create({ ...sight, themeScores: [{ themeId: 'theme-b', score: 300 }] });

        await unitOfWork.run(async (tx) => {
          await base.putPlaceThemeScore(tx, place.placeId, { themeId: 'theme-a', score: 900 });
          await base.putPlaceThemeScore(tx, place.placeId, { themeId: 'theme-b', score: 100 });
        });

        expect((await base.findPlace(place.placeId))?.themeScores).toEqual([
          { themeId: 'theme-a', score: 900 },
          { themeId: 'theme-b', score: 100 },
        ]);
      });

      it('cannot be given to a Place that does not exist', async () => {
        await expect(
          unitOfWork.run((tx) =>
            base.putPlaceThemeScore(tx, '999999999999', { themeId: 'theme-a', score: 1 }),
          ),
        ).rejects.toBeInstanceOf(UnknownPlaceError);
      });
    });

    describe('the names of a Place', () => {
      const localName: PlaceName = {
        locale: 'eo',
        name: 'Loka nomo',
        origin: 'source',
        local: true,
      };
      const otherNames: PlaceName[] = [
        { locale: 'en', name: 'A name', origin: 'transliterated', local: false },
        { locale: 'la', name: 'Nomen', origin: 'generated', local: false },
        // A language nobody speaks: a language is a code, not a column.
        { locale: 'zz-invented', name: 'Zzz', origin: 'curator', local: false },
      ];
      const names = [localName, ...otherNames];

      it('are kept in three languages and a fourth, invented one, with no change of schema', async () => {
        const place = await create({ ...sight, names });

        expect(place.names).toEqual(names);
      });

      it('take a further language later, and the local name comes first', async () => {
        const place = await create({ ...sight, names });
        const later = { locale: 'aa-later', name: 'Aaa', origin: 'curator', local: false } as const;

        await unitOfWork.run((tx) => base.putPlaceName(tx, place.placeId, later));

        expect((await base.findPlace(place.placeId))?.names).toEqual([
          localName,
          later,
          ...otherNames,
        ]);
      });

      it.each(placeNameOrigins)('say that a name is %s', async (origin) => {
        const named = [{ locale: 'en', name: 'A name', origin, local: false }];

        expect((await create({ ...sight, names: named })).names).toEqual(named);
      });

      it('keep the local name: it is replaced in its language and stays the local one', async () => {
        const place = await create({ ...sight, names });

        await unitOfWork.run((tx) =>
          base.putPlaceName(tx, place.placeId, {
            locale: 'eo',
            name: 'Korektita nomo',
            origin: 'curator',
            local: false,
          }),
        );

        expect((await base.findPlace(place.placeId))?.names[0]).toEqual({
          locale: 'eo',
          name: 'Korektita nomo',
          origin: 'curator',
          local: true,
        });
      });

      it('refuse a second local name', async () => {
        const place = await create({ ...sight, names });

        await expect(
          unitOfWork.run((tx) =>
            base.putPlaceName(tx, place.placeId, {
              locale: 'la',
              name: 'Nomen',
              origin: 'source',
              local: true,
            }),
          ),
        ).rejects.toThrow(/place_name_one_local_idx/);
      });

      it('cannot be given to a Place that does not exist', async () => {
        await expect(
          unitOfWork.run((tx) => base.putPlaceName(tx, '999999999999', localName)),
        ).rejects.toBeInstanceOf(UnknownPlaceError);
      });
    });

    describe('the Access Rules of a Place', () => {
      it('keep opening hours as the source writes them, with their confidence (PLC-4)', async () => {
        const accessRules = {
          openingHours: 'Mo-Fr 09:00-18:00; PH off',
          hoursConfidence: 'known',
          price: null,
          ticketRequired: null,
        } as const;

        expect((await create({ ...sight, accessRules })).accessRules).toEqual(accessRules);
      });

      it.each(hoursConfidences)(
        'take the confidence %s for hours that are written',
        async (hoursConfidence) => {
          const accessRules = {
            openingHours: 'sunrise-sunset',
            hoursConfidence,
            price: null,
            ticketRequired: null,
          };

          expect((await create({ ...sight, accessRules })).accessRules).toEqual(accessRules);
        },
      );

      it('tell a free entry from a price that is not known', async () => {
        const free = await create({
          ...sight,
          accessRules: {
            openingHours: null,
            hoursConfidence: 'unknown',
            price: { amountMinor: 0, currency: 'XTS' },
            ticketRequired: false,
          },
        });
        const unknown = await create({
          ...sight,
          accessRules: {
            openingHours: null,
            hoursConfidence: 'unknown',
            price: null,
            ticketRequired: null,
          },
        });

        expect(free.accessRules?.price).toEqual({ amountMinor: 0, currency: 'XTS' });
        expect(free.accessRules?.ticketRequired).toBe(false);
        expect(unknown.accessRules?.price).toBeNull();
        expect(unknown.accessRules?.ticketRequired).toBeNull();
      });

      it('cannot call hours known that are not written down, whoever writes the row', async () => {
        const place = await create(sight);

        await expect(
          unitOfWork.run((tx) =>
            tx.query(sql`
              insert into places.place_access_rules (place_id, opening_hours, hours_confidence)
              values (${place.placeId}, ${null}, ${'known'})
            `),
          ),
        ).rejects.toThrow(/place_access_rules_known_hours_are_written/);
      });
    });

    describe('the Entrances of a Territory', () => {
      it('are points with identifiers of their own', async () => {
        const territory = await create({ ...sight, boundary: rectangle(0.12, 0.12, 0.18, 0.18) });
        const south = { latitude: 0.12, longitude: 0.15 };
        const north = { latitude: 0.18, longitude: 0.15 };

        const [first, second] = await unitOfWork.run(async (tx) => [
          await base.addEntrance(tx, territory.placeId, south),
          await base.addEntrance(tx, territory.placeId, north),
        ]);

        expect(first.entranceId).not.toBe(second.entranceId);
        expect(await base.listEntrances(territory.placeId)).toEqual([
          { entranceId: first.entranceId, territoryId: territory.placeId, location: south },
          { entranceId: second.entranceId, territoryId: territory.placeId, location: north },
        ]);
      });

      it('are not given to a Place without a boundary', async () => {
        const place = await create(sight);

        await expect(
          unitOfWork.run((tx) =>
            base.addEntrance(tx, place.placeId, { latitude: 0.15, longitude: 0.15 }),
          ),
        ).rejects.toBeInstanceOf(NotATerritoryError);
        expect(await base.listEntrances(place.placeId)).toEqual([]);
      });
    });

    describe('where an attribute came from (PLC-1)', () => {
      const full: NewPlace = {
        ...sight,
        boundary: rectangle(0.12, 0.12, 0.18, 0.18),
        names: [
          { locale: 'eo', name: 'Loka nomo', origin: 'source', local: true },
          { locale: 'en', name: 'A name', origin: 'source', local: false },
        ],
        accessRules: {
          openingHours: '24/7',
          hoursConfidence: 'known',
          price: null,
          ticketRequired: null,
        },
        parking: [{ travelMode: 'car', location: { latitude: 0.151, longitude: 0.152 } }],
        themeScores: [
          { themeId: 'theme-a', score: 700 },
          { themeId: 'theme-b', score: 200 },
        ],
      };

      it('is two references per attribute, empty until change records fill them', async () => {
        const place = await create(full);

        const references = await base.referencesOfPlace(place.placeId);

        expect(Object.keys(references?.attributes ?? {}).sort()).toEqual(
          [...placeAttributes, 'keyPlace', 'entrances'].sort(),
        );
        for (const attribute of [...placeAttributes, 'keyPlace', 'entrances'] as const) {
          expect(references?.attributes[attribute]).toEqual(noReferences);
        }
        expect(references?.accessRules).toEqual({
          openingHours: noReferences,
          price: noReferences,
          ticketRequired: noReferences,
        });
        expect(references?.names).toEqual({ eo: noReferences, en: noReferences });
        expect(references?.parking).toEqual({ car: noReferences });
        expect(references?.themeScores).toEqual({
          'theme-a': noReferences,
          'theme-b': noReferences,
        });
      });

      it('names the change record that set a value and the one that last confirmed it', async () => {
        const place = await create(full);
        const entrance = await unitOfWork.run((tx) =>
          base.addEntrance(tx, place.placeId, { latitude: 0.12, longitude: 0.15 }),
        );

        const [setBy, confirmedBy] = await unitOfWork.run(async (tx) => {
          const records = await tx.query<{ change_record_id: string }>(sql`
            insert into places.change_record
            select from generate_series(1, 2)
            returning change_record_id
          `);
          const [set, confirmed] = records.rows.map((row) => row.change_record_id);

          await tx.query(sql`
            update places.place
               set status_set_by = ${set}, status_confirmed_by = ${confirmed},
                   curator_selected_set_by = ${set}, curator_selected_confirmed_by = ${confirmed}
             where place_id = ${place.placeId}
          `);
          await tx.query(sql`
            update places.place_theme_score
               set set_by = ${set}, confirmed_by = ${confirmed}
             where place_id = ${place.placeId} and theme_id = ${'theme-b'}
          `);
          await tx.query(sql`
            update places.place_access_rules
               set opening_hours_set_by = ${set}, opening_hours_confirmed_by = ${confirmed}
             where place_id = ${place.placeId}
          `);
          await tx.query(sql`
            update places.place_name
               set set_by = ${set}, confirmed_by = ${confirmed}
             where place_id = ${place.placeId} and locale = ${'en'}
          `);
          await tx.query(sql`
            update places.place_parking
               set set_by = ${set}, confirmed_by = ${confirmed}
             where place_id = ${place.placeId}
          `);
          await tx.query(sql`
            update places.entrance
               set set_by = ${set}, confirmed_by = ${confirmed}
             where entrance_id = ${entrance.entranceId}
          `);
          return [set, confirmed];
        });

        const references = await base.referencesOfPlace(place.placeId);
        const both = { setBy, confirmedBy };

        expect(setBy).not.toBe(confirmedBy);
        expect(references?.attributes.status).toEqual(both);
        expect(references?.attributes.curatorSelected).toEqual(both);
        expect(references?.themeScores).toEqual({ 'theme-a': noReferences, 'theme-b': both });
        expect(references?.attributes.kindId).toEqual(noReferences);
        expect(references?.accessRules?.openingHours).toEqual(both);
        expect(references?.names).toEqual({ eo: noReferences, en: both });
        expect(references?.parking).toEqual({ car: both });
      });

      it('takes only a change record that exists', async () => {
        const place = await create(full);

        await expect(
          unitOfWork.run((tx) =>
            tx.query(
              sql`update places.place set kind_set_by = ${'999999999999'} where place_id = ${place.placeId}`,
            ),
          ),
        ).rejects.toThrow(/place_kind_set_by_fkey/);
      });

      it('is forgotten for a name that is replaced without a change record', async () => {
        const place = await create(full);
        await unitOfWork.run(async (tx) => {
          await tx.query(sql`
            with record as (
              insert into places.change_record default values returning change_record_id
            )
            update places.place_name
               set set_by = record.change_record_id
              from record
             where place_id = ${place.placeId} and locale = ${'en'}
          `);
          await base.putPlaceName(tx, place.placeId, {
            locale: 'en',
            name: 'Another name',
            origin: 'curator',
            local: false,
          });
        });

        expect((await base.referencesOfPlace(place.placeId))?.names['en']).toEqual(noReferences);
      });

      it('is forgotten for a score that is replaced without a change record', async () => {
        const place = await create(full);
        await unitOfWork.run(async (tx) => {
          await tx.query(sql`
            with record as (
              insert into places.change_record default values returning change_record_id
            )
            update places.place_theme_score
               set set_by = record.change_record_id
              from record
             where place_id = ${place.placeId} and theme_id = ${'theme-a'}
          `);
          await base.putPlaceThemeScore(tx, place.placeId, { themeId: 'theme-a', score: 5 });
        });

        expect((await base.referencesOfPlace(place.placeId))?.themeScores['theme-a']).toEqual(
          noReferences,
        );
      });
    });
  });
}
