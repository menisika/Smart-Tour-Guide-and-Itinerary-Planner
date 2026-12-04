/**
 * Where popularity is kept (ADR-0015, point 7): the configuration as
 * versioned rows, the observations of every Source with their provenance —
 * a restricted Source's apart from the open ones —, and each run of the
 * composite with the value of every Place and the part of each Source in it.
 *
 * `SqlPopularityStore` keeps it in the tables of migration
 * `20261203120200000_places_create-popularity.sql`; `InMemoryPopularityStore`
 * (`testing/`) keeps the same promises with nothing running. The promises
 * are one suite, `testing/popularity-store.suite.ts`.
 */
import { licenceClassSchema, type LicenceClass } from '@promenade/contracts';
import { z } from 'zod';

import type { ComposedValue } from './composite.ts';
import type { PopularityConfig } from './popularity-config.ts';
import type { PopularityObservation } from './popularity-source.ts';

/** How one Source took part in a run, as the run keeps it. */
export const runSourceSchema = z
  .strictObject({
    sourceId: z.string().min(1).max(64),
    family: z.enum(['attention', 'significance']),
    licence: licenceClassSchema,
    /**
     * `fresh` — observed in this run; `kept` — it failed, and the observations
     * of its last reading stay in force; `off` — the configuration switches
     * it off.
     */
    state: z.enum(['fresh', 'kept', 'off']),
    /** The period of the observations that took part; `null` when none did. */
    period: z.string().min(1).max(32).nullable(),
    snapshotId: z.string().min(1).max(128).nullable(),
    found: z.int().min(0),
    absent: z.int().min(0),
    /** Why it failed, for a Source that is `kept`. */
    failure: z.string().nullable(),
  })
  .readonly();
export type RunSource = z.infer<typeof runSourceSchema>;

export const runSourcesSchema = z.array(runSourceSchema).readonly();

/** Whether a Source's observations took part in the values of a run. */
export function tookPart(source: RunSource): boolean {
  return source.state !== 'off' && source.period !== null;
}

/** One composition of the values of a city. */
export interface PopularityRunRecord {
  readonly runId: string;
  readonly cityId: string;
  readonly configId: string;
  /** In ascending order of Source. */
  readonly sources: readonly RunSource[];
  /** Whether a restricted Source took part. */
  readonly restricted: boolean;
  readonly startedAt: Date;
  readonly finishedAt: Date;
}

/** The observations of one Source in one period, for the Places of one city. */
export interface ObservationBatch {
  readonly cityId: string;
  readonly sourceId: string;
  readonly licence: LicenceClass;
  readonly period: string;
  readonly snapshotId: string | null;
  readonly observations: readonly PopularityObservation[];
}

/** The value of a Place in a run, as it was stored. */
export interface StoredValue {
  readonly placeId: string;
  readonly value: number;
  /** Whether some Source took part in the value, as its parts say (`isKnown` of `composite.ts`). */
  readonly known: boolean;
}

export interface PopularityStore {
  /** The row of the configuration in force, or `null` when none is. */
  configInForce(): Promise<PopularityConfig | null>;

  /**
   * The row in force; when none is, writes `starting` as the row in force
   * first. Safe when two runs start together: one row ends up in force.
   */
  ensureConfig(starting: PopularityConfig): Promise<PopularityConfig>;

  /** Writes a new row and puts it in force in place of the one before. A row is never changed. */
  adoptConfig(config: PopularityConfig): Promise<void>;

  /**
   * Keeps what a Source observed of a city in a period, in place of what it
   * observed of that city in the same period before. A restricted Source's
   * observations go to their own table.
   */
  saveObservations(batch: ObservationBatch): Promise<void>;

  /** What a Source observed of the Places of a city in a period, in ascending order of Place. */
  observationsOf(
    cityId: string,
    sourceId: string,
    licence: LicenceClass,
    period: string,
  ): Promise<readonly PopularityObservation[]>;

  /** Deletes every observation of a restricted Source; answers how many there were. */
  removeRestrictedSource(sourceId: string): Promise<number>;

  /** Keeps a finished run with the value of every Place, all at once or nothing. */
  saveRun(run: PopularityRunRecord, values: readonly ComposedValue[]): Promise<void>;

  /** The last finished run of a city, or `null`. */
  lastRun(cityId: string): Promise<PopularityRunRecord | null>;

  /** The values of a run, in ascending order of Place. */
  valuesOfRun(runId: string): Promise<readonly StoredValue[]>;
}

export const POPULARITY_STORE = Symbol('PopularityStore');
