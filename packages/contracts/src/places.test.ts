import { describe, expect, it } from 'vitest';

import {
  accessRulesSchema,
  areaSchema,
  citySchema,
  placeKinds,
  placeKindSchema,
  placeSchema,
} from './places.ts';
import { dealbreakers } from './planning-rules.ts';
import { travelModes } from './planning.ts';
import { themeIds } from './themes.ts';

/** A square around a point no city occupies. */
const boundary = {
  type: 'MultiPolygon' as const,
  coordinates: [
    [
      [
        [0.1, 0.1],
        [0.2, 0.1],
        [0.2, 0.2],
        [0.1, 0.2],
        [0.1, 0.1],
      ] as [number, number][],
    ],
  ],
};

const place = {
  placeId: 'place-1',
  regionId: 'region-1',
  cityId: 'city-1',
  kindId: 'sight',
  experience: 'outside',
  status: 'open',
  typicalVisitSeconds: 600,
  parentTerritoryId: null,
  manual: false,
  triggerRadiusMeters: null,
  hidden: false,
  curatorSelected: false,
  themeScores: [{ themeId: 'theme-a', score: 700 }],
  tags: { 'a-key': 'a value' },
  location: { latitude: 0.15, longitude: 0.15 },
  boundary: null,
  names: [
    { locale: 'xx', name: 'Local name', origin: 'source', local: true },
    { locale: 'en', name: 'A name', origin: 'transliterated', local: false },
  ],
  accessRules: null,
  parking: [],
};

describe('the kinds of Place', () => {
  it('are data that fits the schema, each listed once', () => {
    for (const kind of placeKinds) expect(placeKindSchema.parse(kind)).toEqual(kind);
    expect(new Set(placeKinds.map((kind) => kind.kindId)).size).toBe(placeKinds.length);
  });

  it('keep memorial plaques out of Routes by default, and nothing else (PLC-5)', () => {
    expect(placeKinds.filter((kind) => kind.excludedByDefault).map((kind) => kind.kindId)).toEqual([
      'memorial-plaque',
    ]);
  });

  it('give lodging and entertainment by sessions their roles (ADR-0031, point 22)', () => {
    const roleOf = (kindId: string) => placeKinds.find((kind) => kind.kindId === kindId)?.role;

    expect(roleOf('lodging')).toBe('start-or-finish');
    expect(roleOf('entertainment')).toBe('stop');
    expect(roleOf('entertainment-by-session')).toBe('near-route');
  });
});

describe('a Place', () => {
  it('is accepted with names in any number of languages', () => {
    const named = {
      ...place,
      names: [
        ...place.names,
        { locale: 'zz-invented', name: 'Third', origin: 'curator', local: false },
      ],
    };

    expect(placeSchema.parse(named).names).toHaveLength(3);
  });

  it('has one name per language', () => {
    const twice = { ...place, names: [place.names[0], place.names[0]] };

    expect(placeSchema.safeParse(twice).success).toBe(false);
  });

  it.each(travelModes)('can hold a parking point for %s, and one only', (travelMode) => {
    const point = { travelMode, location: place.location };

    expect(placeSchema.safeParse({ ...place, parking: [point] }).success).toBe(true);
    expect(placeSchema.safeParse({ ...place, parking: [point, point] }).success).toBe(false);
  });

  it('lies in a region even when it belongs to no city', () => {
    expect(placeSchema.parse({ ...place, cityId: null }).regionId).toBe('region-1');
    expect(placeSchema.safeParse({ ...place, regionId: undefined }).success).toBe(false);
  });

  it('scores a theme once, in fixed point', () => {
    const twice = { ...place, themeScores: [place.themeScores[0], place.themeScores[0]] };
    const fraction = { ...place, themeScores: [{ themeId: 'theme-a', score: 0.7 }] };

    expect(placeSchema.safeParse(twice).success).toBe(false);
    expect(placeSchema.safeParse(fraction).success).toBe(false);
  });

  it('is a Territory when it has a boundary', () => {
    expect(placeSchema.parse({ ...place, boundary }).boundary).toEqual(boundary);
  });
});

describe('Access Rules', () => {
  it('cannot call hours known when none are written down', () => {
    const rules = {
      openingHours: null,
      hoursConfidence: 'known',
      price: null,
      ticketRequired: null,
    };

    expect(accessRulesSchema.safeParse(rules).success).toBe(false);
    expect(accessRulesSchema.safeParse({ ...rules, hoursConfidence: 'unknown' }).success).toBe(
      true,
    );
  });

  it('keep a price in whole minor units', () => {
    const rules = {
      openingHours: 'Mo-Su 10:00-20:00',
      hoursConfidence: 'known',
      ticketRequired: true,
    };

    expect(
      accessRulesSchema.safeParse({ ...rules, price: { amountMinor: 1500, currency: 'XTS' } })
        .success,
    ).toBe(true);
    expect(
      accessRulesSchema.safeParse({ ...rules, price: { amountMinor: 15.5, currency: 'XTS' } })
        .success,
    ).toBe(false);
  });
});

describe('a city and its areas', () => {
  const city = {
    cityId: 'city-1',
    regionId: 'region-1',
    boundary,
    timeZone: 'Etc/GMT-3',
    holidayCalendarId: 'calendar-1',
    graphMarginMeters: 2000,
    languages: ['xx', 'en'],
  };

  it('is described by data alone', () => {
    expect(citySchema.parse(city)).toEqual(city);
  });

  it('allows an area outside any city (NFR-37)', () => {
    const area = {
      areaId: 'area-1',
      regionId: 'region-1',
      cityId: null,
      boundary,
      openedToCurator: false,
    };

    expect(areaSchema.parse(area).cityId).toBeNull();
  });
});

describe('the working lists', () => {
  it('hold the twelve draft themes of the specification, each once', () => {
    expect(themeIds).toHaveLength(12);
    expect(new Set(themeIds).size).toBe(themeIds.length);
  });

  it('hold the six draft Dealbreakers', () => {
    expect(dealbreakers).toHaveLength(6);
  });
});
