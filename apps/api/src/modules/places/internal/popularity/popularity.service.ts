import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { CityVersionPopularity } from '@promenade/contracts';

import type { PopularityRecord } from '../sources/source-records.ts';
import { SOURCE_RUNS, type SourceRuns } from '../sources/source-runs.ts';
import { composePopularity, type CompositeSource } from './composite.ts';
import { STARTING_POPULARITY_CONFIG } from './popularity-config.ts';
import { POPULARITY_PLACES, type PopularityPlaces } from './popularity-places.ts';
import {
  POPULARITY_SOURCES,
  type PopularityPlace,
  type PopularitySource,
  sharedOfOneRun,
  type SourceReading,
} from './popularity-source.ts';
import {
  POPULARITY_STORE,
  type PopularityRunRecord,
  type PopularityStore,
  type RunSource,
  tookPart,
} from './popularity-store.ts';
import type {
  CityPopularity,
  PopularityApi,
  PopularityRunReport,
  PopularitySourceOutcome,
} from './popularity.api.ts';
import {
  POPULARITY_RECORDINGS,
  type PopularityRecordingsReader,
  recordedSources,
  UnusableRecordingError,
} from './recorded-sources.ts';

/** What a run takes from its surroundings, so that a test can fix it. */
export interface PopularityRuntime {
  now(): Date;
  newRunId(): string;
}

export const POPULARITY_RUNTIME = Symbol('PopularityRuntime');

const systemRuntime: PopularityRuntime = {
  now: () => new Date(),
  newRunId: () => randomUUID(),
};

/** Nothing could be composed: every Source switched on failed, and none had observations to keep. */
export class PopularityUnavailableError extends Error {
  constructor(
    readonly cityId: string,
    readonly failures: readonly string[],
  ) {
    super(
      `No Source of popularity could be read for "${cityId}", and none has observations to keep: ${failures.join('; ')}`,
    );
    this.name = 'PopularityUnavailableError';
  }
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Where a Source that keeps no file read its records: the base itself — the
 * tags of the map it holds — or, in a replay, the recordings beside a seed.
 */
const PLACES_BASE_ADDRESS = 'derived:places-base';
const RECORDINGS_ADDRESS = 'derived:recorded-popularity';

/**
 * `PopularityApi` (ADR-0015, point 7): observes the Sources the configuration
 * in force switches on, keeps every observation, composes the value of every
 * Place of the city and keeps it with the part of each Source.
 *
 * Every Source is observed on the connector framework of the Sources
 * (S1.3-03; `sources/source-runs.ts`): what it says of the Places of the city
 * becomes records, each with its Source, its licence and the snapshot it was
 * read from, kept as one snapshot per run, and the run leaves one line in the
 * ledger, the city its area.
 *
 * A Source that fails leaves the observations of its last reading in force
 * (`NFR-11`): the run names it `kept`, with the reason, and so does its line
 * of the ledger. When every Source fails and none has anything to keep, no
 * run is written and the values of the last run stay what `valuesOfCity`
 * answers.
 */
@Injectable()
export class PopularityService implements PopularityApi {
  private readonly logger = new Logger('popularity');
  private readonly runtime: PopularityRuntime;

  constructor(
    @Inject(POPULARITY_STORE) private readonly store: PopularityStore,
    @Inject(POPULARITY_PLACES) private readonly base: PopularityPlaces,
    @Inject(POPULARITY_SOURCES) private readonly sources: readonly PopularitySource[],
    @Optional() @Inject(POPULARITY_RUNTIME) runtime?: PopularityRuntime,
    @Optional()
    @Inject(POPULARITY_RECORDINGS)
    private readonly recordings?: PopularityRecordingsReader,
    @Optional() @Inject(SOURCE_RUNS) private readonly runs?: SourceRuns,
  ) {
    this.runtime = runtime ?? systemRuntime;
    const ids = sources.map((source) => source.sourceId);
    if (new Set(ids).size !== ids.length) {
      throw new Error(`Two connectors of popularity share an identifier: ${ids.join(', ')}.`);
    }
  }

