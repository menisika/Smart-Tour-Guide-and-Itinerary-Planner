import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  COPY_MEMBER_ID,
  copiedVersionOf,
  sharedRouteOf,
  sharedRouteSchema,
} from './route-pages.ts';
import { routeVersionSchema, type RouteVersion } from './saved-routes.ts';
import { coherentRouteVersionArbitrary } from './testing/index.ts';

const page = { pageId: '0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10', name: null, timeZone: 'UTC' };
const made = {
  routeId: '7d1e0c2a-1b2c-4d3e-8f40-5a6b7c8d9e01',
  versionId: '8e2f1d3b-2c3d-4e4f-9a51-6b7c8d9e0f12',
  requestId: '9f302e4c-3d4e-4f50-8b62-7c8d9e0f1a23',
  createdAt: 1_800_000_000,
};

/** Every `[longitude, latitude]` pair and every point a value holds, as text. */
function positionsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    if (value.length === 2 && value.every((item) => typeof item === 'number')) {
      found.add(`${String(value[0])},${String(value[1])}`);
      return found;
    }
    for (const item of value) positionsIn(item, found);
    return found;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as {
      readonly latitude?: unknown;
      readonly longitude?: unknown;
      readonly centerLatitude?: unknown;
      readonly centerLongitude?: unknown;
    };
    if (typeof record.latitude === 'number' && typeof record.longitude === 'number') {
      found.add(`${String(record.longitude)},${String(record.latitude)}`);
    }
    if (typeof record.centerLatitude === 'number' && typeof record.centerLongitude === 'number') {
      found.add(`${String(record.centerLongitude)},${String(record.centerLatitude)}`);
    }
    for (const item of Object.values(record)) positionsIn(item, found);
  }
  return found;
}

/** The points only the person's position gave: the centre of a cell and the lines of the legs it touches. */
function positionOnly(version: RouteVersion): Set<string> {
  const { start, finish } = version.request;
  const last = version.legLines.length - 1;
  const touching = new Set<string>();
  if (start.kind === 'cell') {
    touching.add(`${String(start.centerLongitude)},${String(start.centerLatitude)}`);
    positionsIn(version.legLines[0], touching);
  }
  if (finish.kind === 'cell') {
    touching.add(`${String(finish.centerLongitude)},${String(finish.centerLatitude)}`);
    positionsIn(version.legLines[last], touching);
  }
  // What is the Route's own all the same: its Places, its picked ends, the lines of its other legs.
  const own = positionsIn([
    version.places,
    start.kind === 'point' ? start : null,
    finish.kind === 'point' ? finish : null,
    version.legLines.filter(
      (_line, index) =>
        !(index === 0 && start.kind === 'cell') && !(index === last && finish.kind === 'cell'),
    ),
  ]);
  return new Set([...touching].filter((position) => !own.has(position)));
}

describe('sharedRouteOf', () => {
  it('gives a page the schema accepts, through JSON too', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const shared = sharedRouteOf(version, page);
        expect(sharedRouteSchema.parse(JSON.parse(JSON.stringify(shared)))).toEqual(shared);
      }),
      { numRuns: 300 },
    );
  });

  it('holds nothing of the request, and no point or time the position gave (`RTE-19`)', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const shared = sharedRouteOf(version, page);
        expect(Object.keys(shared)).not.toContain('request');
        expect(Object.keys(shared)).not.toContain('requestId');
        expect(Object.keys(shared)).not.toContain('travel');
        expect(Object.keys(shared)).not.toContain('violations');
        const held = positionsIn(shared);
        for (const position of positionOnly(version)) expect(held).not.toContain(position);

        const { start, finish } = version.request;
        const last = shared.legs.length - 1;
        expect(shared.start === null).toBe(start.kind === 'cell');
        expect(shared.finish === null).toBe(finish.kind === 'cell');
        if (start.kind === 'cell') {
          expect(shared.legs[0]).toBeNull();
          expect(shared.legLines[0]).toBeNull();
          expect(shared.startAt).toBe(version.route.stops[0]?.arriveAt ?? version.route.startAt);
        }
        if (finish.kind === 'cell') {
          expect(shared.legs[last]).toBeNull();
          expect(shared.finishAt).toBe(
            version.route.stops[version.route.stops.length - 1]?.departAt ?? version.route.finishAt,
          );
        }
      }),
      { numRuns: 300 },
    );
  });

  it('keeps the stops in order, and of "why it is here" only the pin', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const shared = sharedRouteOf(version, page);
        expect(
          shared.stops.map((stop) => (stop.type === 'place' ? stop.placeId : stop.breakId)),
        ).toEqual(
          version.route.stops.map((stop) => (stop.type === 'place' ? stop.placeId : stop.breakId)),
        );
        for (const stop of shared.stops) {
          if (stop.type === 'place') {
            expect(stop.why.every((reason) => reason.feature === 'pinned')).toBe(true);
          }
        }
        expect(shared.editedAt).toBe(version.createdAt);
        expect(shared.versionId).toBe(version.versionId);
      }),
      { numRuns: 200 },
    );
  });
});

describe('copiedVersionOf', () => {
  it('gives a first version of a new Route that the schema accepts, with a request of no one', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const shared = sharedRouteOf(version, page);
        const copy = copiedVersionOf(shared, made);
        if (copy === null) {
          // Only a Route with nowhere to begin: no picked end and no stop with a place.
          expect(shared.start === null && shared.finish === null).toBe(true);
          return;
        }
        expect(routeVersionSchema.parse(JSON.parse(JSON.stringify(copy)))).toEqual(copy);
        expect(copy.parentVersionId).toBeNull();
        expect(copy.routeId).toBe(made.routeId);
        expect(copy.requestId).toBe(made.requestId);
        expect(copy.request.members).toEqual([
          { memberId: COPY_MEMBER_ID, interests: [], dealbreakers: [], pace: 'normal' },
        ]);
        expect(copy.request.start.kind).toBe('point');
        expect(copy.request.finish.kind).toBe('point');
        expect(copy.travel).toBeUndefined();
        expect(copy.route.stops).toEqual(shared.stops);
        const held = positionsIn(copy);
        for (const position of positionOnly(version)) expect(held).not.toContain(position);
      }),
      { numRuns: 300 },
    );
  });

  it('is the same on every call: a device and the server make the same copy', () => {
    fc.assert(
      fc.property(coherentRouteVersionArbitrary, (version) => {
        const shared = sharedRouteOf(version, page);
        expect(copiedVersionOf(shared, made)).toEqual(
          copiedVersionOf(sharedRouteSchema.parse(JSON.parse(JSON.stringify(shared))), made),
        );
      }),
      { numRuns: 100 },
    );
  });
});
