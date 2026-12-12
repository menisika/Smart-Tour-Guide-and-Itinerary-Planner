import {
  type Boundary,
  type CityListing,
  type RoutePlace,
  routeRequestSchema,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { wallClockInstant } from './clock.ts';
import { checkRequest, cityToPlan, middleOf, wordsOf } from './request.ts';
import { UsageError } from './settings.ts';

const square = (west: number, south: number, east: number, north: number): Boundary => ({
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
});

const city = (cityId: string, boundary = square(20, 10, 22, 11)): CityListing => ({
  cityId,
  names: [],
  regionId: 'region',
  timeZone: 'Etc/GMT-3',
  languages: ['en'],
  boundary,
  versionId: `${cityId}-version`,
  areas: [],
});

describe('the city the test Route is planned in', () => {
  it('is the one named, or the only one published', () => {
    expect(cityToPlan([city('one')], null).cityId).toBe('one');
    expect(cityToPlan([city('one'), city('two')], 'two').cityId).toBe('two');
  });

  it('is asked for by name when there are several, and never guessed', () => {
    expect(() => cityToPlan([city('one'), city('two')], null)).toThrow(
      /More than one city is published \(one, two\): name one with --city\./,
    );
    expect(() => cityToPlan([city('one')], 'three')).toThrow(UsageError);
    expect(() => cityToPlan([], null)).toThrow(/No city is published/);
  });
});

describe('the start of the test Route', () => {
  it('is the middle of the box around the city’s area, over every part of it', () => {
    expect(middleOf(square(20, 10, 22, 11))).toEqual({ latitude: 10.5, longitude: 21 });
    const twoParts: Boundary = {
      type: 'MultiPolygon',
      coordinates: [...square(20, 10, 21, 11).coordinates, ...square(23, 12, 24, 13).coordinates],
    };
    expect(middleOf(twoParts)).toEqual({ latitude: 11.5, longitude: 22 });
  });
});

describe('the request of the test Route', () => {
  const request = checkRequest('one', { latitude: 10.5, longitude: 21 }, 1_900_000_000, {
    durationSeconds: 4 * 3_600,
    optionNumber: 3,
  });

  it('is a request the API takes', () => {
    expect(routeRequestSchema.parse(request)).toEqual(request);
  });

  it('begins and ends in the cell of the position, so that every stop handed over is a Place', () => {
    expect(request.start).toEqual({
      kind: 'cell',
      centerLatitude: 10.5,
      centerLongitude: 21,
      sizeMeters: 100,
    });
    expect(request.finish).toEqual(request.start);
  });

  it('asks for the length and the option probed, on foot, at a told instant', () => {
    expect(request).toMatchObject({
      travelMode: 'foot',
      durationSeconds: 4 * 3_600,
      optionNumber: 3,
      when: { kind: 'at', startAt: 1_900_000_000 },
      goInside: false,
    });
  });
});

describe('the names of the stops', () => {
  const place = (names: { locale: string; name: string }[]): RoutePlace => ({
    placeId: 'place-1',
    kindId: 'monument',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: { latitude: 10.5, longitude: 21 },
    names,
  });

  it('are in the language asked for, else in its language, else the first name the Place has', () => {
    const named = place([
      { locale: 'be', name: 'Local' },
      { locale: 'en-GB', name: 'English' },
      { locale: 'ru', name: 'Russian' },
    ]);
    expect(wordsOf('ru').place(named)).toBe('Russian');
    expect(wordsOf('en').place(named)).toBe('English');
    expect(wordsOf('de').place(named)).toBe('Local');
  });
});

describe('the clock of the city', () => {
  it('tells the instant of ten in the morning of the next day by the city’s clock', () => {
    // 8 December 2026, 23:30 in UTC is already 9 December at UTC+3.
    const now = Date.UTC(2026, 11, 8, 23, 30) / 1000;
    expect(wallClockInstant(now, 'Etc/GMT-3', 1, 10)).toBe(Date.UTC(2026, 11, 10, 7) / 1000);
    expect(wallClockInstant(now, 'UTC', 1, 10)).toBe(Date.UTC(2026, 11, 9, 10) / 1000);
  });

  it('keeps the hour across a day the clocks move', () => {
    // The clocks of Central European Time go forward on 29 March 2026.
    const now = Date.UTC(2026, 2, 28, 12) / 1000;
    expect(wallClockInstant(now, 'CET', 1, 10)).toBe(Date.UTC(2026, 2, 29, 8) / 1000);
  });
});
