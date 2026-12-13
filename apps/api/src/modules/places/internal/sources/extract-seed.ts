import type { Boundary, GeoPoint } from '@promenade/contracts';

import type { SeedDocument, SeedPlace } from '../seed-format.ts';
import type { CityFile } from './city-file.ts';
import { type ExtractDatabase, type ExtractRow, sqlText } from './extract-database.ts';
import {
  accessRulesOf,
  classify,
  ENTRANCE_BARRIERS,
  ENTRANCE_DISTANCE_METERS,
  experienceOf,
  isTerritory,
  isWorkingNotableBuilding,
  keptTags,
  localizedNamesOf,
  MINIMUM_AREA_SQUARE_METERS,
  namesOf,
  type Tags,
  typicalVisitSecondsOf,
} from './extract-rules.ts';
import { LIFECYCLE_KEY_PATTERN } from './lifecycle.ts';
import { repeatedKeys } from './repeats.ts';

/**
 * The seed of a city read from the map extract of its country (S1.1-10;
 * ADR-0031, point 16): the city with its boundary and names, its areas, its
 * Places and Territories with their names per language, tags and hours, and
 * the Entrances of its Territories — in the format of the fixed town's seed
 * (`seed-format.ts`), as one document.
 *
 * It is a function of the extract and of the city's file: the same two give
 * the same document, so the seed kept under its hash is the same snapshot and
 * a version built from it the same version. Every list is in the order of
 * the map's identifiers, and coordinates are kept to seven decimals, as the
 * map keeps them.
 */

/** What a reading found besides the seed, for whoever started it to print. */
export interface ExtractSeedReport {
  /** How many Places of each kind, by kind. */
  readonly placesByKind: Readonly<Record<string, number>>;
  readonly territories: number;
  readonly entrances: number;
  readonly areas: number;
  /** Objects a rule took for a Place that have no name in any language of the city: no Place. */
  readonly unnamed: number;
  /** Buildings notable by a Wikidata item alone that serve as offices, schools, shops, homes: no sight. */
  readonly workingBuildings: number;
  /** Objects that repeat another Place of their kind nearby, by its Wikidata item or its name: no Place. */
  readonly repeats: number;
  /** Places whose name on the spot differs from the name of every language, each of which has one. */
  readonly localNamesLost: number;
}

/** The extract holds no relation for the city's boundary, or one that encloses nothing. */
export class CityBoundaryNotInExtractError extends Error {
  constructor(
    readonly cityId: string,
    readonly relation: number,
    problem: string,
  ) {
    super(
      `The boundary of "${cityId}" is the relation ${relation} of the map, and the extract ${problem}.`,
    );
    this.name = 'CityBoundaryNotInExtractError';
  }
}

/** Seven decimals of a degree, about a centimetre: what the map itself keeps. */
function degrees(value: number): number {
  return Math.round(value * 10_000_000) / 10_000_000;
}

export function tagsOf(value: ExtractRow[string] | undefined): Tags {
  if (!Array.isArray(value)) return {};
  const tags: Record<string, string> = {};
  for (const entry of value) {
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      const { key, value: tag } = entry;
      if (typeof key === 'string' && typeof tag === 'string') tags[key] = tag;
    }
  }
  return tags;
}

