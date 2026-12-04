import { Inject, Injectable } from '@nestjs/common';
import type { LicenceClass } from '@promenade/contracts';

import {
  Database,
  sql,
  type Transaction,
  UnitOfWork,
} from '../../../../platform/database/index.ts';
import type { ComposedValue } from './composite.ts';
import { type PopularityConfig, popularitySettingsSchema } from './popularity-config.ts';
import type { ObservationMatch, PopularityObservation } from './popularity-source.ts';
import {
  type ObservationBatch,
  type PopularityRunRecord,
  type PopularityStore,
  runSourcesSchema,
  type StoredValue,
} from './popularity-store.ts';

interface ConfigRow {
  readonly config_id: string;
  readonly settings: unknown;
  readonly note: string;
}

interface ObservationRow {
  readonly place_id: string;
  readonly found: boolean;
  readonly value: number | null;
  readonly record: string | null;
  readonly match: ObservationMatch;
  readonly match_score: number | null;
}

interface RunRow {
  readonly run_id: string;
  readonly city_id: string;
  readonly config_id: string;
  readonly sources: unknown;
  readonly restricted: boolean;
  readonly started_at: Date;
  readonly finished_at: Date;
}

/** Columns of a batch of observations, for one statement that inserts them all. */
function columnsOf(observations: readonly PopularityObservation[]) {
  return {
    placeIds: observations.map((one) => one.placeId),
    found: observations.map((one) => one.found),
    values: observations.map((one) => one.value),
    records: observations.map((one) => one.record),
    matches: observations.map((one) => one.match),
    scores: observations.map((one) => one.matchScore),
  };
}

