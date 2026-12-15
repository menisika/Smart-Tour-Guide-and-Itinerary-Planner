import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DemoAreaFiles } from './demo-area-files.ts';
import { DEMO_AREA_PLACES, type DemoAreaFile, insideRing, problemsOf } from './demo-areas.ts';

/** The cities whose files the data holds: a demo area lies in one of them. */
const CITIES_DIR = fileURLToPath(new URL('../../../../../data/cities/', import.meta.url));

describe('the demo areas of the data (S1.11-01)', async () => {
  const files = new DemoAreaFiles();
  const names = await files.names();
  const cities = (await readdir(CITIES_DIR)).map((file) => file.replace(/\.json$/, ''));

  it('holds the area the show prepares', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)(
    '"%s" holds about fifty Places, each once and inside its outline, in a city of the data',
    async (name) => {
      const area = await files.demoArea(name);

      expect(area.places.length).toBeGreaterThanOrEqual(DEMO_AREA_PLACES.least);
      expect(area.places.length).toBeLessThanOrEqual(DEMO_AREA_PLACES.most);
      expect(new Set(area.places.map((place) => place.item)).size).toBe(area.places.length);
      for (const place of area.places) {
        expect(insideRing(area.outline, place.location), `${place.item} ${place.name}`).toBe(true);
      }
      expect(cities).toContain(area.cityId);
      expect(area.about.length).toBeGreaterThan(0);
    },
  );
});

describe('the check of a demo area', () => {
  const square: DemoAreaFile['outline'] = {
    type: 'Polygon',
    coordinates: [
      [
        [2, 1],
        [2.01, 1],
        [2.01, 1.01],
        [2, 1.01],
        [2, 1],
      ],
    ],
  };
  const place = (index: number, latitude = 1.005, longitude = 2.005) => ({
    item: `Q${String(900_000_100 + index)}`,
    name: `Place ${String(index)}`,
    kind: 'monument',
    popularity: 5000,
    location: { latitude, longitude },
  });
  const area = (places: DemoAreaFile['places'], outline = square): DemoAreaFile => ({
    about: 'An area of an invented town.',
    cityId: 'city-a',
    chosen: 'By hand, for a test.',
    outline,
    places,
  });
  const fifty = Array.from({ length: 50 }, (_, index) => place(index));

  it('finds nothing wrong with fifty Places inside a closed outline', () => {
    expect(problemsOf(area(fifty))).toEqual([]);
  });

  it('names a Place outside its outline, one named twice, too few, and an outline left open', () => {
    expect(problemsOf(area([...fifty.slice(1), place(0, 1.02, 2.005)]))).toEqual([
      'Q900000100 (Place 0) stands outside its outline',
    ]);
    expect(problemsOf(area([...fifty.slice(1), place(1)]))).toEqual(['Q900000101 is named twice']);
    expect(problemsOf(area(fifty.slice(0, 10)))).toEqual([
      'it holds 10 Places, not between 40 and 60',
    ]);
    const open: DemoAreaFile['outline'] = {
      type: 'Polygon',
      coordinates: [square.coordinates[0].slice(0, 4)],
    };
    expect(problemsOf(area(fifty, open))).toEqual(['its outline does not end where it begins']);
  });

  it('knows a point inside a ring of any shape from one outside it', () => {
    // An L: the corner cut away is outside.
    const ring: (readonly [number, number])[] = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
      [0, 0],
    ];
    expect(insideRing(ring, { longitude: 0.5, latitude: 1.5 })).toBe(true);
    expect(insideRing(ring, { longitude: 1.5, latitude: 0.5 })).toBe(true);
    expect(insideRing(ring, { longitude: 1.5, latitude: 1.5 })).toBe(false);
    expect(insideRing(ring, { longitude: 3, latitude: 0.5 })).toBe(false);
  });
});
