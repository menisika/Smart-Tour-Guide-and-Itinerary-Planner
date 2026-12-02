import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type Area,
  type City,
  type Entrance,
  type GeoPoint,
  type Place,
  type PlaceKind,
  placeKinds,
  type Region,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { SqlQuery, Transaction } from '../../../../platform/database/index.ts';
import type { HolidayCalendarDay } from '../../places.api.ts';
import type { NewPlace } from '../base/places-base.ts';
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
  cities: string[] = [];
  regions: Region[] = [];
  kinds: readonly PlaceKind[] = placeKinds;
  /** The key of a Place the base refuses to store. */
  refuses: string | null = null;
  private issued = 100;

  findCity(cityId: string): Promise<City | null> {
    return Promise.resolve(this.cities.includes(cityId) ? ({ cityId } as City) : null);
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

  addCity(tx: Transaction, city: City): Promise<void> {
    return this.note(tx, `city ${city.cityId}`);
  }

  addArea(tx: Transaction, area: Area): Promise<void> {
    return this.note(tx, `area ${area.areaId}`);
  }

  async createPlace(tx: Transaction, place: NewPlace): Promise<Place> {
    const name = place.names[0]?.name ?? '';
    if (this.refuses !== null && name.includes(this.refuses)) {
      throw new Error('the database said no');
    }
    this.issued += 1;
    this.created.push(place);
    await this.note(tx, `place ${this.issued}: ${name}`);

    return { ...place, placeId: String(this.issued) } as Place;
  }

  async addEntrance(tx: Transaction, territoryId: string, location: GeoPoint): Promise<Entrance> {
    await this.note(tx, `entrance into ${territoryId}`);

    return { entranceId: '1', territoryId, location };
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
        'area area-centre',
        'place 101: Local name of the yard',
        'place 102: Local name of the statue',
        'place 103: Local name of the kiosk',
        'entrance into 101',
      ]);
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

  describe('a seed is loaded into an empty place, never merged', () => {
    it('is refused when the base holds the city, before anything is written', async () => {
      setUp();
      base.cities = ['city-a'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
      expect((refused as Error).message).toContain('the city "city-a"');
      expect(base.log).toEqual([]);
    });

    it('is refused when the base holds one of its regions', async () => {
      setUp();
      base.regions = [
        { regionId: 'country-a', parentRegionId: null },
        { regionId: 'country-b', parentRegionId: null },
      ];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual(['the region "country-a"']);
      expect(base.log).toEqual([]);
    });

    it('is refused when the base holds one of its calendars', async () => {
      setUp();
      calendarsInBase = ['calendar-a', 'calendar-b'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedNotIntoEmptyBaseError);
      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual(['the calendar "calendar-a"']);
      expect(asked.map((query) => query.values)).toEqual([[['calendar-a']]]);
      expect(base.log).toEqual([]);
    });

    it('names everything the base holds already', async () => {
      setUp();
      base.cities = ['city-a'];
      base.regions = [{ regionId: 'province-a1', parentRegionId: 'country-a' }];
      calendarsInBase = ['calendar-a'];

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect((refused as SeedNotIntoEmptyBaseError).held).toEqual([
        'the city "city-a"',
        'the region "province-a1"',
        'the calendar "calendar-a"',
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
      base.refuses = 'statue';

      const refused = await loader
        .loadSeed(tx, await folderOf(smallSeed()))
        .catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(SeedPlaceRefusedError);
      expect((refused as SeedPlaceRefusedError).key).toBe('statue');
      expect((refused as Error).message).toContain('the database said no');
      expect((refused as Error).cause).toBeInstanceOf(Error);
      // Nothing after the refused Place is attempted: the unit of work is lost.
      expect(base.log.at(-1)).toBe('place 101: Local name of the yard');
    });
  });
});
