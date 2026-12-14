import type { City } from '@promenade/contracts';

import type {
  StreetExtract,
  StreetExtractSource,
  StreetNode,
  StreetWay,
} from '../city-build/graph/street-extract.ts';
import {
  type ExtractDatabase,
  type ExtractDatabaseSettings,
  type ExtractRow,
  sqlText,
  withExtractDatabase,
} from './extract-database.ts';
import type { SourceSnapshots } from './source-snapshots.ts';

/** The role a city records the extract of its country in (`places.city_input`). */
export const EXTRACT_ROLE = 'extract';

/**
 * The streets of a city read with DuckDB from the extract the city records as
 * its input (S1.1-10; ADR-0031, point 16): the street extract of the build of
 * a network, in place of a file made by hand.
 *
 * A city that records no extract — the fixed town, built from the files
 * beside the code — gets its streets from the source it falls back on, the
 * file the configuration names.
 */
export class ExtractStreets implements StreetExtractSource {
  constructor(
    private readonly snapshots: Pick<SourceSnapshots, 'cityInputs' | 'localFile'>,
    private readonly fallback: StreetExtractSource,
    private readonly database: () => Promise<ExtractDatabaseSettings>,
  ) {}

  async identityOf(city: City): Promise<string> {
    const extract = (await this.snapshots.cityInputs(city.cityId)).find(
      (input) => input.role === EXTRACT_ROLE,
    );
    if (extract === undefined) return this.fallback.identityOf(city);
    return `extract ${extract.snapshot.snapshotId} ${extract.snapshot.kept?.sha256 ?? ''}`;
  }

  async streetsOf(city: City): Promise<StreetExtract> {
    const extract = (await this.snapshots.cityInputs(city.cityId)).find(
      (input) => input.role === EXTRACT_ROLE,
    );
    if (extract === undefined) return this.fallback.streetsOf(city);

    const path = await this.snapshots.localFile(extract.snapshot);
    return withExtractDatabase(await this.database(), (database) =>
      streetsFromExtract(database, path, city),
    );
  }
}

const METERS_PER_DEGREE = 111_320;
/** More than the margin, so that the box holds the whole area the build cuts, wherever it is measured. */
const BOX_SLACK = 1.2;
const BOX_SLACK_METERS = 200;

/** The box around the boundary of a city and its margin, in degrees, a little wider than the cut. */
function boxOf(city: City): { west: number; south: number; east: number; north: number } {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const polygon of city.boundary.coordinates) {
    for (const ring of polygon) {
      for (const [longitude, latitude] of ring) {
        west = Math.min(west, longitude);
        east = Math.max(east, longitude);
        south = Math.min(south, latitude);
        north = Math.max(north, latitude);
      }
    }
  }
  const meters = city.graphMarginMeters * BOX_SLACK + BOX_SLACK_METERS;
  const latitude = meters / METERS_PER_DEGREE;
  const farthest = Math.min(89, Math.max(Math.abs(south), Math.abs(north)) + latitude);
  const longitude = meters / (METERS_PER_DEGREE * Math.cos((farthest * Math.PI) / 180));
  return {
    west: west - longitude,
    east: east + longitude,
    south: south - latitude,
    north: north + latitude,
  };
}

function idOf(value: ExtractRow[string] | undefined): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new RangeError(
      `An identifier of the map is a whole number, not ${JSON.stringify(value)}.`,
    );
  }
  return id;
}

/** Seven decimals of a degree, as the map keeps them. */
function degrees(value: ExtractRow[string] | undefined): number {
  return Math.round(Number(value) * 10_000_000) / 10_000_000;
}

/**
 * The streets around a city in the extract at the path: every way with a
 * `highway` tag that has a node in the box of the city's boundary and margin,
 * with every node of the box such a way passes through. What lies outside
 * the area the build cuts is cut away by the build; a way that leaves the box
 * names nodes the extract does not give, which the build passes over.
 */
export async function streetsFromExtract(
  database: ExtractDatabase,
  extractPath: string,
  city: City,
): Promise<StreetExtract> {
  const extract = `ST_ReadOSM(${sqlText(extractPath)})`;
  const box = boxOf(city);

  await database.run(`CREATE OR REPLACE TEMP TABLE street_box_node AS
    SELECT id, lat, lon FROM ${extract}
    WHERE kind = 'node' AND lon BETWEEN ${box.west} AND ${box.east}
      AND lat BETWEEN ${box.south} AND ${box.north}`);
  await database.run(`CREATE OR REPLACE TEMP TABLE street_way AS
    WITH highway AS (SELECT id, tags, refs FROM ${extract} WHERE kind = 'way' AND tags['highway'] IS NOT NULL),
         hit AS (
           SELECT DISTINCT h.id FROM (SELECT id, unnest(refs) AS node_id FROM highway) h
           SEMI JOIN street_box_node n ON n.id = h.node_id)
    SELECT id, tags, refs FROM highway WHERE id IN (SELECT id FROM hit)`);

  const wayRows = await database.rows(
    `SELECT id::VARCHAR AS id, tags, refs::VARCHAR[] AS refs FROM street_way ORDER BY id`,
  );
  const nodeRows = await database.rows(`SELECT n.id::VARCHAR AS id, n.lat, n.lon
    FROM street_box_node n
    WHERE n.id IN (SELECT unnest(refs) FROM street_way)
    ORDER BY n.id`);

  const nodes: StreetNode[] = nodeRows.map((row) => ({
    id: idOf(row['id']),
    latitude: degrees(row['lat']),
    longitude: degrees(row['lon']),
  }));
  const ways: StreetWay[] = wayRows.map((row) => {
    const tags: Record<string, string> = {};
    const listed = row['tags'];
    if (Array.isArray(listed)) {
      for (const entry of listed) {
        if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
          const { key, value } = entry;
          if (typeof key === 'string' && typeof value === 'string') tags[key] = value;
        }
      }
    }
    const refs = row['refs'];
    return {
      id: idOf(row['id']),
      nodeIds: Array.isArray(refs) ? refs.map((ref) => idOf(ref)) : [],
      tags,
    };
  });
  return { nodes, ways };
}
