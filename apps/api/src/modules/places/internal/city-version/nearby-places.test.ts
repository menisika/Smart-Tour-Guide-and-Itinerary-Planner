import { type CityVersionPlace, nearbyPlaceSchema, placeKinds } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { fallbackRules1 } from './fallback-rules.ts';
import { placesNear, straightDistanceMeters } from './nearby-places.ts';
import { placeOfBase } from './testing/places-of-base.ts';
import { assembleVersionPlaces } from './version-places.ts';

/** A point of open sea; a thousandth of a degree is about 111 m either way there. */
const origin = { latitude: 1, longitude: 2 };

/** Places of a version, each so many thousandths of a degree north of the origin. */
function placesNorth(steps: Readonly<Record<string, number>>): CityVersionPlace[] {
  return assembleVersionPlaces({
    kinds: placeKinds,
    places: Object.entries(steps).map(([placeId, thousandths]) =>
      placeOfBase(placeId, {
        location: { latitude: origin.latitude + thousandths / 1000, longitude: origin.longitude },
      }),
    ),
    rejectedAsStops: new Set(),
    rules: fallbackRules1,
  }).places;
}

describe('the straight distance between two points', () => {
  it('is nothing from a point to itself', () => {
    expect(straightDistanceMeters(origin, origin)).toBe(0);
  });

  it('is about 111 m for a thousandth of a degree of latitude', () => {
    const north = { latitude: origin.latitude + 0.001, longitude: origin.longitude };

    expect(straightDistanceMeters(origin, north)).toBeCloseTo(111.2, 1);
  });

  it('is the same both ways', () => {
    const other = { latitude: 1.004, longitude: 2.003 };

    expect(straightDistanceMeters(origin, other)).toBeCloseTo(
      straightDistanceMeters(other, origin),
      9,
    );
  });

  it('is half the way round between two opposite points, and never not a number', () => {
    const distance = straightDistanceMeters(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 180 },
    );

    expect(distance).toBeCloseTo(Math.PI * 6_371_008.8, 3);
    expect(
      Number.isNaN(
        straightDistanceMeters({ latitude: 90, longitude: 0 }, { latitude: -90, longitude: 0 }),
      ),
    ).toBe(false);
  });
});

describe('the Places near a point', () => {
  const places = placesNorth({ '1': 5, '2': 1, '3': 3, '4': 0, '5': 9 });

  it('are those within the circle, nearest first, each with its distance in whole metres', () => {
    const near = placesNear(places, origin, 400, 200);

    expect(near.map((place) => [place.placeId, place.distanceMeters])).toEqual([
      ['4', 0],
      ['2', 111],
      ['3', 334],
    ]);
  });

  it('are at most as many as asked for: the nearest ones', () => {
    expect(placesNear(places, origin, 5000, 2).map((place) => place.placeId)).toEqual(['4', '2']);
  });

  it('are none when nothing lies within the circle', () => {
    expect(placesNear(places, { latitude: -40, longitude: 100 }, 5000, 200)).toEqual([]);
  });

  it('list no Place farther than the radius by the metres they show', () => {
    // The Place two steps away is 111.19 m off: within 111 m by the whole metres shown, beyond 110.
    expect(placesNear(places, origin, 111, 200).map((place) => place.placeId)).toEqual(['4', '2']);
    expect(placesNear(places, origin, 110, 200).map((place) => place.placeId)).toEqual(['4']);
  });

  it('at the same distance are in the order of their identifiers, by number', () => {
    const tied = placesNorth({ '10': 2, '9': 2, '100': 2, '2': 2 });

    expect(placesNear(tied, origin, 5000, 200).map((place) => place.placeId)).toEqual([
      '2',
      '9',
      '10',
      '100',
    ]);
  });

  it('leave out a Venue no Curator selected, which the version holds only for a Break (PLC-6)', () => {
    const withVenues = assembleVersionPlaces({
      kinds: placeKinds,
      places: [
        placeOfBase('1', { location: origin }),
        placeOfBase('2', { kindId: 'venue', curatorSelected: false, location: origin }),
        placeOfBase('3', { kindId: 'venue', curatorSelected: true, location: origin }),
      ],
      rejectedAsStops: new Set(),
      rules: fallbackRules1,
    }).places;

    expect(withVenues.map((place) => [place.placeId, place.breakOnly])).toEqual([
      ['1', false],
      ['2', true],
      ['3', false],
    ]);
    expect(placesNear(withVenues, origin, 100, 200).map((place) => place.placeId)).toEqual([
      '1',
      '3',
    ]);
  });

  it('show what a map and a list show of a Place, as the contract writes it', () => {
    const [nearest] = placesNear(places, origin, 5000, 1);

    expect(nearbyPlaceSchema.safeParse(nearest).error).toBeUndefined();
    expect(nearest).toEqual({
      placeId: '4',
      kindId: 'sight',
      role: 'stop',
      experience: 'outside',
      status: 'open',
      location: origin,
      names: [{ locale: 'eo', name: 'Loko 4' }],
      distanceMeters: 0,
    });
  });
});
