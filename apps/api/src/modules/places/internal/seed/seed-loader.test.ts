import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type Area,
  type City,
  type Entrance,
  type LocalizedName,
  type PlaceKind,
  placeKinds,
  type Region,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { SqlQuery, Transaction } from '../../../../platform/database/index.ts';
import type { HolidayCalendarDay } from '../../places.api.ts';
import { type NewEntrance, type NewPlace, PlaceBoundaryRefusedError } from '../base/places-base.ts';
import { InconsistentSeedError } from './seed-checks.ts';
import { SeedFilesError } from './seed-files.ts';
import {
  type SeedBase,
  type SeedCalendars,
  SeedLoader,
  SeedNotIntoEmptyBaseError,
  SeedPlaceRefusedError,
} from './seed-loader.ts';
import { type SeedContent, smallSeed, smallSeedWith } from './testing/small-seed.ts';

/** A base that keeps a log of what it was asked to write, and writes nothing. */
class RecordingBase implements SeedBase {
  readonly log: string[] = [];
  readonly created: NewPlace[] = [];
  readonly transactions = new Set<Transaction>();
  /** How many times Places were written, and how many at once. */
  readonly batches: number[] = [];
  cities: string[] = [];
  areas: string[] = [];
  regions: Region[] = [];
  kinds: readonly PlaceKind[] = placeKinds;
  /** The key of a Place whose boundary the base refuses, telling its position. */
  refusesBoundaryOf: string | null = null;
  /** The key of a Place the base fails on in some other way. */
  failsOn: string | null = null;
  private issued = 100;

  findCity(cityId: string): Promise<City | null> {
    return Promise.resolve(this.cities.includes(cityId) ? ({ cityId } as City) : null);
  }

  findAreaIds(areaIds: readonly string[]): Promise<readonly string[]> {
    return Promise.resolve(this.areas.filter((areaId) => areaIds.includes(areaId)).sort());
  }

  listRegions(): Promise<readonly Region[]> {
    return Promise.resolve(this.regions);
  }

  listKinds(): Promise<readonly PlaceKind[]> {
    return Promise.resolve(this.kinds);
  }

  addHolidayCalendar(tx: Transaction, holidayCalendarId: string): Promise<void> {
    return this.note(tx, `calendar ${holidayCalendarId}`);
  }

  addRegion(tx: Transaction, region: Region): Promise<void> {
    return this.note(tx, `region ${region.regionId}`);
  }

  addRegionNames(
    tx: Transaction,
    regionId: string,
    names: readonly LocalizedName[],
  ): Promise<void> {
    return this.note(tx, `names of ${regionId}: ${names.map(({ name }) => name).join(', ')}`);
  }

  addCity(tx: Transaction, city: City): Promise<void> {
    expect(city).not.toHaveProperty('names');
    return this.note(tx, `city ${city.cityId}`);
  }

  addCityNames(tx: Transaction, cityId: string, names: readonly LocalizedName[]): Promise<void> {
    return this.note(tx, `names of ${cityId}: ${names.map(({ name }) => name).join(', ')}`);
  }

  addArea(tx: Transaction, area: Area): Promise<void> {
    expect(area).not.toHaveProperty('names');
    return this.note(tx, `area ${area.areaId}`);
  }

  addAreaNames(tx: Transaction, areaId: string, names: readonly LocalizedName[]): Promise<void> {
    return this.note(tx, `names of ${areaId}: ${names.map(({ name }) => name).join(', ')}`);
  }

  async createPlaces(tx: Transaction, places: readonly NewPlace[]): Promise<readonly string[]> {
    const nameOf = (place: NewPlace) => place.names[0]?.name ?? '';
    const refused = places.findIndex(
      (place) => this.refusesBoundaryOf !== null && nameOf(place).includes(this.refusesBoundaryOf),
    );
    if (refused >= 0) throw new PlaceBoundaryRefusedError(refused, 'Self-intersection');
    if (places.some((place) => this.failsOn !== null && nameOf(place).includes(this.failsOn))) {
      throw new Error('the database said no');
    }

    this.batches.push(places.length);
    const issued: string[] = [];
    for (const place of places) {
      this.issued += 1;
      this.created.push(place);
      issued.push(String(this.issued));
      await this.note(tx, `place ${this.issued}: ${nameOf(place)}`);
    }
    return issued;
  }

  async addEntrances(
    tx: Transaction,
    entrances: readonly NewEntrance[],
  ): Promise<readonly Entrance[]> {
    for (const { territoryId } of entrances) await this.note(tx, `entrance into ${territoryId}`);

    return entrances.map(({ territoryId, location }, index) => ({
      entranceId: String(index + 1),
      territoryId,
      location,
    }));
  }

  private note(tx: Transaction, line: string): Promise<void> {
    this.transactions.add(tx);
    this.log.push(line);
    return Promise.resolve();
  }
}

