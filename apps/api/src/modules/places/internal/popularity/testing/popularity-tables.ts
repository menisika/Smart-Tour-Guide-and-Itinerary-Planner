import { type Database, sql } from '../../../../../platform/database/index.ts';

/**
 * What the tests of the store against a real database do to its tables: empty
 * the tables of popularity between two tests, and record a snapshot an
 * observation may name — a file read where it is, so that no object is
 * needed.
 */
export async function clearPopularity(database: Database): Promise<void> {
  // In the order of their references; a module deletes rows, it does not truncate.
  await database.query(sql`delete from places.place_popularity`);
  await database.query(sql`delete from places.popularity_run`);
  await database.query(sql`delete from places.popularity_observation`);
  await database.query(sql`delete from places.restricted_popularity_observation`);
  await database.query(sql`delete from places.popularity_config`);
}

export async function recordSnapshotRow(
  database: Database,
  snapshotId: string,
  sourceId: string,
): Promise<void> {
  await database.query(sql`
    insert into places.source_snapshot (snapshot_id, source_id, address, upstream_date)
    values (${snapshotId}, ${sourceId}, ${`https://files.invalid/${sourceId}`}, date '2031-01-06')
    on conflict (snapshot_id) do nothing
  `);
}
