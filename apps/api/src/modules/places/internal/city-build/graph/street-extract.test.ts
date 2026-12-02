import { join } from 'node:path';

import type { City } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { StreetExtractError, streetExtractOf, type StreetExtractSource } from './street-extract.ts';
import { StreetExtractFile } from './street-extract-file.ts';

function problemsOf(read: () => unknown): readonly string[] {
  try {
    read();
  } catch (error) {
    if (error instanceof StreetExtractError) return error.problems;
    throw error;
  }
  return [];
}

describe('a street extract in the OpenStreetMap JSON format', () => {
  it('gives its nodes and its ways', () => {
    const extract = streetExtractOf(
      {
        version: 0.6,
        generator: 'a test',
        elements: [
          { type: 'node', id: 5, lat: 1.5, lon: -2.25 },
          { type: 'node', id: 6, lat: 1.6, lon: -2.2, tags: { highway: 'crossing' } },
          { type: 'way', id: 70, nodes: [5, 6], tags: { highway: 'footway', name: 'A path' } },
          { type: 'way', id: 71, nodes: [6, 5] },
        ],
      },
      'a test',
    );

    expect(extract).toEqual({
      nodes: [
        { id: 5, latitude: 1.5, longitude: -2.25 },
        { id: 6, latitude: 1.6, longitude: -2.2 },
      ],
      ways: [
        { id: 70, nodeIds: [5, 6], tags: { highway: 'footway', name: 'A path' } },
        { id: 71, nodeIds: [6, 5], tags: {} },
      ],
    });
  });

  it('passes over relations and over what the map says besides', () => {
    const extract = streetExtractOf(
      {
        elements: [
          {
            type: 'node',
            id: 5,
            lat: 1.5,
            lon: -2.25,
            timestamp: '2026-01-01T00:00:00Z',
            version: 3,
            changeset: 9,
          },
          { type: 'relation', id: 9, members: [{ type: 'way', ref: 70, role: 'outer' }] },
          { type: 'area', id: 10 },
        ],
      },
      'a test',
    );

    expect(extract).toEqual({ nodes: [{ id: 5, latitude: 1.5, longitude: -2.25 }], ways: [] });
  });

  it('names every problem of an extract at once', () => {
    const problems = problemsOf(() =>
      streetExtractOf(
        {
          elements: [
            { type: 'node', id: 5, lat: 91, lon: 0 },
            { type: 'node', id: 6, lat: 0 },
            { type: 'way', id: 70, nodes: [5, 'six'] },
            { type: 'way', id: 0.5, nodes: [] },
          ],
        },
        'a test',
      ),
    );

    expect(problems).toHaveLength(4);
    expect(problems[0]).toMatch(/^element 0 \(node\), lat: /);
    expect(problems[1]).toMatch(/^element 1 \(node\), lon: /);
    expect(problems[2]).toMatch(/^element 2 \(way\), nodes\.1: /);
    expect(problems[3]).toMatch(/^element 3 \(way\), id: /);
  });

  it('refuses a node that is there twice', () => {
    expect(
      problemsOf(() =>
        streetExtractOf(
          {
            elements: [
              { type: 'node', id: 5, lat: 1, lon: 2 },
              { type: 'node', id: 5, lat: 3, lon: 4 },
            ],
          },
          'a test',
        ),
      ),
    ).toEqual(['element 1 (node): node 5 is there twice']);
  });

  it('refuses what is no document of the format', () => {
    expect(problemsOf(() => streetExtractOf([], 'a test'))).toHaveLength(1);
    expect(problemsOf(() => streetExtractOf({ elements: [5] }, 'a test'))).toHaveLength(1);
    expect(() => streetExtractOf({}, 'the name of the extract')).toThrow(
      /The street extract the name of the extract cannot be read/,
    );
  });
});

describe('a street extract in a file', () => {
  const fixturesDir = join(import.meta.dirname, '../../../../../../fixtures');
  const city: City = {
    cityId: 'any',
    regionId: 'any',
    boundary: { type: 'MultiPolygon', coordinates: [] },
    timeZone: 'Etc/UTC',
    holidayCalendarId: 'any',
    graphMarginMeters: 0,
    languages: ['en'],
  };
  const fileAt = (path: string): StreetExtractSource =>
    new StreetExtractFile(join(fixturesDir, path));

  it('is read whichever city is asked for', async () => {
    const file = fileAt('small-fixed-city/streets/streets.osm.json');
    const extract = await file.streetsOf(city);

    expect(extract.nodes.length).toBeGreaterThan(50);
    expect(extract.ways.length).toBeGreaterThan(20);
  });

  it('says that the file is missing', async () => {
    const file = fileAt('no-such-town/streets.osm.json');

    await expect(file.streetsOf(city)).rejects.toThrow(/the file is missing/);
  });

  it('says that the file is not JSON', async () => {
    const file = fileAt('small-fixed-city/README.md');

    await expect(file.streetsOf(city)).rejects.toThrow(/not JSON/);
  });
});