export function numberOf(value: ExtractRow[string] | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function textOf(value: ExtractRow[string] | undefined): string {
  if (typeof value !== 'string')
    throw new TypeError(`Expected a text from DuckDB, got ${JSON.stringify(value)}.`);
  return value;
}

type Position = [number, number];

/** A boundary from the GeoJSON DuckDB writes, with its coordinates kept to seven decimals. */
export function boundaryOf(geoJson: ExtractRow[string]): Boundary | null {
  if (typeof geoJson !== 'string') return null;
  const parsed = JSON.parse(geoJson) as { type?: string; coordinates?: unknown };
  if (parsed.type !== 'MultiPolygon' || !Array.isArray(parsed.coordinates)) return null;
  const polygons = (parsed.coordinates as number[][][][])
    .map((polygon) =>
      polygon
        .map((ring) => ring.map(([x, y]): Position => [degrees(x ?? 0), degrees(y ?? 0)]))
        .filter((ring) => ring.length >= 4),
    )
    .filter((polygon) => polygon.length > 0);
  return polygons.length === 0 ? null : { type: 'MultiPolygon', coordinates: polygons };
}

export function pointOf(row: ExtractRow): GeoPoint {
  return {
    latitude: degrees(numberOf(row['lat']) ?? 0),
    longitude: degrees(numberOf(row['lon']) ?? 0),
  };
}

/** The EPSG code of the UTM zone a longitude lies in: metres for "near the boundary", wherever the city is. */
export function utmZoneOf(longitude: number, latitude: number): string {
  const zone = Math.min(60, Math.floor((longitude + 180) / 6) + 1);
  return `EPSG:${latitude >= 0 ? 326 : 327}${String(zone).padStart(2, '0')}`;
}

/** How far around the city objects are read, so that a way that leaves the city a little stays whole. */
const BOX_MARGIN_METERS = 1000;
const METERS_PER_DEGREE = 111_320;

function quoted(values: readonly string[]): string {
  return values.map(sqlText).join(', ');
}

/**
 * The tags that can make an object a Place, as SQL over `tags`: wider than
 * the rules of `extract-rules.ts`, which decide on what it keeps — a kind
 * written under a lifecycle prefix included, for the map connector to read
 * as a signal (`lifecycle.ts`).
 */
function placeFilter(embankmentWords: readonly string[]): string {
  const embankment =
    embankmentWords.length === 0
      ? 'false'
      : `(tags['highway'] IS NOT NULL AND (${embankmentWords
          .map((word) => `contains(lower(coalesce(tags['name'], '')), ${sqlText(word)})`)
          .join(' OR ')}))`;
  return `(tags['tourism'] IS NOT NULL OR tags['amenity'] IS NOT NULL OR tags['leisure'] IS NOT NULL
      OR tags['historic'] IS NOT NULL
      OR len(list_filter(map_keys(tags), lambda key: regexp_matches(key, ${sqlText(LIFECYCLE_KEY_PATTERN)}))) > 0
      OR tags['boundary'] IN ('protected_area', 'national_park')
      OR tags['natural'] IN ('beach', 'water')
      OR (tags['building'] IS NOT NULL AND (tags['wikidata'] IS NOT NULL OR tags['heritage'] IS NOT NULL))
      OR ${embankment})`;
}

/** Reads the extract into the tables the seed is made from. */
async function readCity(
  database: ExtractDatabase,
  extractPath: string,
  city: CityFile,
): Promise<void> {
  const extract = `ST_ReadOSM(${sqlText(extractPath)})`;
  const relation = city.boundaryRelation;

  // The boundary: the relation, its ways and their nodes, joined into a polygon.
  await database.run(`CREATE OR REPLACE TEMP TABLE city_relation AS
    SELECT id, tags, refs, ref_types FROM ${extract} WHERE kind = 'relation' AND id = ${relation}`);
  const found = await database.rows('SELECT count(*)::INTEGER AS n FROM city_relation');
  if (found[0]?.['n'] !== 1) {
    throw new CityBoundaryNotInExtractError(city.cityId, relation, 'holds no such relation');
  }
  await database.run(`CREATE OR REPLACE TEMP TABLE city_way AS
    WITH member AS (SELECT unnest(refs) AS ref, unnest(ref_types)::VARCHAR AS type FROM city_relation)
    SELECT id, refs FROM ${extract}
    WHERE kind = 'way' AND id IN (SELECT ref FROM member WHERE type = 'way')`);
  await database.run(`CREATE OR REPLACE TEMP TABLE city_node AS
    SELECT id, lat, lon FROM ${extract}
    WHERE kind = 'node' AND id IN (SELECT unnest(refs) FROM city_way)`);
  await database.run(`CREATE OR REPLACE TEMP TABLE area_bounds AS
    WITH point AS (
           SELECT id, generate_subscripts(refs, 1) AS position, unnest(refs) AS node_id FROM city_way),
         line AS (
           SELECT p.id, ST_MakeLine(list(ST_Point(n.lon, n.lat) ORDER BY p.position)) AS line
           FROM point p JOIN city_node n ON n.id = p.node_id GROUP BY p.id)
    SELECT ST_BuildArea(ST_Collect(list(line ORDER BY id))) AS geom FROM line`);
  const bounds = await boundsBox(database);
  if (bounds === null) {
    throw new CityBoundaryNotInExtractError(
      city.cityId,
      relation,
      'does not close it into an area',
    );
  }
  await readObjects(database, extract, bounds, city.embankmentWords);
}

/** The box of the table `area_bounds`, or `null` when it encloses nothing. */
async function boundsBox(
  database: ExtractDatabase,
): Promise<{ west: number; south: number; east: number; north: number } | null> {
  const [box] = await database.rows(`SELECT ST_XMin(geom) AS west, ST_YMin(geom) AS south,
    ST_XMax(geom) AS east, ST_YMax(geom) AS north, ST_IsEmpty(geom) AS empty FROM area_bounds`);
  const west = numberOf(box?.['west'] ?? null);
  const south = numberOf(box?.['south'] ?? null);
  const east = numberOf(box?.['east'] ?? null);
  const north = numberOf(box?.['north'] ?? null);
  if (
    box?.['empty'] !== false ||
    west === null ||
    south === null ||
    east === null ||
    north === null
  ) {
    return null;
  }
  return { west, south, east, north };
}

/**
 * Reads into the table `candidate` every object of the extract that may be a
 * Place and has a point inside `area_bounds`, with its shape: the nodes of a
 * box a little wider than the bounds, the ways with a node in it, and the
 * relations of areas with a way in it.
 */
async function readObjects(
  database: ExtractDatabase,
  extract: string,
  bounds: {
    readonly west: number;
    readonly south: number;
    readonly east: number;
    readonly north: number;
  },
  embankmentWords: readonly string[],
): Promise<void> {
  const { west, south, east, north } = bounds;
  const marginLatitude = BOX_MARGIN_METERS / METERS_PER_DEGREE;
  const marginLongitude =
    BOX_MARGIN_METERS /
    (METERS_PER_DEGREE * Math.max(0.01, Math.cos((((south + north) / 2) * Math.PI) / 180)));

  // Every node of the box around the city, every way with a node in it, and
  // every relation of areas with a way in it.
  await database.run(`CREATE OR REPLACE TEMP TABLE node AS
    SELECT id, lat, lon, tags FROM ${extract}
    WHERE kind = 'node'
      AND lon BETWEEN ${west - marginLongitude} AND ${east + marginLongitude}
      AND lat BETWEEN ${south - marginLatitude} AND ${north + marginLatitude}`);
  await database.run(`CREATE OR REPLACE TEMP TABLE way AS
    WITH hit AS (
           SELECT DISTINCT w.id
           FROM (SELECT id, unnest(refs) AS node_id FROM ${extract} WHERE kind = 'way') w
           SEMI JOIN node n ON n.id = w.node_id)
    SELECT id, tags, refs FROM ${extract} WHERE kind = 'way' AND id IN (SELECT id FROM hit)`);
  await database.run(`CREATE OR REPLACE TEMP TABLE relation AS
    WITH every AS MATERIALIZED (
           SELECT id, tags, refs, ref_types FROM ${extract}
           WHERE kind = 'relation' AND tags['type'] IN ('multipolygon', 'boundary')),
         member AS (SELECT id, unnest(refs) AS ref, unnest(ref_types)::VARCHAR AS type FROM every),
         hit AS (SELECT DISTINCT id FROM member WHERE type = 'way' AND ref IN (SELECT id FROM way))
    SELECT every.* FROM every SEMI JOIN hit USING (id)`);

  // The shapes: a line per way, an area per relation whose ways are all there.
  await database.run(`CREATE OR REPLACE TEMP TABLE way_line AS
    WITH point AS (SELECT id, generate_subscripts(refs, 1) AS position, unnest(refs) AS node_id FROM way)
    SELECT p.id, ST_MakeLine(list(ST_Point(n.lon, n.lat) ORDER BY p.position)) AS line, count(*) AS points
    FROM point p JOIN node n ON n.id = p.node_id
    GROUP BY p.id HAVING count(*) >= 2`);
  await database.run(`CREATE OR REPLACE TEMP TABLE relation_area AS
    WITH member AS (SELECT id, unnest(refs) AS ref, unnest(ref_types)::VARCHAR AS type FROM relation),
         built AS (
           SELECT m.id, count(*) AS ways, count(l.id) AS found,
                  ST_BuildArea(ST_Collect(list(l.line ORDER BY m.ref) FILTER (WHERE l.line IS NOT NULL))) AS geom
           FROM member m LEFT JOIN way_line l ON l.id = m.ref
           WHERE m.type = 'way'
           GROUP BY m.id)
    SELECT id, geom FROM built WHERE ways = found AND geom IS NOT NULL AND NOT ST_IsEmpty(geom)`);

  // The objects that may be Places, each with a point that lies on it, inside the bounds.
  const filter = placeFilter(embankmentWords);
  await database.run(`CREATE OR REPLACE TEMP TABLE candidate AS
    WITH way_shape AS (
           SELECT w.id, w.tags, l.line,
                  CASE WHEN w.refs[1] = w.refs[len(w.refs)] AND len(w.refs) >= 4 AND l.points = len(w.refs)
                         AND coalesce(w.tags['area'], '') <> 'no' AND w.tags['highway'] IS NULL
                         AND w.tags['barrier'] IS NULL
                       THEN ST_CollectionExtract(ST_MakeValid(ST_MakePolygon(l.line)), 3) END AS area
           FROM (SELECT * FROM way WHERE ${filter}) w JOIN way_line l ON l.id = w.id),
         every AS (
           SELECT 'node' AS osm_type, id AS osm_id, tags, NULL::GEOMETRY AS area, NULL::GEOMETRY AS line,
                  ST_Point(lon, lat) AS point
           FROM node WHERE tags IS NOT NULL AND ${filter}
           UNION ALL
           SELECT 'way', id, tags, area, line,
                  CASE WHEN area IS NOT NULL AND NOT ST_IsEmpty(area) THEN ST_PointOnSurface(area)
                       ELSE ST_LineInterpolatePoint(line, 0.5) END
           FROM way_shape
           UNION ALL
           SELECT 'relation', r.id, r.tags, ST_CollectionExtract(a.geom, 3), NULL, ST_PointOnSurface(a.geom)
           FROM (SELECT * FROM relation WHERE ${filter}) r JOIN relation_area a ON a.id = r.id)
    SELECT e.osm_type, e.osm_id, e.tags, e.area, e.line, e.point,
           CASE WHEN e.area IS NOT NULL AND NOT ST_IsEmpty(e.area) THEN ST_Area_Spheroid(e.area) END AS area_m2,
           CASE WHEN e.line IS NOT NULL THEN ST_Length_Spheroid(e.line) END AS length_m
    FROM every e, area_bounds c
    WHERE e.point IS NOT NULL AND NOT ST_IsEmpty(e.point) AND ST_Contains(c.geom, e.point)`);
}

const BOUNDARY_JSON = (column: string): string =>
  `ST_AsGeoJSON(ST_Multi(ST_CollectionExtract(ST_ReducePrecision(${column}, 0.0000001), 3)))`;

/**
 * Reads the seed of the city from the extract at the path. The database is
 * the caller's; the tables this leaves in it are temporary.
 */
export async function seedFromExtract(
  database: ExtractDatabase,
  extractPath: string,
  city: CityFile,
): Promise<{ readonly seed: SeedDocument; readonly report: ExtractSeedReport }> {
  await readCity(database, extractPath, city);

  const [cityRow] = await database.rows(`SELECT ${BOUNDARY_JSON('c.geom')} AS boundary,
      ST_X(ST_Centroid(c.geom)) AS lon, ST_Y(ST_Centroid(c.geom)) AS lat, r.tags
    FROM area_bounds c, city_relation r`);
  const cityBoundary = boundaryOf(cityRow?.['boundary'] ?? null);
  if (cityRow === undefined || cityBoundary === null) {
    throw new CityBoundaryNotInExtractError(
      city.cityId,
      city.boundaryRelation,
      'does not close it into an area',
    );
  }
  const utm = utmZoneOf(numberOf(cityRow['lon']) ?? 0, numberOf(cityRow['lat']) ?? 0);

  const candidates = await candidateRows(database);
  const gates = await gateRows(database, utm);

  const areaRows = await database.rows(
    `SELECT r.id::VARCHAR AS osm_id, r.tags, ${BOUNDARY_JSON('a.geom')} AS boundary
     FROM relation r JOIN relation_area a ON a.id = r.id, area_bounds c
     WHERE r.tags['boundary'] = 'administrative' AND r.tags['admin_level'] = ?
       AND r.id <> ${city.boundaryRelation}
       AND ST_Contains(c.geom, ST_PointOnSurface(a.geom))
     ORDER BY r.id`,
    [city.areas.adminLevel],
  );

  return assembleSeed(city, {
    boundary: cityBoundary,
    tags: tagsOf(cityRow['tags'] ?? null),
    candidates,
    gates,
    areas: areaRows,
  });
}

/**
 * Reads the objects of the extract at the path that may be Places and lie
 * inside a boundary — an area of the map Source (`map/map-connector.ts`) —
 * with the gates near the edge of the large grounds among them. The database
 * is the caller's; the tables this leaves in it are temporary.
 */
export async function objectsInArea(
  database: ExtractDatabase,
  extractPath: string,
  boundary: Boundary,
  embankmentWords: readonly string[],
): Promise<{ readonly candidates: readonly ExtractRow[]; readonly gates: readonly ExtractRow[] }> {
  const extract = `ST_ReadOSM(${sqlText(extractPath)})`;
  await database.run(
    `CREATE OR REPLACE TEMP TABLE area_bounds AS
    SELECT ST_GeomFromGeoJSON(?) AS geom`,
    [JSON.stringify(boundary)],
  );
  const bounds = await boundsBox(database);
  if (bounds === null) return { candidates: [], gates: [] };
  await readObjects(database, extract, bounds, embankmentWords);
  const [middle] = await database.rows(
    'SELECT ST_X(ST_Centroid(geom)) AS lon, ST_Y(ST_Centroid(geom)) AS lat FROM area_bounds',
  );
  const utm = utmZoneOf(
    numberOf(middle?.['lon'] ?? null) ?? 0,
    numberOf(middle?.['lat'] ?? null) ?? 0,
  );
  return { candidates: await candidateRows(database), gates: await gateRows(database, utm) };
}

/** The objects read into `candidate`, in the order of the map, with the boundary of a large ground. */
function candidateRows(database: ExtractDatabase): Promise<readonly ExtractRow[]> {
  return database.rows(`SELECT osm_type, osm_id::VARCHAR AS osm_id, tags,
      ST_X(point) AS lon, ST_Y(point) AS lat, area_m2, length_m,
      CASE WHEN area_m2 >= ${MINIMUM_AREA_SQUARE_METERS} THEN ${BOUNDARY_JSON('area')} END AS boundary
    FROM candidate ORDER BY osm_type, osm_id`);
}

/**
 * The marked entrances and gates near the edge of each large ground of
 * `candidate`, measured in metres in the UTM zone `utm`.
 */
function gateRows(database: ExtractDatabase, utm: string): Promise<readonly ExtractRow[]> {
  return database.rows(
    `WITH gate AS (
           SELECT id, lon, lat, ST_Transform(ST_Point(lon, lat), 'EPSG:4326', ${sqlText(utm)}) AS point
           FROM node
           WHERE tags['entrance'] IS NOT NULL OR tags['barrier'] IN (${quoted(ENTRANCE_BARRIERS)})),
         ground AS (
           SELECT osm_type, osm_id, area,
                  ST_Transform(ST_Boundary(area), 'EPSG:4326', ${sqlText(utm)}) AS edge
           FROM candidate WHERE area_m2 >= ${MINIMUM_AREA_SQUARE_METERS})
     SELECT g.osm_type, g.osm_id::VARCHAR AS osm_id, gate.lon, gate.lat
     FROM ground g JOIN gate
       ON gate.lon BETWEEN ST_XMin(g.area) - 0.001 AND ST_XMax(g.area) + 0.001
      AND gate.lat BETWEEN ST_YMin(g.area) - 0.001 AND ST_YMax(g.area) + 0.001
      AND ST_DWithin(g.edge, gate.point, ${ENTRANCE_DISTANCE_METERS})
     ORDER BY g.osm_type, g.osm_id, gate.id`,
  );
}

/** What was read from the extract, before the rules made a seed of it. */
interface ReadCity {
  readonly boundary: Boundary;
  readonly tags: Tags;
  readonly candidates: readonly ExtractRow[];
  readonly gates: readonly ExtractRow[];
  readonly areas: readonly ExtractRow[];
}

function assembleSeed(
  city: CityFile,
  read: ReadCity,
): { readonly seed: SeedDocument; readonly report: ExtractSeedReport } {
  const places: SeedPlace[] = [];
  const placesByKind: Record<string, number> = {};
  let unnamed = 0;
  let workingBuildings = 0;
  let localNamesLost = 0;

  // An embankment is one street drawn as many ways: one Place per name, the longest way.
  const embankments = new Map<string, { readonly row: ExtractRow; readonly length: number }>();
  const kept: {
    readonly row: ExtractRow;
    readonly tags: Tags;
    readonly kindId: string;
    readonly rule: string;
  }[] = [];
  for (const row of read.candidates) {
    const tags = tagsOf(row['tags'] ?? null);
    const classified = classify(tags, numberOf(row['area_m2'] ?? null), city.embankmentWords);
    if (classified === null) {
      if (isWorkingNotableBuilding(tags)) workingBuildings += 1;
      continue;
    }
    if (classified.rule === 'embankment') {
      const name = tags['name'] ?? '';
      const length = numberOf(row['length_m'] ?? null) ?? 0;
      const longest = embankments.get(name);
      if (longest === undefined || length > longest.length) embankments.set(name, { row, length });
      continue;
    }
    kept.push({ row, tags, ...classified });
  }
  for (const { row } of embankments.values()) {
    kept.push({ row, tags: tagsOf(row['tags'] ?? null), kindId: 'nature', rule: 'embankment' });
  }
  kept.sort((a, b) => compareObjects(a.row, b.row));

  const named = kept.flatMap((object) => {
    const { names, localNameLost } = namesOf(object.tags, city.languages);
    if (names.length === 0) {
      unnamed += 1;
      return [];
    }
    const boundary = isTerritory(object.tags, numberOf(object.row['area_m2'] ?? null))
      ? boundaryOf(object.row['boundary'] ?? null)
      : null;
    return [{ ...object, names, localNameLost, key: keyOf(object.row), boundary }];
  });
  const repeated = repeatedKeys(
    named.map(({ row, tags, kindId, names, key, boundary }) => ({
      key,
      kindId,
      wikidata: tags['wikidata'],
      names: names.map(({ name }) => name),
      location: pointOf(row),
      territory: boundary !== null,
    })),
  );

  const territoryKeys = new Set<string>();
  for (const { row, tags, kindId, rule, names, localNameLost, key, boundary } of named) {
    if (repeated.has(key)) continue;
    if (localNameLost) localNamesLost += 1;
    if (boundary !== null) territoryKeys.add(key);
    const experience = experienceOf(rule);

    places.push({
      key,
      kindId,
      ...(experience === undefined ? {} : { experience }),
      status: 'open',
      typicalVisitSeconds: typicalVisitSecondsOf(rule),
      manual: false,
      triggerRadiusMeters: null,
      hidden: false,
      curatorSelected: false,
      tags: keptTags(tags),
      themeScores: [],
      location: pointOf(row),
      boundary,
      names,
      accessRules: accessRulesOf(tags, city.currency),
      parking: [],
    });
    placesByKind[kindId] = (placesByKind[kindId] ?? 0) + 1;
  }

  const entrances: SeedDocument['entrances.json'][number][] = [];
  const seenEntrances = new Set<string>();
  for (const gate of read.gates) {
    const territory = keyOf(gate);
    if (!territoryKeys.has(territory)) continue;
    const location = pointOf(gate);
    const spot = `${territory} ${location.latitude} ${location.longitude}`;
    if (seenEntrances.has(spot)) continue;
    seenEntrances.add(spot);
    entrances.push({ territory, location });
  }

  const opened = new Set(city.areas.openedToCurator);
  const areas = read.areas.flatMap((row): SeedDocument['areas.json'][number][] => {
    const boundary = boundaryOf(row['boundary'] ?? null);
    if (boundary === null) return [];
    const relation = textOf(row['osm_id'] ?? null);
    return [
      {
        areaId: `${city.cityId}-area-${relation}`,
        regionId: city.regionId,
        cityId: city.cityId,
        boundary,
        openedToCurator: opened.has(Number(relation)),
        names: localizedNamesOf(tagsOf(row['tags'] ?? null), city.languages),
      },
    ];
  });

  const seed: SeedDocument = {
    'regions.json': city.regions,
    'holiday-calendars.json': [
      {
        holidayCalendarId: city.holidayCalendar.holidayCalendarId,
        days: city.holidayCalendar.days,
      },
    ],
    'cities.json': [
      {
        cityId: city.cityId,
        regionId: city.regionId,
        boundary: read.boundary,
        timeZone: city.timeZone,
        holidayCalendarId: city.holidayCalendar.holidayCalendarId,
        graphMarginMeters: city.graphMarginMeters,
        languages: city.languages,
        names: city.names ?? localizedNamesOf(read.tags, city.languages),
      },
    ],
    'areas.json': areas,
    'places.json': places,
    'entrances.json': entrances,
  };

  return {
    seed,
    report: {
      placesByKind,
      territories: territoryKeys.size,
      entrances: entrances.length,
      areas: areas.length,
      unnamed,
      workingBuildings,
      repeats: repeated.size,
      localNamesLost,
    },
  };
}

/** The key of a Place in the seed: the kind of object of the map and its identifier, `way-123`. */
export function keyOf(row: ExtractRow): string {
  return `${textOf(row['osm_type'] ?? null)}-${textOf(row['osm_id'] ?? null)}`;
}

/** In the order of the map: by kind of object, then by identifier as a number. */
export function compareObjects(a: ExtractRow, b: ExtractRow): number {
  const typeA = textOf(a['osm_type'] ?? null);
  const typeB = textOf(b['osm_type'] ?? null);
  if (typeA !== typeB) return typeA < typeB ? -1 : 1;
  const idA = BigInt(textOf(a['osm_id'] ?? null));
  const idB = BigInt(textOf(b['osm_id'] ?? null));
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}
