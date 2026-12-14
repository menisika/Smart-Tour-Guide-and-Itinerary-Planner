import type { CityBlob, GeoPoint } from '@promenade/contracts';
import { degreesE7, distanceMeters, writeNodeCoordinates } from '@promenade/geo';
import {
  buildGraph,
  computeSparseMatrix,
  type GraphEdge,
  writeGraph,
  writeMatrix,
} from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import type { ObjectStore } from '../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import type { CityNetworkBuilder } from '../city-build/city-build.api.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { CityBuild, defaultCityBuildSettings, NoPublishedVersionError } from './city-build.ts';
import { cityMeasureLines, snapMeasures, summaryOf, sunHoursMeasures } from './city-measures.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { mapCutterDouble } from './testing/builders-double.ts';
import { inMemoryBase, inventedCity, rectangle } from './testing/in-memory-base.ts';
import { accessOf, placeOfBase, rulesWith } from './testing/places-of-base.ts';

/** A point of open sea; a metre north of it is a little under a hundred-thousandth of a degree. */
const origin: GeoPoint = { latitude: 0.15, longitude: 0.15 };
const METERS_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;

function north(of: GeoPoint, meters: number): GeoPoint {
  return { latitude: of.latitude + meters / METERS_PER_DEGREE, longitude: of.longitude };
}

/** A whole metre, as far as a coordinate kept to seven places can say. */
function asKept(point: GeoPoint): GeoPoint {
  return { latitude: degreesE7(point.latitude) / 1e7, longitude: degreesE7(point.longitude) / 1e7 };
}

/**
 * The files of a network as the real builder writes them, made by hand: each
 * Place at a node of its own, joined to a street node so many metres north of
 * it — or to nothing, for a distance of `null` — and the street nodes joined
 * in a line.
 */
function networkFiles(places: readonly { location: GeoPoint; joinedAt: number | null }[]) {
  const streets = places.map((place) => north(place.location, place.joinedAt ?? 1000));
  const points = [...streets, ...places.map((place) => place.location)];
  const edges: GraphEdge[] = [];
  const both = (from: number, to: number) => {
    edges.push(
      { from, to, deciseconds: 10, stairs: false },
      { from: to, to: from, deciseconds: 10, stairs: false },
    );
  };
  for (let street = 1; street < streets.length; street += 1) both(street - 1, street);
  places.forEach((place, index) => {
    if (place.joinedAt !== null) both(streets.length + index, index);
  });

  const graph = buildGraph({ travelMode: 'foot', nodeCount: points.length, edges });
  const placeNode = places.map((_, index) => streets.length + index);
  return {
    graph,
    nodes: {
      nodeCount: points.length,
      latitudeE7: Int32Array.from(points, (point) => degreesE7(point.latitude)),
      longitudeE7: Int32Array.from(points, (point) => degreesE7(point.longitude)),
    },
    placeNode,
    matrix: computeSparseMatrix(graph, placeNode, 2700),
  };
}

describe('the summary of distances', () => {
  it('is by the nearest rank, to a tenth of a metre', () => {
    expect(summaryOf([5, 1, 4, 2, 3, 10, 9, 8, 7, 6.04])).toEqual({
      places: 10,
      median: 5,
      p90: 9,
      p95: 10,
      p99: 10,
      max: 10,
    });
  });

  it('is nothing for no distance', () => {
    expect(summaryOf([])).toBeNull();
  });
});

