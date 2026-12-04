import type { GeoPoint } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { type PlaceOnTheMap, repeatedKeys, SAME_ITEM_METERS, SAME_NAME_METERS } from './repeats.ts';

/** A degree of latitude, in metres, near enough for these distances. */
const METERS_PER_DEGREE = 111_195;
const ORIGIN: GeoPoint = { latitude: 1, longitude: 2 };
/** A point this many metres north of the origin. */
const north = (meters: number): GeoPoint => ({
  latitude: ORIGIN.latitude + meters / METERS_PER_DEGREE,
  longitude: ORIGIN.longitude,
});

function placeOf(key: string, overrides: Partial<PlaceOnTheMap> = {}): PlaceOnTheMap {
  return {
    key,
    kindId: 'sight',
    wikidata: undefined,
    names: [`Place ${key}`],
    location: ORIGIN,
    territory: false,
    ...overrides,
  };
}

describe('the objects that repeat another Place', () => {
  it('are those of one Wikidata item and one kind nearby: a monument drawn twice', () => {
    const places = [
      placeOf('node-1', { wikidata: 'Q1' }),
      placeOf('node-2', { wikidata: 'Q1', location: north(SAME_ITEM_METERS - 10) }),
      placeOf('node-3', { wikidata: 'Q1', location: north(2 * SAME_ITEM_METERS + 10) }),
    ];
    expect(repeatedKeys(places)).toEqual(new Set(['node-2']));
  });

  it('are those of one name and one kind standing together, in any language', () => {
    const places = [
      placeOf('node-1', { names: ['Старый колодец', 'Old Well'] }),
      placeOf('node-2', { names: ['old well'], location: north(SAME_NAME_METERS - 5) }),
      // Two wells of one name a street apart are two wells.
      placeOf('node-3', { names: ['Old Well'], location: north(3 * SAME_NAME_METERS) }),
    ];
    expect(repeatedKeys(places)).toEqual(new Set(['node-2']));
  });

  it('are never of another kind: a hotel in a protected building is both', () => {
    const places = [
      placeOf('way-1', { wikidata: 'Q1', names: ['Hotel'], kindId: 'sight' }),
      placeOf('node-2', { wikidata: 'Q1', names: ['Hotel'], kindId: 'lodging' }),
    ];
    expect(repeatedKeys(places)).toEqual(new Set());
  });

  it('leave the Territory of the set, then the first in the order given', () => {
    const places = [
      placeOf('node-1', { wikidata: 'Q1' }),
      placeOf('node-2', { wikidata: 'Q1' }),
      placeOf('way-3', { wikidata: 'Q1', territory: true }),
    ];
    expect(repeatedKeys(places)).toEqual(new Set(['node-1', 'node-2']));
    expect(repeatedKeys(places.slice(0, 2))).toEqual(new Set(['node-2']));
  });

  it('are none in a list without repeats', () => {
    expect(repeatedKeys([placeOf('node-1'), placeOf('node-2')])).toEqual(new Set());
  });
});
