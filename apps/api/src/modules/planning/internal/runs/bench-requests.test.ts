import { routeRequestSchema } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { generatedRequests } from './bench-requests.ts';
import { requestsOfRunFile, type RouteRunFile } from './run-file.ts';

/** Two requests of a city of the test, far from each other; the city is data, here as everywhere. */
const file: RouteRunFile = {
  cityId: 'a-city',
  requests: [
    {
      label: 'an hour from the square',
      leavesAt: '2030-01-08T10:00:00+03:00',
      request: {
        travelMode: 'foot',
        members: [{ memberId: 'solo', interests: [], dealbreakers: [], pace: 'normal' }],
        start: { kind: 'point', latitude: 50, longitude: 20 },
        finish: { kind: 'point', latitude: 50, longitude: 20 },
        durationSeconds: 3600,
        goInside: true,
        unusualPercent: 50,
        excludeUnknownHours: false,
        pinnedPlaceIds: [],
        requestedKindIds: [],
        break: 'auto',
        optionNumber: 0,
      },
    },
    {
      label: 'two hours from the park to the station',
      leavesAt: '2030-01-12T15:00:00+03:00',
      request: {
        travelMode: 'foot',
        members: [{ memberId: 'solo', interests: [], dealbreakers: [], pace: 'brisk' }],
        start: { kind: 'point', latitude: 50.1, longitude: 20.2 },
        finish: { kind: 'point', latitude: 50.05, longitude: 20.1 },
        durationSeconds: 7200,
        goInside: false,
        unusualPercent: 0,
        excludeUnknownHours: false,
        pinnedPlaceIds: [],
        requestedKindIds: [],
        break: 'auto',
        optionNumber: 0,
      },
    },
  ],
};

const points = [
  { latitude: 50, longitude: 20 },
  { latitude: 50.1, longitude: 20.2 },
  { latitude: 50.05, longitude: 20.1 },
];
const instants = requestsOfRunFile(file).map(({ request }) =>
  request.when.kind === 'at' ? request.when.startAt : 0,
);

/** Within 600 m north or south and east or west of a point of the file, with room for rounding. */
const nearAPointOfTheFile = (latitude: number, longitude: number) =>
  points.some(
    (point) =>
      Math.abs(latitude - point.latitude) <= 0.0055 &&
      Math.abs(longitude - point.longitude) <= 0.0085,
  );

describe('the generated requests of a benchmark (S1.1-12)', () => {
  const requests = generatedRequests(file, 100, 1212);

  it('are requests of the wire in the city of the file, each for the first options', () => {
    expect(requests).toHaveLength(100);
    for (const { request } of requests) {
      expect(routeRequestSchema.parse(request)).toEqual(request);
      expect(request.cityId).toBe('a-city');
      expect(request.optionNumber).toBe(0);
    }
  });

  it('start and end near the points of the file, within six hours of one of its instants', () => {
    for (const { request } of requests) {
      for (const endpoint of [request.start, request.finish]) {
        expect(endpoint.kind).toBe('point');
        if (endpoint.kind === 'point') {
          expect(nearAPointOfTheFile(endpoint.latitude, endpoint.longitude)).toBe(true);
        }
      }
      const startAt = request.when.kind === 'at' ? request.when.startAt : -1;
      expect(instants.some((instant) => Math.abs(startAt - instant) <= 6 * 3600)).toBe(true);
      expect(request.durationSeconds).toBeGreaterThanOrEqual(45 * 60);
      expect(request.durationSeconds).toBeLessThanOrEqual(4 * 3600);
    }
  });

  it('differ from one another in what a person asks', () => {
    const kinds = (pick: (request: (typeof requests)[number]['request']) => unknown) =>
      new Set(requests.map(({ request }) => JSON.stringify(pick(request)))).size;

    expect(kinds((request) => request.durationSeconds)).toBeGreaterThan(8);
    expect(kinds((request) => request.members.length)).toBeGreaterThan(1);
    expect(kinds((request) => request.unusualPercent)).toBeGreaterThan(5);
    expect(kinds((request) => request.members[0]?.interests)).toBeGreaterThan(20);
    expect(kinds((request) => request.members[0]?.pace)).toBe(3);
    expect(requests.some(({ request }) => request.start !== request.finish)).toBe(true);
    expect(requests.some(({ request }) => request.break === 'requested')).toBe(true);
    expect(new Set(requests.map(({ label }) => label)).size).toBeGreaterThan(90);
  });

  it('are the same for the same seed, and others for another', () => {
    expect(generatedRequests(file, 100, 1212)).toEqual(requests);
    expect(generatedRequests(file, 100, 1213)).not.toEqual(requests);
  });

  it('are numbered after the requests of the file', () => {
    expect(requests[0]?.label).toMatch(/^Generated 3: /);
    expect(requests[99]?.label).toMatch(/^Generated 102: /);
  });

  it('are refused for a file with no point to make them near', () => {
    const cell = {
      kind: 'cell',
      centerLatitude: 50,
      centerLongitude: 20,
      sizeMeters: 100,
    } as const;
    const fromPlaces: RouteRunFile = {
      ...file,
      requests: file.requests.map((stored) => ({
        ...stored,
        request: {
          ...stored.request,
          start: cell,
          finish: cell,
        },
      })),
    };
    expect(() => generatedRequests(fromPlaces, 1, 1)).toThrow(RangeError);
  });
});
