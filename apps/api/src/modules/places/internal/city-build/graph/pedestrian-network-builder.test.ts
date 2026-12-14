import { Test } from '@nestjs/testing';
import type { City } from '@promenade/contracts';
import { readMatrix, storedSeconds } from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import { OBJECT_STORE } from '../../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../../ports/object-store/testing/in-memory-object-store.ts';
import { CITY_NETWORK_BUILDER, type CityNetworkBuilder } from '../city-build.api.ts';
import { PEDESTRIAN_NETWORK_SETTINGS } from './pedestrian-network.ts';
import { PedestrianNetworkBuilder } from './pedestrian-network-builder.ts';
import { STREET_EXTRACT_SOURCE, type StreetExtractSource } from './street-extract.ts';

/**
 * The builder as a module binds it: behind `CITY_NETWORK_BUILDER`, with the
 * object store and the source of streets injected, and its settings when a
 * module provides them.
 */
const city: City = {
  cityId: 'a-town',
  regionId: 'a-region',
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [10, 0],
          [10.01, 0],
          [10.01, 0.01],
          [10, 0.01],
          [10, 0],
        ],
      ],
    ],
  },
  timeZone: 'Etc/UTC',
  holidayCalendarId: 'a-calendar',
  graphMarginMeters: 0,
  languages: ['en'],
};

/** One street of a thousandth of a degree — 111.195 m — from west to east. */
const oneStreet: StreetExtractSource = {
  identityOf: () => Promise.resolve('one street'),
  streetsOf: (asked) =>
    Promise.resolve(
      asked.cityId === city.cityId
        ? {
            nodes: [
              { id: 1, latitude: 0.005, longitude: 10.004 },
              { id: 2, latitude: 0.005, longitude: 10.005 },
            ],
            ways: [{ id: 9, nodeIds: [1, 2], tags: { highway: 'footway' } }],
          }
        : { nodes: [], ways: [] },
    ),
};

const request = {
  city,
  travelMode: 'foot',
  places: [
    { placeId: 'west', location: { latitude: 0.005, longitude: 10.004 } },
    { placeId: 'east', location: { latitude: 0.005, longitude: 10.005 } },
    // Half a degree away: no street of the town is anywhere near.
    { placeId: 'b-far', location: { latitude: 0.5, longitude: 10.5 } },
    { placeId: 'a-far', location: { latitude: -0.5, longitude: 10.5 } },
  ],
  cutOffSeconds: 600,
} as const;

async function builderWith(settings?: unknown): Promise<{
  readonly builder: CityNetworkBuilder;
  readonly files: InMemoryObjectStore;
}> {
  const files = new InMemoryObjectStore();
  const module = await Test.createTestingModule({
    providers: [
      { provide: OBJECT_STORE, useValue: files },
      { provide: STREET_EXTRACT_SOURCE, useValue: oneStreet },
      ...(settings === undefined
        ? []
        : [{ provide: PEDESTRIAN_NETWORK_SETTINGS, useValue: settings }]),
      PedestrianNetworkBuilder,
      { provide: CITY_NETWORK_BUILDER, useExisting: PedestrianNetworkBuilder },
    ],
  }).compile();

  return { builder: module.get<CityNetworkBuilder>(CITY_NETWORK_BUILDER), files };
}

async function secondsFromWestToEast(
  files: InMemoryObjectStore,
  built: Awaited<ReturnType<CityNetworkBuilder['buildNetwork']>>,
): Promise<number | null> {
  if (built.outcome !== 'built') throw new Error(`Not built: ${built.outcome}.`);
  const stored = await files.get(built.matrix);
  if (stored === null) throw new Error('The store holds no matrix.');
  return storedSeconds(readMatrix(stored.content, 'foot'), 0, 1, false);
}

describe('the builder of a pedestrian network, bound in a module', () => {
  it('builds with the settings it starts with when a module provides none', async () => {
    const { builder, files } = await builderWith();
    const built = await builder.buildNetwork(request);

    // 111.195 m at 1.25 m/s are 88.956 s, and a time is rounded up.
    expect(await secondsFromWestToEast(files, built)).toBe(89);
  });

  it('builds with the settings a module provides', async () => {
    const { builder, files } = await builderWith({
      walkingMillimetersPerSecond: 1000,
      snapLimitMeters: 250,
    });
    const built = await builder.buildNetwork(request);

    expect(await secondsFromWestToEast(files, built)).toBe(112);
  });

  it('lists the Places that reach nothing by identifier, in ascending order', async () => {
    const { builder } = await builderWith();
    const built = await builder.buildNetwork(request);

    expect(built).toMatchObject({ outcome: 'built', unreachablePlaceIds: ['a-far', 'b-far'] });
  });

  it('asks for the streets of the city it builds', async () => {
    const { builder } = await builderWith();
    const elsewhere = await builder.buildNetwork({
      ...request,
      city: { ...city, cityId: 'another-town' },
    });

    expect(elsewhere).toMatchObject({
      outcome: 'built',
      unreachablePlaceIds: ['a-far', 'b-far', 'east', 'west'],
    });
  });

  it.each(['bicycle', 'car'] as const)(
    'answers "mode not built" for %s and writes nothing',
    async (travelMode) => {
      const { builder, files } = await builderWith();

      expect(await builder.buildNetwork({ ...request, travelMode })).toEqual({
        outcome: 'mode-not-built',
        travelMode,
      });
      expect(files.writes).toBe(0);
    },
  );
});
