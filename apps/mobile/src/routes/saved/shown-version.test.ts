import { COPY_MEMBER_ID, type NearbyPlace, type RouteVersion } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { endsOfVersion, foundNear, returnsToStart } from './shown-version';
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

describe('the ends a saved version shows', () => {
  /** The version with its start on the Place of its first stop, and its first leg `seconds` long. */
  function startingOnFirstPlace(seconds: number, copied: boolean): RouteVersion {
    const { version } = editableVersion(3);
    const [first] = version.route.stops;
    const place = version.places.find(
      (one) => first?.type === 'place' && one.placeId === first.placeId,
    );
    if (place === undefined) throw new Error('No first Place.');
    return {
      ...version,
      request: {
        ...version.request,
        start: { kind: 'point', ...place.location },
        members: copied
          ? [{ memberId: COPY_MEMBER_ID, interests: [], dealbreakers: [], pace: 'normal' }]
          : version.request.members,
      },
      route: {
        ...version.route,
        legs: version.route.legs.map((leg, index) =>
          index === 0 ? { ...leg, travelSeconds: seconds } : leg,
        ),
      },
    };
  }

  it('shows the ends the person picked', () => {
    expect(endsOfVersion(editableVersion(3).version)).toEqual({ start: true, finish: true });
  });

  it('takes an end on the Place of its stop, with no leg between them, for that stop', () => {
    expect(endsOfVersion(startingOnFirstPlace(0, false)).start).toBe(false);
    // A walk from that point to its Place is a start of its own.
    expect(endsOfVersion(startingOnFirstPlace(60, false)).start).toBe(true);
  });

  it("keeps a copy's ends on its Places hidden after an edit walked it from them", () => {
    expect(endsOfVersion(startingOnFirstPlace(45, true))).toEqual({ start: false, finish: true });
  });
});

describe('whether a Route comes back where it started', () => {
  const cell = (centerLatitude: number, centerLongitude: number) =>
    ({ kind: 'cell', centerLatitude, centerLongitude, sizeMeters: 125 }) as const;
  const point = (latitude: number, longitude: number) =>
    ({ kind: 'point', latitude, longitude }) as const;
  const withEnds = (
    start: RouteVersion['request']['start'],
    finish: RouteVersion['request']['finish'],
  ): RouteVersion => {
    const { version } = editableVersion(4);
    return { ...version, request: { ...version.request, start, finish } };
  };

  it('is told by the ends of the request, not by the line drawn', () => {
    expect(returnsToStart(withEnds(point(1.5, 2.5), point(1.5, 2.5)))).toBe(true);
    expect(returnsToStart(withEnds(cell(1.5, 2.5), cell(1.5, 2.5)))).toBe(true);
    expect(returnsToStart(withEnds(point(1.5, 2.5), point(1.5003, 2.5)))).toBe(false);
    expect(returnsToStart(withEnds(cell(1.5, 2.5), cell(1.501, 2.5)))).toBe(false);
    // A point picked where a cell of the position lies is another end.
    expect(returnsToStart(withEnds(cell(1.5, 2.5), point(1.5, 2.5)))).toBe(false);
  });
});
