import { Inject, Injectable } from '@nestjs/common';
import {
  type CityListing,
  cityListingSchema,
  type CityVersionManifest,
  cityVersionManifestSchema,
} from '@promenade/contracts';

import { z } from 'zod';

import { Database, sql, type Transaction } from '../../../../platform/database/index.ts';

/** The keys of what the parts of a version were made from, by part. */
const partKeysSchema = z.record(z.string(), z.string());

/** The manifest names a city the base does not hold: a version is published for a city of the base. */
export class VersionOfUnknownCityError extends Error {
  constructor(readonly cityId: string) {
    super(`No version is published for "${cityId}": the base holds no such city.`);
    this.name = 'VersionOfUnknownCityError';
  }
}

interface ListingRow {
  city_id: string;
  region_id: string;
  time_zone: string;
  languages: string[];
  boundary: unknown;
  version_id: string | null;
  names: unknown;
  areas: unknown;
}

/**
 * Which versions of which cities exist, and which one of each city is the
 * published one (ADR-0010, point 4).
 *
 * Two tables. `places.city_version` holds every version ever built, by city
 * and identifier, with its manifest: a row is written once and never
 * changed, so a Route planned on an old version can name it for good
 * (`NFR-2`). `places.published_city_version` holds one row per city — the
 * version planning must read now — and is the only thing publishing moves.
 * Building the inputs of an earlier version again therefore publishes that
 * version again, under the identifier it always had.
 */
@Injectable()
export class CityVersionRegister {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Makes the version the published one of its city, in the caller's unit of
   * work. Answers `already-published` when it was that already: publishing
   * twice changes nothing the second time.
   */
  async publish(
    tx: Transaction,
    manifest: CityVersionManifest,
    partKeys: Readonly<Record<string, string>> | null = null,
  ): Promise<'published' | 'already-published'> {
    const given = cityVersionManifestSchema.parse(manifest);

    // The city is held until the unit of work ends, so that two builds of one
    // city publish one after the other; and a city that is not there is told
    // apart before a foreign key would abort the transaction.
    const known = await tx.query(sql`
      select city_id from places.city where city_id = ${given.cityId} for no key update
    `);
    if (known.rowCount === 0) throw new VersionOfUnknownCityError(given.cityId);

    // A version is written once. What its parts were made from is kept beside
    // it when it was not, and a version the retention removed and that is
    // built again is kept again: its files were written again by its build.
    await tx.query(sql`
      insert into places.city_version as version (city_id, version_id, manifest, part_keys)
      values (${given.cityId}, ${given.versionId}, ${JSON.stringify(given)}::jsonb,
              ${partKeys === null ? null : JSON.stringify(partKeys)}::jsonb)
      on conflict (city_id, version_id) do update
         set part_keys = coalesce(version.part_keys, excluded.part_keys),
             removed_at = null
       where version.part_keys is null or version.removed_at is not null
    `);

    const moved = await tx.query(sql`
      insert into places.published_city_version as published (city_id, version_id)
      values (${given.cityId}, ${given.versionId})
      on conflict (city_id) do update
         set version_id = excluded.version_id,
             published_at = now()
       where published.version_id <> excluded.version_id
    `);

    return moved.rowCount === 0 ? 'already-published' : 'published';
  }

  /**
   * The published version of the city with the keys of what its parts were
   * made from, or `null` when it has none: what a build that follows it may
   * reuse (S1.3-07).
   */
  async publishedVersion(cityId: string): Promise<{
    readonly manifest: CityVersionManifest;
    readonly partKeys: Readonly<Record<string, string>> | null;
  } | null> {
    const found = await this.database.query<{ manifest: unknown; part_keys: unknown }>(sql`
      select version.manifest, version.part_keys
        from places.published_city_version published
        join places.city_version version
          on version.city_id = published.city_id
         and version.version_id = published.version_id
       where published.city_id = ${cityId}
    `);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      manifest: cityVersionManifestSchema.parse(row.manifest),
      partKeys: partKeysSchema.nullable().parse(row.part_keys),
    };
  }

  /** The manifest of the published version of the city, or `null` when it has none. */
  async publishedManifest(cityId: string): Promise<CityVersionManifest | null> {
    const found = await this.database.query<{ manifest: unknown }>(sql`
      select version.manifest
        from places.published_city_version published
        join places.city_version version
          on version.city_id = published.city_id
         and version.version_id = published.version_id
       where published.city_id = ${cityId}
    `);
    const [row] = found.rows;

    return row === undefined ? null : cityVersionManifestSchema.parse(row.manifest);
  }

  /**
   * The manifest of one version of the city, published now or earlier;
   * `null` when there is none, or when the retention of versions removed it.
   */
  async manifestOfVersion(cityId: string, versionId: string): Promise<CityVersionManifest | null> {
    const found = await this.database.query<{ manifest: unknown }>(sql`
      select manifest
        from places.city_version
       where city_id = ${cityId}
         and version_id = ${versionId}
         and removed_at is null
    `);
    const [row] = found.rows;

    return row === undefined ? null : cityVersionManifestSchema.parse(row.manifest);
  }

  /** Whether the base holds a city with this identifier. */
  async knowsCity(cityId: string): Promise<boolean> {
    const found = await this.database.query(sql`
      select city_id from places.city where city_id = ${cityId}
    `);

    return found.rowCount > 0;
  }

  /**
   * The cities of the base as a client reads them: each with its names, the
   * areas that belong to it with theirs, and its published version, if it has
   * one. In ascending order of city, the areas of a city in ascending order of
   * area, the names of each in ascending order of language.
   */
  async listCities(): Promise<readonly CityListing[]> {
    const found = await this.database.query<ListingRow>(sql`
      select city.city_id,
             city.region_id,
             city.time_zone,
             city.languages,
             ST_AsGeoJSON(city.boundary, 15)::jsonb as boundary,
             published.version_id,
             (select coalesce(
                       jsonb_agg(
                         jsonb_build_object('locale', named.locale, 'name', named.name)
                         order by named.locale),
                       '[]'::jsonb)
                from places.city_name named
               where named.city_id = city.city_id) as names,
             (select coalesce(
                       jsonb_agg(
                         jsonb_build_object(
                           'areaId', area.area_id,
                           'names', (select coalesce(
                                              jsonb_agg(
                                                jsonb_build_object(
                                                  'locale', named.locale, 'name', named.name)
                                                order by named.locale),
                                              '[]'::jsonb)
                                       from places.area_name named
                                      where named.area_id = area.area_id),
                           'boundary', ST_AsGeoJSON(area.boundary, 15)::jsonb)
                         order by area.area_id),
                       '[]'::jsonb)
                from places.area area
               where area.city_id = city.city_id) as areas
        from places.city city
        left join places.published_city_version published on published.city_id = city.city_id
       order by city.city_id
    `);

    return found.rows.map((row) =>
      cityListingSchema.parse({
        cityId: row.city_id,
        names: row.names,
        regionId: row.region_id,
        timeZone: row.time_zone,
        languages: row.languages,
        boundary: row.boundary,
        versionId: row.version_id,
        areas: row.areas,
      }),
    );
  }
}
