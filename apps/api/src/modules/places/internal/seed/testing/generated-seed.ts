import type { Boundary } from '@promenade/contracts';

import type { Seed } from '../../seed-format.ts';
import { seedOfContent } from '../seed-files.ts';

/**
 * A city of thousands of invented Places, made by a rule, for what must be
 * shown on a city the size of a real one — that a base holding other cities
 * takes it in bulk, and that it is loaded and built in minutes, not hours.
 *
 * The city is a square of open sea about eleven kilometres a side, on a grid:
 * every Territory is a block of the grid with Places inside it, and the other
 * Places stand between the blocks. Kinds, hours and Curator selections cycle,
 * so that every path of the build is taken — a Venue nobody selected among
 * them, and hours that follow the sun. Nothing in it is a real place; its
 * languages and its zone belong to no city.
 */
export interface GeneratedSeedOptions {
  readonly cityId: string;
  /** How many Places in all, the Territories among them. */
  readonly places: number;
  /** How many of them are Territories, each with an Entrance. */
  readonly territories: number;
}

/** The south-west corner of the square, in open sea. */
const ORIGIN = { latitude: -40.5, longitude: -20.5 };
/** About eleven kilometres, in degrees of latitude. */
const SIDE_DEGREES = 0.1;

const KINDS = ['sight', 'nature', 'venue', 'market', 'memorial-plaque', 'lodging', 'entertainment'];

const HOURS = [
  null,
  { openingHours: 'Mo-Su 09:00-21:00', hoursConfidence: 'known' },
  { openingHours: 'Mo-Fr 10:00-18:00; Sa 10:00-16:00', hoursConfidence: 'known' },
  { openingHours: 'sunrise-sunset', hoursConfidence: 'known' },
  { openingHours: 'Tu-Su 11:00-19:00', hoursConfidence: 'unknown' },
] as const;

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

/** The Access Rules of the Place at the index: hours that cycle, no price. */
function accessRulesAt(index: number): object | null {
  const hours = HOURS[index % HOURS.length] ?? null;
  return hours === null ? null : { ...hours, price: null, ticketRequired: index % 3 === 0 };
}

/** Rounded to seven places, as the base keeps a coordinate. */
function degrees(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

export function generatedSeed(options: GeneratedSeedOptions): Seed {
  const { cityId, places, territories } = options;
  if (!Number.isInteger(places) || !Number.isInteger(territories) || territories > places) {
    throw new RangeError(`${places} Places cannot hold ${territories} Territories.`);
  }

  const regionId = `${cityId}-province`;
  const cells = Math.max(1, Math.ceil(Math.sqrt(places)));
  const step = SIDE_DEGREES / cells;
  const blocks = Math.max(1, Math.ceil(Math.sqrt(territories)));
  const block = SIDE_DEGREES / blocks;

  const territoryPlaces = Array.from({ length: territories }, (_, index) => {
    const west = ORIGIN.longitude + (index % blocks) * block + block * 0.2;
    const south = ORIGIN.latitude + Math.floor(index / blocks) * block + block * 0.2;
    const size = block * 0.3;
    return {
      key: `territory-${index}`,
      kindId: 'nature',
      status: 'open',
      typicalVisitSeconds: 1800,
      manual: false,
      triggerRadiusMeters: null,
      hidden: false,
      curatorSelected: false,
      tags: { leisure: 'park' },
      themeScores: [],
      location: { latitude: degrees(south + size / 2), longitude: degrees(west + size / 2) },
      boundary: rectangle(
        degrees(west),
        degrees(south),
        degrees(west + size),
        degrees(south + size),
      ),
      names: [{ locale: 'eo', name: `Parko ${index}`, origin: 'source', local: true }],
      accessRules: accessRulesAt(index),
      parking: [],
      entrance: { latitude: degrees(south), longitude: degrees(west + size / 2) },
    };
  });

  const others = Array.from({ length: places - territories }, (_, index) => {
    const kindId = KINDS[index % KINDS.length] ?? 'sight';
    return {
      key: `place-${index}`,
      kindId,
      status: index % 97 === 0 ? 'temporarily-closed' : 'open',
      typicalVisitSeconds: 600,
      manual: false,
      triggerRadiusMeters: null,
      hidden: index % 211 === 0,
      // Every other Venue is selected by a Curator; the rest are Break options only.
      curatorSelected: kindId === 'venue' && index % 2 === 0,
      tags: kindId === 'venue' ? { amenity: 'cafe' } : {},
      themeScores: index % 5 === 0 ? [{ themeId: 'history', score: (index * 37) % 1001 }] : [],
      location: {
        latitude: degrees(ORIGIN.latitude + Math.floor(index / cells) * step + step / 2),
        longitude: degrees(ORIGIN.longitude + (index % cells) * step + step / 2),
      },
      boundary: null,
      names: [
        { locale: 'eo', name: `Loko ${index}`, origin: 'source', local: true },
        { locale: 'ia', name: `Loco ${index}`, origin: 'transliterated', local: false },
      ],
      accessRules: accessRulesAt(index),
      parking: [],
    };
  });

  return seedOfContent(
    {
      'regions.json': [
        { regionId: `${cityId}-country`, parentRegionId: null },
        { regionId, parentRegionId: `${cityId}-country` },
      ],
      'holiday-calendars.json': [
        {
          holidayCalendarId: `${cityId}-calendar`,
          days: [{ day: '2031-01-07', kind: 'holiday' }],
        },
      ],
      'cities.json': [
        {
          cityId,
          regionId,
          boundary: rectangle(
            ORIGIN.longitude,
            ORIGIN.latitude,
            ORIGIN.longitude + SIDE_DEGREES,
            ORIGIN.latitude + SIDE_DEGREES,
          ),
          timeZone: 'Etc/GMT+2',
          holidayCalendarId: `${cityId}-calendar`,
          graphMarginMeters: 300,
          languages: ['eo', 'ia'],
          names: [
            { locale: 'eo', name: `Granda urbo ${cityId}` },
            { locale: 'ia', name: `Grande urbe ${cityId}` },
          ],
        },
      ],
      'areas.json': [
        {
          areaId: `${cityId}-centre`,
          regionId,
          cityId,
          boundary: rectangle(
            ORIGIN.longitude + SIDE_DEGREES / 4,
            ORIGIN.latitude + SIDE_DEGREES / 4,
            ORIGIN.longitude + (3 * SIDE_DEGREES) / 4,
            ORIGIN.latitude + (3 * SIDE_DEGREES) / 4,
          ),
          openedToCurator: true,
          names: [{ locale: 'eo', name: 'Centro' }],
        },
      ],
      'places.json': [
        ...territoryPlaces.map(({ entrance: _entrance, ...place }) => place),
        ...others,
      ],
      'entrances.json': territoryPlaces.map((territory) => ({
        territory: territory.key,
        location: territory.entrance,
      })),
    },
    `(generated: ${cityId})`,
  );
}