  refreshCity(cityId: string): Promise<PopularityRunReport> {
    return this.run(cityId, () => this.sources, PLACES_BASE_ADDRESS);
  }

  async replayCity(cityId: string, seedDir: string): Promise<PopularityRunReport> {
    if (this.recordings === undefined) {
      throw new UnusableRecordingError('this service was given no reader of recordings.');
    }
    const recordings = await this.recordings.read(seedDir);
    if (recordings.recordings.length === 0) {
      throw new UnusableRecordingError(`nothing is recorded beside the seed in ${seedDir}.`);
    }
    return this.run(
      cityId,
      (places) => recordedSources(this.sources, recordings, places),
      RECORDINGS_ADDRESS,
    );
  }

  /**
   * One run of the composite over the Places of the city, with the Sources
   * `sourcesOf` gives for them: the connectors, or their recordings.
   */
  private async run(
    cityId: string,
    sourcesOf: (places: readonly PopularityPlace[]) => readonly PopularitySource[],
    unkeptAddress: string,
  ): Promise<PopularityRunReport> {
    const startedAt = this.runtime.now();
    const config = await this.store.ensureConfig(STARTING_POPULARITY_CONFIG);
    const [places, cityNames, last] = await Promise.all([
      this.base.placesOf(cityId),
      this.base.namesOf(cityId),
      this.store.lastRun(cityId),
    ]);
    const sources = sourcesOf(places);
    const day = startedAt.toISOString().slice(0, 10);
    const shared = sharedOfOneRun();

    const outcomes: RunSource[] = [];
    for (const source of [...sources].sort((a, b) => byText(a.sourceId, b.sourceId))) {
      const setting = config.settings.sources[source.sourceId];
      const identity = {
        sourceId: source.sourceId,
        family: source.family,
        licence: source.licence,
      };
      if (setting?.on !== true) {
        outcomes.push({
          ...identity,
          state: 'off',
          period: null,
          snapshotId: null,
          found: 0,
          absent: 0,
          failure: null,
        });
        continue;
      }

      let reading: SourceReading;
      try {
        reading = await this.observed(source, cityId, day, unkeptAddress, () =>
          source.observe({
            cityId,
            cityNames,
            places,
            options: setting.options,
            day,
            shared,
          }),
        );
        await this.store.saveObservations({
          cityId,
          sourceId: source.sourceId,
          licence: source.licence,
          period: reading.period,
          snapshotId: reading.snapshot?.snapshotId ?? null,
          observations: reading.observations,
        });
      } catch (error) {
        const failure = error instanceof Error ? error.message : String(error);
        this.logger.warn(`popularity.source-failed source=${source.sourceId}: ${failure}`);
        const before = last?.sources.find((one) => one.sourceId === source.sourceId);
        outcomes.push({
          ...identity,
          state: 'kept',
          period: before !== undefined && tookPart(before) ? before.period : null,
          snapshotId: before !== undefined && tookPart(before) ? before.snapshotId : null,
          found: before?.found ?? 0,
          absent: before?.absent ?? 0,
          failure,
        });
        continue;
      }

      outcomes.push({
        ...identity,
        state: 'fresh',
        period: reading.period,
        snapshotId: reading.snapshot?.snapshotId ?? null,
        found: reading.observations.filter((one) => one.found).length,
        absent: reading.observations.filter((one) => !one.found).length,
        failure: null,
      });
    }

    const on = outcomes.filter((one) => one.state !== 'off');
    if (on.length > 0 && !on.some(tookPart)) {
      throw new PopularityUnavailableError(
        cityId,
        on.map((one) => `${one.sourceId}: ${one.failure ?? 'nothing observed'}`),
      );
    }

    const composite: CompositeSource[] = [];
    for (const outcome of outcomes.filter(tookPart)) {
      composite.push({
        sourceId: outcome.sourceId,
        family: outcome.family,
        observations: await this.store.observationsOf(
          cityId,
          outcome.sourceId,
          outcome.licence,
          outcome.period ?? '',
        ),
      });
    }
    const values = composePopularity({ places, sources: composite, settings: config.settings });

    // Runs are ordered by when they finished: a run never finishes before the last one did.
    const now = this.runtime.now();
    const finishedAt =
      last !== null && now.getTime() <= last.finishedAt.getTime()
        ? new Date(last.finishedAt.getTime() + 1)
        : now;
    const run: PopularityRunRecord = {
      runId: this.runtime.newRunId(),
      cityId,
      configId: config.configId,
      sources: outcomes,
      restricted: outcomes.some((one) => tookPart(one) && one.licence === 'restricted'),
      startedAt,
      finishedAt,
    };
    await this.store.saveRun(run, values);

    return {
      runId: run.runId,
      cityId,
      configId: config.configId,
      sources: outcomes.map((one): PopularitySourceOutcome => ({
        sourceId: one.sourceId,
        state: one.state,
        found: one.found,
        absent: one.absent,
        failure: one.failure,
      })),
      placeCount: values.length,
    };
  }