describe('how far the Places stand from the streets they are joined to', () => {
  const at = (meters: number): GeoPoint => north(origin, meters * 100);
  const places = [
    { placeId: '1', location: at(0), joinedAt: 8 },
    { placeId: '2', location: at(1), joinedAt: 30 },
    { placeId: '3', location: at(2), joinedAt: 120 },
    { placeId: '4', location: at(3), joinedAt: null },
    { placeId: '10', location: at(4), joinedAt: 60 },
  ];
  const files = networkFiles(places);
  const measured = snapMeasures({
    travelMode: 'foot',
    placeIds: places.map((place) => place.placeId),
    territories: new Set(['3']),
    graph: files.graph,
    nodes: files.nodes,
    placeNode: files.placeNode,
  });

  it('is the straight distance to the street node a Place is joined to', () => {
    expect(measured.farthest.map((one) => [one.placeId, Math.round(one.meters)])).toEqual([
      ['3', 120],
      ['10', 60],
      ['2', 30],
      ['1', 8],
    ]);
    expect(measured.farthest[0]?.territory).toBe(true);
    expect(measured.farthest[1]?.territory).toBe(false);
  });

  it('names the Places joined to no street, and counts the rest by band', () => {
    expect(measured.places).toBe(5);
    expect(measured.offTheStreets).toEqual(['4']);
    expect(measured.bands).toEqual([
      { upToMeters: 10, places: 1 },
      { upToMeters: 25, places: 0 },
      { upToMeters: 50, places: 1 },
      { upToMeters: 100, places: 1 },
      { upToMeters: 250, places: 1 },
      { upToMeters: null, places: 0 },
    ]);
  });

  it('summarises the Territories apart from the other Places', () => {
    expect(measured.all?.places).toBe(4);
    expect(measured.all?.max).toBeCloseTo(120, 0);
    expect(measured.territories).toMatchObject({ places: 1 });
    expect(measured.territories?.median).toBeCloseTo(120, 0);
    expect(measured.others).toMatchObject({ places: 3 });
    expect(measured.others?.median).toBeCloseTo(30, 0);
  });

  it('refuses a matrix that numbers other Places than the version holds', () => {
    expect(() =>
      snapMeasures({
        travelMode: 'foot',
        placeIds: ['1'],
        territories: new Set(),
        graph: files.graph,
        nodes: files.nodes,
        placeNode: files.placeNode,
      }),
    ).toThrow(RangeError);
  });
});

describe('how many opening hours follow the sun', () => {
  const sunny = rulesWith({ openingHours: 'Mo-Su sunrise-sunset', hoursConfidence: 'known' });
  const dusk = rulesWith({ openingHours: 'Mo-Fr 10:00-dusk', hoursConfidence: 'known' });
  const plain = rulesWith({ openingHours: 'Mo-Su 10:00-18:00', hoursConfidence: 'known' });
  const noHours = rulesWith({ price: { amountMinor: 300, currency: 'XTS' } });

  const measured = sunHoursMeasures({
    places: [
      { placeId: '1', accessRules: sunny },
      { placeId: '2', accessRules: plain },
      { placeId: '3', accessRules: null },
      { placeId: '4', accessRules: dusk },
      { placeId: '5', accessRules: noHours },
      { placeId: '10', accessRules: sunny },
    ],
    access: new Map([
      ['1', accessOf('1', [sunny])],
      ['2', accessOf('2', [plain])],
      // A Place that states nothing, in a park that closes at sunset.
      ['3', accessOf('3', [null, sunny])],
      ['4', accessOf('4', [dusk])],
      ['5', accessOf('5', [noHours, plain])],
      ['10', accessOf('10', [sunny])],
    ]),
    inVersion: new Set(['1', '2', '3', '5', '10']),
  });

  it('counts the Places whose own hours name sunrise, sunset, dawn or dusk', () => {
    expect(measured.withOwnHours).toBe(4);
    expect(measured.followTheSun).toBe(3);
    expect(measured.followTheSunInVersion).toBe(2);
  });

  it('counts the Places of the version bound by such hours, their own or a Territory’s', () => {
    expect(measured.boundBySunInVersion).toBe(3);
  });

  it('lists some of them with their hours, by Place identifier', () => {
    expect(measured.examples).toEqual([
      { placeId: '1', openingHours: 'Mo-Su sunrise-sunset' },
      { placeId: '4', openingHours: 'Mo-Fr 10:00-dusk' },
      { placeId: '10', openingHours: 'Mo-Su sunrise-sunset' },
    ]);
  });
});

