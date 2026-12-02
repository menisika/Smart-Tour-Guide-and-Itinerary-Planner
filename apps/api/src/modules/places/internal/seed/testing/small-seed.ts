import type { Boundary } from '@promenade/contracts';

import type { seedFiles } from '../../seed-format.ts';

/**
 * A seed small enough to read at a glance, for the tests of the loader: one
 * city with a Territory, a Place inside it and a Place outside. Everything in
 * it is invented and lies at a point of open sea; its language and its time
 * zone belong to no city.
 *
 * It is given as the content of the six files, so that a test can break one
 * of them before it writes them to a folder.
 */
export type SeedFileName = keyof typeof seedFiles;
export type SeedContent = Record<SeedFileName, unknown>;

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

const place = {
  status: 'open',
  typicalVisitSeconds: 600,
  manual: false,
  triggerRadiusMeters: null,
  hidden: false,
  curatorSelected: false,
  tags: {},
  themeScores: [],
  boundary: null,
  accessRules: null,
  parking: [],
};

export function smallSeed(): SeedContent {
  return {
    'regions.json': [
      { regionId: 'country-a', parentRegionId: null },
      { regionId: 'province-a1', parentRegionId: 'country-a' },
    ],
    'holiday-calendars.json': [
      {
        holidayCalendarId: 'calendar-a',
        days: [
          { day: '2031-03-03', kind: 'holiday' },
          { day: '2031-03-08', kind: 'working-day' },
        ],
      },
    ],
    'cities.json': [
      {
        cityId: 'city-a',
        regionId: 'province-a1',
        boundary: rectangle(0.1, 0.1, 0.2, 0.2),
        timeZone: 'Etc/GMT-3',
        holidayCalendarId: 'calendar-a',
        graphMarginMeters: 100,
        languages: ['eo', 'en'],
      },
    ],
    'areas.json': [
      {
        areaId: 'area-centre',
        regionId: 'province-a1',
        cityId: 'city-a',
        boundary: rectangle(0.12, 0.12, 0.15, 0.15),
        openedToCurator: true,
      },
    ],
    'places.json': [
      {
        ...place,
        key: 'yard',
        kindId: 'nature',
        tags: { leisure: 'garden' },
        location: { latitude: 0.13, longitude: 0.13 },
        boundary: rectangle(0.12, 0.12, 0.14, 0.14),
        names: [{ locale: 'eo', name: 'Local name of the yard', origin: 'source', local: true }],
        accessRules: {
          openingHours: 'Mo-Su 10:00-20:00',
          hoursConfidence: 'known',
          price: { amountMinor: 300, currency: 'XTS' },
          ticketRequired: true,
        },
      },
      {
        ...place,
        key: 'statue',
        kindId: 'sight',
        location: { latitude: 0.135, longitude: 0.135 },
        names: [
          { locale: 'eo', name: 'Local name of the statue', origin: 'source', local: true },
          { locale: 'en', name: 'Statue', origin: 'transliterated', local: false },
        ],
      },
      {
        ...place,
        key: 'kiosk',
        kindId: 'venue',
        experience: 'outside',
        curatorSelected: true,
        location: { latitude: 0.17, longitude: 0.17 },
        names: [{ locale: 'eo', name: 'Local name of the kiosk', origin: 'source', local: true }],
      },
    ],
    'entrances.json': [{ territory: 'yard', location: { latitude: 0.12, longitude: 0.13 } }],
  };
}

/** The same seed with one of its files replaced. */
export function smallSeedWith(file: SeedFileName, content: unknown): SeedContent {
  return { ...smallSeed(), [file]: content };
}