describe('loading a seed', () => {
  let scratch: string;
  let folders = 0;

  let base: RecordingBase;
  let calendarDays: Map<string, readonly HolidayCalendarDay[]>;
  /** The calendars the base already holds. */
  let calendarsInBase: string[];
  let asked: SqlQuery[];
  let tx: Transaction;
  let loader: SeedLoader;

  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'promenade-seed-loader-'));
  });

  afterAll(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  async function folderOf(content: SeedContent): Promise<string> {
    folders += 1;
    const dir = await mkdtemp(join(scratch, `seed-${folders}-`));
    for (const [name, value] of Object.entries(content)) {
      await writeFile(join(dir, name), JSON.stringify(value));
    }
    return dir;
  }

  /** A loader over a base that holds nothing. */
  function setUp(): void {
    base = new RecordingBase();
    calendarDays = new Map();
    calendarsInBase = [];
    asked = [];
    tx = {
      query: (query: SqlQuery) => {
        asked.push(query);
        const [wanted] = query.values as [readonly string[]];
        const rows = calendarsInBase
          .filter((id) => wanted.includes(id))
          .map((id) => ({ holiday_calendar_id: id }));
        return Promise.resolve({ rows, rowCount: rows.length });
      },
      afterCommit: () => undefined,
      rollbackOnly: () => undefined,
    } as unknown as Transaction;

    const calendars: SeedCalendars = {
      putHolidayCalendarDays: (given, holidayCalendarId, days) => {
        base.transactions.add(given);
        base.log.push(`days of ${holidayCalendarId}`);
        calendarDays.set(holidayCalendarId, days);
        return Promise.resolve();
      },
      holidayCalendarDays: (holidayCalendarId) =>
        Promise.resolve(calendarDays.get(holidayCalendarId) ?? []),
    };
    loader = new SeedLoader(base, calendars);
  }

  describe('into a base that holds nothing of it', () => {
    beforeAll(setUp);

    it('writes each thing after what it refers to, and the Places in the order of their file', async () => {
      await loader.loadSeed(tx, await folderOf(smallSeed()));

      expect(base.log).toEqual([
        'calendar calendar-a',
        'days of calendar-a',
        'region country-a',
        'region province-a1',
        'city city-a',
        'names of city-a: Local name of the city, City A',
        'area area-centre',
        'names of area-centre: Local name of the centre, Centre',
        'place 101: Local name of the yard',
        'place 102: Local name of the statue',
        'place 103: Local name of the kiosk',
        'entrance into 101',
      ]);
    });

    it('writes every Place of the seed at once, not one by one', () => {
      expect(base.batches).toEqual([3]);
    });

    it('writes everything in the unit of work it was given', () => {
      expect([...base.transactions]).toEqual([tx]);
    });

    it('hands the days of the calendar over as the seed states them', () => {
      expect(calendarDays.get('calendar-a')).toEqual([
        { day: '2031-03-03', kind: 'holiday' },
        { day: '2031-03-08', kind: 'working-day' },
      ]);
    });

    it('gives every Place the city and its region, and no parent', () => {
      expect(base.created).toHaveLength(3);
      for (const place of base.created) {
        expect(place).toMatchObject({
          regionId: 'province-a1',
          cityId: 'city-a',
          parentTerritoryId: null,
        });
        expect(place).not.toHaveProperty('key');
      }
    });
  });

  describe('what it reports', () => {
    beforeAll(setUp);

    it('the city, the counts, and the identifier the base issued for each key', async () => {
      const summary = await loader.loadSeed(tx, await folderOf(smallSeed()));

      expect(summary).toEqual({
        cityId: 'city-a',
        places: 3,
        territories: 1,
        entrances: 1,
        placeIds: { yard: '101', statue: '102', kiosk: '103' },
      });
    });
  });

  describe('a seed is loaded beside the cities of the base, never merged into one', () => {
    it('is refused when the base holds the city, before anything is written', async () => {
      setUp();
      base.cities = ['city-a'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual(['the city "city-a"']);
      expect(base.log).toEqual([]);
    });

    it('is refused when the base holds one of its areas', async () => {
      setUp();
      base.areas = ['area-centre', 'area-elsewhere'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual(['the area "area-centre"']);
      expect(base.log).toEqual([]);
    });

    it('shares the regions of another city of the base, and writes only those that are new', async () => {
      setUp();
      base.regions = [
        { regionId: 'country-a', parentRegionId: null },
        { regionId: 'country-b', parentRegionId: null },
      ];

      await loader.loadSeed(tx, await folderOf(smallSeed()));

      expect(base.log.filter((line) => line.startsWith('region '))).toEqual(['region province-a1']);
      expect(base.log).toContain('city city-a');
    });

    it('names a region shared with a city of the base in the languages it lacks, and a new one when it is added (S1.3-08)', async () => {
      setUp();
      base.regions = [{ regionId: 'country-a', parentRegionId: null }];
      const named = smallSeedWith('regions.json', [
        {
          regionId: 'country-a',
          parentRegionId: null,
          names: [
            { locale: 'xx', name: 'Local name of the country' },
            { locale: 'en', name: 'Country A' },
          ],
        },
        { regionId: 'province-a1', parentRegionId: 'country-a' },
      ]);

      await loader.loadSeed(tx, await folderOf(named));

      expect(base.log).toContain('names of country-a: Local name of the country, Country A');
      expect(base.log.filter((line) => line.startsWith('region '))).toEqual(['region province-a1']);
      expect(base.log.some((line) => line.startsWith('names of province-a1'))).toBe(false);
    });

    it('shares the calendar of another city of the base when it holds the same days', async () => {
      setUp();
      calendarsInBase = ['calendar-a', 'calendar-b'];
      calendarDays.set('calendar-a', [
        { day: '2031-03-08', kind: 'working-day' },
        { day: '2031-03-03', kind: 'holiday' },
      ]);

      await loader.loadSeed(tx, await folderOf(smallSeed()));

      expect(asked.map((query) => query.values)).toEqual([[['calendar-a']]]);
      expect(base.log).not.toContain('calendar calendar-a');
      expect(base.log).not.toContain('days of calendar-a');
      expect(base.log).toContain('city city-a');
    });

    it('is refused when a region or a calendar of the base is not what the seed states', async () => {
      setUp();
      base.regions = [
        { regionId: 'country-b', parentRegionId: null },
        { regionId: 'province-a1', parentRegionId: 'country-b' },
      ];
      calendarsInBase = ['calendar-a'];
      calendarDays.set('calendar-a', [{ day: '2031-03-03', kind: 'holiday' }]);

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual([
        'the region "province-a1" in "country-b", where the seed puts it in "country-a"',
        'the calendar "calendar-a" with other days than the seed states',
      ]);
      expect(base.log).toEqual([]);
    });

    it('names everything the base holds already', async () => {
      setUp();
      base.cities = ['city-a'];
      base.areas = ['area-centre'];
      base.regions = [{ regionId: 'country-a', parentRegionId: 'country-z' }];
      calendarsInBase = ['calendar-a'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual([
        'the city "city-a"',
        'the area "area-centre"',
        'the region "country-a" in "country-z", where the seed puts it in no region',
        'the calendar "calendar-a" with other days than the seed states',
      ]);
    });
  });

  describe('a seed that cannot be loaded', () => {
    it('is refused when a file is missing or wrong, before the base is asked anything', async () => {
      setUp();
      const dir = await folderOf(smallSeedWith('cities.json', []));

      await expect(loader.loadSeed(tx, dir)).rejects.toBeInstanceOf(SeedFilesError);
      expect(asked).toEqual([]);
      expect(base.log).toEqual([]);
    });

    it('is refused when its files do not agree, before anything is written', async () => {
      setUp();
      const dir = await folderOf(
        smallSeedWith('entrances.json', [
          { territory: 'statue', location: { latitude: 0.135, longitude: 0.135 } },
        ]),
      );

      const refused = await loader.loadSeed(tx, dir).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(InconsistentSeedError);
      expect((refused as InconsistentSeedError).problems).toEqual([
        'entrances.json, [0]: the Place "statue" has no boundary, so it is not a Territory',
      ]);
      expect(base.log).toEqual([]);
    });

    it('is refused when a Place is of a kind the base does not keep, and names every such Place', async () => {
      setUp();
      base.kinds = placeKinds.filter((kind) => kind.kindId !== 'venue' && kind.kindId !== 'sight');

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(InconsistentSeedError);
      expect((refused as InconsistentSeedError).problems).toEqual([
        'places.json, "statue": the base keeps no kind of Place "sight"',
        'places.json, "kiosk": the base keeps no kind of Place "venue"',
      ]);
      expect(base.log).toEqual([]);
    });

    it('says which Place the base refused, by its key, and keeps the cause', async () => {
      setUp();
      base.refusesBoundaryOf = 'statue';

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedPlaceRefusedError);
      expect((refused as SeedPlaceRefusedError).key).toBe('statue');
      expect((refused as Error).message).toContain('Self-intersection');
      expect((refused as Error).cause).toBeInstanceOf(PlaceBoundaryRefusedError);
      // No Place is written when one is refused, and nothing after them is attempted.
      expect(base.created).toEqual([]);
      expect(base.log.at(-1)).toBe('names of area-centre: Local name of the centre, Centre');
    });

    it('lets any other failure of the base through as it is: the unit of work is lost with it', async () => {
      setUp();
      base.failsOn = 'kiosk';

      await expect(loader.loadSeed(tx, await folderOf(smallSeed()))).rejects.toThrow(
        'the database said no',
      );
      expect(base.log.some((line) => line.startsWith('entrance'))).toBe(false);
    });
  });
});
