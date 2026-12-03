import { describe, expect, it } from 'vitest';

import { seedProblems } from '../seed-checks.ts';
import { generatedSeed } from './generated-seed.ts';

describe('a generated city of thousands of Places', () => {
  const seed = generatedSeed({ cityId: 'city-g', places: 3000, territories: 60 });

  it('is a seed the loader takes: every file checks and the files agree', () => {
    expect(seedProblems(seed)).toEqual([]);
  });

  it('holds as many Places and Territories as asked, each Territory with an Entrance', () => {
    expect(seed.places).toHaveLength(3000);
    expect(seed.places.filter((place) => place.boundary !== null)).toHaveLength(60);
    expect(seed.entrances).toHaveLength(60);
  });

  it('takes every path of the build: Venues nobody selected, hours of the sun, hidden Places', () => {
    const venues = seed.places.filter((place) => place.kindId === 'venue');

    expect(venues.some((place) => place.curatorSelected)).toBe(true);
    expect(venues.some((place) => !place.curatorSelected)).toBe(true);
    expect(seed.places.some((place) => place.accessRules?.openingHours === 'sunrise-sunset')).toBe(
      true,
    );
    expect(seed.places.some((place) => place.hidden)).toBe(true);
  });

  it('is the same seed every time it is made', () => {
    expect(generatedSeed({ cityId: 'city-g', places: 3000, territories: 60 })).toEqual(seed);
  });
});