  /**
   * A reading of a Source, run on the framework of the Sources when the module
   * has it: the observations kept as records in a snapshot of their own, and
   * one line in the ledger. A run that fails there — the Source, or the
   * object store the records are kept in — fails here, as the Source would.
   */
  private async observed(
    source: PopularitySource,
    cityId: string,
    day: string,
    unkeptAddress: string,
    observe: () => Promise<SourceReading>,
  ): Promise<SourceReading> {
    if (this.runs === undefined) return observe();
    let reading: SourceReading | undefined;
    const licence = { name: source.licenceName, class: source.licence };
    const outcome = await this.runs.record<PopularityRecord>(
      { sourceId: source.sourceId, licence, areaId: cityId },
      async () => {
        reading = await observe();
        const read = reading;
        const records = read.observations.map((observation): PopularityRecord => ({
          type: 'popularity-observation',
          sourceId: source.sourceId,
          recordId: `place/${observation.placeId}`,
          licence,
          retrieval: {
            address: read.snapshot?.address ?? unkeptAddress,
            snapshotId: read.snapshot?.snapshotId ?? null,
            upstreamDate: read.snapshot?.upstreamDate ?? null,
            revision: null,
            retrievedOn: day,
          },
          placeId: observation.placeId,
          period: read.period,
          found: observation.found,
          value: observation.value,
          record: observation.record,
          match: observation.match,
          matchScore: observation.matchScore,
        }));
        return {
          records,
          fullCopies: read.snapshot === null ? [] : [read.snapshot],
          address: read.snapshot?.address ?? unkeptAddress,
          upstreamDate: read.snapshot?.upstreamDate ?? null,
        };
      },
    );
    if (outcome.state === 'failed' || reading === undefined) {
      throw new Error(outcome.state === 'failed' ? outcome.failure : 'the Source gave nothing');
    }
    return reading;
  }

  async valuesOfCity(cityId: string): Promise<CityPopularity | null> {
    const run = await this.store.lastRun(cityId);
    if (run === null) return null;
    const values = await this.store.valuesOfRun(run.runId);
    const provenance: CityVersionPopularity = {
      configId: run.configId,
      sources: run.sources
        .filter(tookPart)
        .map((one) => ({
          sourceId: one.sourceId,
          licence: one.licence,
          snapshotId: one.snapshotId,
        }))
        .sort((a, b) => byText(a.sourceId, b.sourceId)),
      restricted: run.restricted,
    };
    return {
      provenance,
      values: new Map(values.map((one) => [one.placeId, one.value])),
      known: new Set(values.filter((one) => one.known).map((one) => one.placeId)),
    };
  }
}