/** Writes a network in the formats of the real builder: each Place joined 10 m, 20 m, … north of it. */
function realFormatNetworks(files: ObjectStore): CityNetworkBuilder {
  const stored = async (content: Uint8Array, extension: string): Promise<CityBlob> => {
    const put = await files.put({
      bucket: 'private',
      prefix: 'city-versions/network',
      content,
      mediaType: 'application/octet-stream',
      extension,
    });
    return {
      bucket: put.bucket,
      key: put.key,
      sha256: put.sha256,
      size: put.size,
      mediaType: 'application/octet-stream',
    };
  };

  return {
    inputKeyOf: (request) => Promise.resolve(`network ${request.places.length}`),
    async buildNetwork(request) {
      if (request.travelMode !== 'foot') {
        return { outcome: 'mode-not-built', travelMode: request.travelMode };
      }
      const network = networkFiles(
        request.places.map((place, index) => ({
          location: place.location,
          joinedAt: (index + 1) * 10,
        })),
      );
      return {
        outcome: 'built',
        graph: await stored(writeGraph(network.graph), 'pgr'),
        nodes: await stored(writeNodeCoordinates(network.nodes), 'pgn'),
        matrix: await stored(writeMatrix(network.matrix), 'pmx'),
        unreachablePlaceIds: [],
      };
    },
  };
}

describe('the measures of a published city', () => {
  async function published() {
    const town = inMemoryBase();
    const files = new InMemoryObjectStore();
    const build = new CityBuild(
      town.base,
      town.territories,
      town.hours,
      town.unitOfWork,
      town.register,
      new CityVersionBlobs(files),
      realFormatNetworks(files),
      mapCutterDouble(files),
      defaultCityBuildSettings,
      new FixedPopularity(),
      new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
    );
    const sunny = rulesWith({ openingHours: 'sunrise-sunset', hoursConfidence: 'known' });

    town.putCity(inventedCity('city-a'));
    for (const one of [
      placeOfBase('1', {
        kindId: 'nature',
        location: asKept(origin),
        boundary: rectangle(0.149, 0.149, 0.151, 0.151),
        accessRules: sunny,
      }),
      placeOfBase('2', { location: asKept(north(origin, 300)), parentTerritoryId: '1' }),
      placeOfBase('3', { location: asKept(north(origin, 600)), hidden: true, accessRules: sunny }),
      placeOfBase('4', { location: asKept(north(origin, 900)) }),
    ]) {
      town.putPlace(one.place);
    }
    await build.buildCity({ cityId: 'city-a', firstDay: '2031-01-06', now: new Date() });
    return build;
  }

  it('are read from the version as it was published, and from the base', async () => {
    const build = await published();
    const measures = await build.measureCity('city-a');
    const [foot] = measures.snapping;

    expect(measures.cityId).toBe('city-a');
    expect(measures.snapping.map((one) => one.travelMode)).toEqual(['foot']);
    // The hidden Place is not in the version: three Places, joined 10, 20 and 30 m off.
    expect(foot?.places).toBe(3);
    expect(
      foot?.farthest.map((one) => [one.placeId, Math.round(one.meters), one.territory]),
    ).toEqual([
      ['4', 30, false],
      ['2', 20, false],
      ['1', 10, true],
    ]);
    expect(measures.sunHours).toMatchObject({
      withOwnHours: 2,
      followTheSun: 2,
      followTheSunInVersion: 1,
      // The Territory itself, and the Place inside it.
      boundBySunInVersion: 2,
    });
  });

  it('print as lines to record for S1.2-05', async () => {
    const build = await published();
    const lines = cityMeasureLines(await build.measureCity('city-a'));

    expect(lines[0]).toMatch(/^City "city-a", version [0-9a-f]{64}$/);
    expect(lines[1]).toBe('Snapping (foot): 3 Places, 0 joined to no street');
    expect(lines.join('\n')).toContain('Territories: 1 joined, median 10 m');
    expect(lines.join('\n')).toContain('Hours of the sun: 2 of 2 Places');
  });

  it('are refused for a city with no published version', async () => {
    const build = await published();

    await expect(build.measureCity('city-b')).rejects.toBeInstanceOf(NoPublishedVersionError);
  });

  it('measure the straight distance, which the coordinates kept give', () => {
    const from = asKept(origin);
    const to = asKept(north(origin, 10));

    expect(distanceMeters(from, to)).toBeCloseTo(10, 1);
  });
});
