import { describe, expect, it } from 'vitest';

import { newPlaceOf, seedProblems } from './seed-checks.ts';
import { seedOfContent } from './seed-files.ts';
import { type SeedFileName, smallSeed, smallSeedWith } from './testing/small-seed.ts';

type Row = Record<string, unknown>;

const rows = (file: SeedFileName): Row[] => smallSeed()[file] as Row[];

/** The problems of the small seed with one file replaced. */
const problemsWith = (file: SeedFileName, content: unknown): readonly string[] =>
  seedProblems(seedOfContent(smallSeedWith(file, content)));

describe('what the files of a seed must agree on', () => {
  it('finds nothing wrong with a seed that holds together', () => {
    expect(seedProblems(seedOfContent(smallSeed()))).toEqual([]);
  });

  describe('regions', () => {
    it('a region is written after the region above it', () => {
      expect(problemsWith('regions.json', [...rows('regions.json')].reverse())).toEqual([
        'regions.json: the region "province-a1" lies in "country-a", which is not written before it',
      ]);
    });

    it('a region is written once', () => {
      const [country, province] = rows('regions.json');

      expect(problemsWith('regions.json', [country, province, province])).toEqual([
        'regions.json: the region "province-a1" is written twice',
      ]);
    });
  });

  describe('calendars', () => {
    it('a calendar is written once, and a day once in it', () => {
      const [calendar] = rows('holiday-calendars.json');
      const days = calendar?.['days'] as Row[];

      expect(problemsWith('holiday-calendars.json', [calendar, calendar])).toEqual([
        'holiday-calendars.json: the calendar "calendar-a" is written twice',
      ]);
      expect(
        problemsWith('holiday-calendars.json', [
          { ...calendar, days: [...days, { day: '2031-03-03', kind: 'working-day' }] },
        ]),
      ).toEqual([
        'holiday-calendars.json: the calendar "calendar-a" holds the day 2031-03-03 twice',
      ]);
    });
  });

  describe('the city', () => {
    it('lies in a region of the seed and follows a calendar of the seed', () => {
      const [city] = rows('cities.json');

      expect(problemsWith('cities.json', [{ ...city, regionId: 'province-z' }])).toContain(
        'cities.json: the city "city-a" lies in the region "province-z", which regions.json does not hold',
      );
      expect(problemsWith('cities.json', [{ ...city, holidayCalendarId: 'calendar-z' }])).toEqual([
        'cities.json: the city "city-a" follows the calendar "calendar-z", which holiday-calendars.json does not hold',
      ]);
    });
  });

  describe('areas', () => {
    it('an area lies in a region of the seed, and belongs to its city or to none', () => {
      const [area] = rows('areas.json');

      expect(
        problemsWith('areas.json', [
          { ...area, regionId: 'province-z' },
          { ...area, areaId: 'area-elsewhere', cityId: 'city-z' },
          { ...area, areaId: 'area-outside', cityId: null },
        ]),
      ).toEqual([
        'areas.json: the area "area-centre" lies in the region "province-z", which regions.json does not hold',
        'areas.json: the area "area-elsewhere" belongs to the city "city-z", which is not the city of the seed',
      ]);
    });

    it('an area is written once', () => {
      const [area] = rows('areas.json');

      expect(problemsWith('areas.json', [area, area])).toEqual([
        'areas.json: the area "area-centre" is written twice',
      ]);
    });
  });

  describe('Entrances', () => {
    it('an Entrance leads into a Place of the seed that has a boundary', () => {
      const [entrance] = rows('entrances.json');

      expect(
        problemsWith('entrances.json', [
          entrance,
          { ...entrance, territory: 'orchard' },
          { ...entrance, territory: 'statue' },
        ]),
      ).toEqual([
        'entrances.json, [1]: no Place of the seed has the key "orchard"',
        'entrances.json, [2]: the Place "statue" has no boundary, so it is not a Territory',
      ]);
    });
  });

  describe('Places', () => {
    const [yard, statue, kiosk] = rows('places.json');
    const names = statue?.['names'] as Row[];

    it('a Place has one name per language', () => {
      const twice = { ...statue, names: [...names, { ...names[1], name: 'Another' }] };

      expect(problemsWith('places.json', [yard, twice, kiosk])).toEqual([
        'places.json, "statue", names: A Place has one name per language.',
      ]);
    });

    it('a Place has at most one local name', () => {
      const both = { ...statue, names: names.map((name) => ({ ...name, local: true })) };

      expect(problemsWith('places.json', [yard, both, kiosk])).toEqual([
        'places.json, "statue", names: A Place has one local name; 2 are marked local.',
      ]);
    });

    it('a Place is scored once on a theme and has one parking point per Travel Mode', () => {
      const point = { latitude: 0.13, longitude: 0.13 };
      const crowded = {
        ...statue,
        themeScores: [
          { themeId: 'theme-a', score: 10 },
          { themeId: 'theme-a', score: 20 },
        ],
        parking: [
          { travelMode: 'car', location: point },
          { travelMode: 'car', location: point },
        ],
      };

      expect(problemsWith('places.json', [yard, crowded, kiosk])).toEqual([
        'places.json, "statue", themeScores: A theme is scored once per Place.',
        'places.json, "statue", parking: A Place has one parking point per Travel Mode.',
      ]);
    });
  });

  it('lists the problems of every file together, in the order of the files', () => {
    const content = {
      ...smallSeed(),
      'regions.json': [...rows('regions.json')].reverse(),
      'entrances.json': [{ ...rows('entrances.json')[0], territory: 'orchard' }],
    };

    expect(
      seedProblems(seedOfContent(content)).map((problem) => problem.split(/[:,]/, 1)[0]),
    ).toEqual(['regions.json', 'entrances.json']);
  });
});

describe('a Place of a seed, as the base takes it', () => {
  const seed = seedOfContent(smallSeed());
  const [city] = seed.cities;
  const [yard, , kiosk] = seed.places;

  it('belongs to the city of the seed and to its region, and has no parent yet', () => {
    if (city === undefined || yard === undefined)
      throw new Error('the small seed is not as expected');

    const place = newPlaceOf(yard, city);

    expect(place).toMatchObject({
      regionId: 'province-a1',
      cityId: 'city-a',
      parentTerritoryId: null,
      kindId: 'nature',
      tags: { leisure: 'garden' },
    });
    expect(place.boundary).toEqual(yard.boundary);
    expect(place.accessRules).toEqual(yard.accessRules);
  });

  it('carries no key: the base issues the identifier', () => {
    if (city === undefined || yard === undefined)
      throw new Error('the small seed is not as expected');

    expect(newPlaceOf(yard, city)).not.toHaveProperty('key');
  });

  it('says how it is experienced only when the seed says so', () => {
    if (city === undefined || yard === undefined || kiosk === undefined) {
      throw new Error('the small seed is not as expected');
    }

    expect(newPlaceOf(yard, city)).not.toHaveProperty('experience');
    expect(newPlaceOf(kiosk, city).experience).toBe('outside');
  });
});