/** The store of popularity in the tables of the `places` schema. */
@Injectable()
export class SqlPopularityStore implements PopularityStore {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
  ) {}

  async configInForce(): Promise<PopularityConfig | null> {
    const found = await this.database.query<ConfigRow>(sql`
      select config_id, settings, note
        from places.popularity_config
       where in_force
    `);
    const [row] = found.rows;
    return row === undefined ? null : configOf(row);
  }

  async ensureConfig(starting: PopularityConfig): Promise<PopularityConfig> {
    const settings = JSON.stringify(popularitySettingsSchema.parse(starting.settings));
    const written = this.unitOfWork.run(async (tx) => {
      // The row is written once; it is put in force only when no row is.
      await tx.query(sql`
        insert into places.popularity_config (config_id, settings, in_force, note)
        values (${starting.configId}, ${settings}::jsonb, false, ${starting.note})
        on conflict (config_id) do nothing
      `);
      await tx.query(sql`
        update places.popularity_config
           set in_force = true
         where config_id = ${starting.configId}
           and not exists (select 1 from places.popularity_config held where held.in_force)
      `);
    });
    // Two runs starting together meet at the unique index of the row in force:
    // the second is refused and rolled back, and takes the row of the first.
    const failure = await written.then(
      () => null,
      (error: unknown) => error,
    );
    const inForce = await this.configInForce();
    if (inForce !== null) return inForce;
    if (failure instanceof Error) throw failure;
    throw new Error('No configuration of popularity is in force.', { cause: failure });
  }

  async adoptConfig(config: PopularityConfig): Promise<void> {
    const settings = JSON.stringify(popularitySettingsSchema.parse(config.settings));
    await this.unitOfWork.run(async (tx) => {
      await tx.query(sql`
        update places.popularity_config set in_force = false where in_force
      `);
      await tx.query(sql`
        insert into places.popularity_config (config_id, settings, in_force, note)
        values (${config.configId}, ${settings}::jsonb, true, ${config.note})
      `);
    });
  }

  async saveObservations(batch: ObservationBatch): Promise<void> {
    await this.unitOfWork.run(async (tx) => {
      if (batch.licence === 'restricted') await this.saveRestricted(tx, batch);
      else await this.saveOpen(tx, batch);
    });
  }

  private async saveOpen(tx: Transaction, batch: ObservationBatch): Promise<void> {
    await tx.query(sql`
      delete from places.popularity_observation observed
       using places.place place
       where observed.place_id = place.place_id
         and place.city_id = ${batch.cityId}
         and observed.source_id = ${batch.sourceId}
         and observed.period = ${batch.period}
    `);
    if (batch.observations.length === 0) return;
    const columns = columnsOf(batch.observations);
    await tx.query(sql`
      insert into places.popularity_observation
        (source_id, place_id, period, found, value, record, match, match_score, snapshot_id, licence_class)
      select ${batch.sourceId}, given.place_id, ${batch.period}, given.found, given.value,
             given.record, given.match, given.match_score, ${batch.snapshotId}, 'open'
        from unnest(${columns.placeIds}::bigint[], ${columns.found}::boolean[],
                    ${columns.values}::double precision[], ${columns.records}::text[],
                    ${columns.matches}::text[], ${columns.scores}::real[])
          as given (place_id, found, value, record, match, match_score)
    `);
  }

  private async saveRestricted(tx: Transaction, batch: ObservationBatch): Promise<void> {
    await tx.query(sql`
      delete from places.restricted_popularity_observation observed
       using places.place place
       where observed.place_id = place.place_id
         and place.city_id = ${batch.cityId}
         and observed.source_id = ${batch.sourceId}
         and observed.period = ${batch.period}
    `);
    if (batch.observations.length === 0) return;
    const columns = columnsOf(batch.observations);
    await tx.query(sql`
      insert into places.restricted_popularity_observation
        (source_id, place_id, period, found, value, record, match, match_score, snapshot_id, licence_class)
      select ${batch.sourceId}, given.place_id, ${batch.period}, given.found, given.value,
             given.record, given.match, given.match_score, ${batch.snapshotId}, 'restricted'
        from unnest(${columns.placeIds}::bigint[], ${columns.found}::boolean[],
                    ${columns.values}::double precision[], ${columns.records}::text[],
                    ${columns.matches}::text[], ${columns.scores}::real[])
          as given (place_id, found, value, record, match, match_score)
    `);
  }

  async observationsOf(
    cityId: string,
    sourceId: string,
    licence: LicenceClass,
    period: string,
  ): Promise<readonly PopularityObservation[]> {
    const found =
      licence === 'restricted'
        ? await this.database.query<ObservationRow>(sql`
            select observed.place_id::text as place_id, observed.found, observed.value,
                   observed.record, observed.match, observed.match_score
              from places.restricted_popularity_observation observed
              join places.place place on place.place_id = observed.place_id
             where place.city_id = ${cityId}
               and observed.source_id = ${sourceId}
               and observed.period = ${period}
             order by observed.place_id
          `)
        : await this.database.query<ObservationRow>(sql`
            select observed.place_id::text as place_id, observed.found, observed.value,
                   observed.record, observed.match, observed.match_score
              from places.popularity_observation observed
              join places.place place on place.place_id = observed.place_id
             where place.city_id = ${cityId}
               and observed.source_id = ${sourceId}
               and observed.period = ${period}
             order by observed.place_id
          `);
    return found.rows.map((row) => ({
      placeId: row.place_id,
      found: row.found,
      value: row.value,
      record: row.record,
      match: row.match,
      matchScore: row.match_score,
    }));
  }

  async removeRestrictedSource(sourceId: string): Promise<number> {
    return this.unitOfWork.run(async (tx) => {
      const removed = await tx.query(sql`
        delete from places.restricted_popularity_observation where source_id = ${sourceId}
      `);
      return removed.rowCount;
    });
  }

  async saveRun(run: PopularityRunRecord, values: readonly ComposedValue[]): Promise<void> {
    const sources = JSON.stringify(runSourcesSchema.parse(run.sources));
    await this.unitOfWork.run(async (tx) => {
      await tx.query(sql`
        insert into places.popularity_run
          (run_id, city_id, config_id, sources, restricted, started_at, finished_at)
        values (${run.runId}::uuid, ${run.cityId}, ${run.configId}, ${sources}::jsonb,
                ${run.restricted}, ${run.startedAt}, ${run.finishedAt})
      `);
      if (values.length === 0) return;
      await tx.query(sql`
        insert into places.place_popularity (run_id, place_id, value, attention, significance, parts)
        select ${run.runId}::uuid, given.place_id, given.value, given.attention,
               given.significance, given.parts
          from unnest(${values.map((one) => one.placeId)}::bigint[],
                      ${values.map((one) => one.value)}::integer[],
                      ${values.map((one) => one.attention)}::real[],
                      ${values.map((one) => one.significance)}::real[],
                      ${values.map((one) => JSON.stringify(one.parts))}::jsonb[])
            as given (place_id, value, attention, significance, parts)
      `);
    });
  }

  async lastRun(cityId: string): Promise<PopularityRunRecord | null> {
    const found = await this.database.query<RunRow>(sql`
      select run_id::text as run_id, city_id, config_id, sources, restricted, started_at, finished_at
        from places.popularity_run
       where city_id = ${cityId}
         and finished_at is not null
       order by finished_at desc, started_at desc
       limit 1
    `);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      runId: row.run_id,
      cityId: row.city_id,
      configId: row.config_id,
      sources: runSourcesSchema.parse(row.sources),
      restricted: row.restricted,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  async valuesOfRun(runId: string): Promise<readonly StoredValue[]> {
    // Known when some part took part in the value: `isKnown` of `composite.ts`, read from the parts kept.
    const found = await this.database.query<{
      place_id: string;
      value: number;
      known: boolean;
    }>(sql`
      select place_id::text as place_id, value,
             jsonb_path_exists(parts, '$[*] ? (@.counted == true)') as known
        from places.place_popularity
       where run_id = ${runId}::uuid
       order by place_id
    `);
    return found.rows.map((row) => ({ placeId: row.place_id, value: row.value, known: row.known }));
  }
}

function configOf(row: ConfigRow): PopularityConfig {
  return {
    configId: row.config_id,
    settings: popularitySettingsSchema.parse(row.settings),
    note: row.note,
  };
}
