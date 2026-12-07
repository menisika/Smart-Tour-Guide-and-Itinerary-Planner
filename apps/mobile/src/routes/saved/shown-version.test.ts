import type { NearbyPlace } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { foundNear } from './shown-version';
import { editableVersion } from './testing/editable-version';

/** A Place of the city as the server lists it near a point. */
function near(placeId: string, latitude: number, longitude: number): NearbyPlace {
  return {
    placeId,
    kindId: 'kind-a',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: { latitude, longitude },
    names: [{ locale: 'en', name: placeId }],
    distanceMeters: 0,
  };
}

describe('a Place found on the map', () => {
  it('is as far from the Route as from the nearest point of its walking line, not of its stops', () => {
    const { version } = editableVersion();
    const { cityId, versionId } = version.versions.cityVersion;
    const found = foundNear(version, {
      cityId,
      versionId,
      places: [near('on-the-line', 1.505, 2.505), near('aside', 1.51, 2.5)],
    });
    if (found.kind !== 'places') throw new Error('The version of the city is the Route’s.');
    const [onTheLine, aside] = found.places;
    // The legs run from (2.5, 1.5) to (2.51, 1.51); the stops stand far from both.
    expect(onTheLine?.fromRoute).toBe(0);
    // Half the diagonal of a square of 0.01° at the latitude of the line.
    expect(aside?.fromRoute).toBeGreaterThan(780);
    expect(aside?.fromRoute).toBeLessThan(790);
  });
});
