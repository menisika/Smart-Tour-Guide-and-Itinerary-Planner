import type { LicenceClass } from '@promenade/contracts';

import { type ComposedValue, isKnown } from '../composite.ts';
import { type PopularityConfig, popularitySettingsSchema } from '../popularity-config.ts';
import type { PopularityObservation } from '../popularity-source.ts';
import type {
  ObservationBatch,
  PopularityRunRecord,
  PopularityStore,
  StoredValue,
} from '../popularity-store.ts';

const byPlace = (a: { placeId: string }, b: { placeId: string }): number =>
  a.placeId.length - b.placeId.length ||
  (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0);

/**
 * `PopularityStore` in memory, for the tests of what uses it. It keeps the
 * promises of the store's suite; a test can make the next write fail.
 */
export class InMemoryPopularityStore implements PopularityStore {
  private readonly configs: PopularityConfig[] = [];
  private inForce: string | null = null;
  private readonly observations = new Map<string, readonly PopularityObservation[]>();
  private readonly runs: { run: PopularityRunRecord; values: StoredValue[] }[] = [];
  /** The writes that are to fail, in order: the next one of a kind fails and is removed. */
  readonly failNext = new Set<'observations' | 'run'>();

  configInForce(): Promise<PopularityConfig | null> {
    return Promise.resolve(this.configs.find((one) => one.configId === this.inForce) ?? null);
  }

  async ensureConfig(starting: PopularityConfig): Promise<PopularityConfig> {
    if (this.inForce === null) {
      if (!this.configs.some((one) => one.configId === starting.configId)) {
        this.configs.push(this.checked(starting));
      }
      this.inForce = starting.configId;
    }
    const config = await this.configInForce();
    if (config === null) throw new Error('No configuration of popularity is in force.');
    return config;
  }

  adoptConfig(config: PopularityConfig): Promise<void> {
    if (this.configs.some((one) => one.configId === config.configId)) {
      return Promise.reject(new Error(`The configuration "${config.configId}" exists already.`));
    }
    this.configs.push(this.checked(config));
    this.inForce = config.configId;
    return Promise.resolve();
  }

  saveObservations(batch: ObservationBatch): Promise<void> {
    if (this.failNext.delete('observations')) {
      return Promise.reject(new Error('The store refused the observations.'));
    }
    this.observations.set(
      keyOf(batch.cityId, batch.sourceId, batch.licence, batch.period),
      [...batch.observations].sort(byPlace),
    );
    return Promise.resolve();
  }

  observationsOf(
    cityId: string,
    sourceId: string,
    licence: LicenceClass,
    period: string,
  ): Promise<readonly PopularityObservation[]> {
    return Promise.resolve(this.observations.get(keyOf(cityId, sourceId, licence, period)) ?? []);
  }

  removeRestrictedSource(sourceId: string): Promise<number> {
    let removed = 0;
    for (const [key, observations] of this.observations) {
      const [, source, licence] = key.split('\u0000');
      if (source === sourceId && licence === 'restricted') {
        removed += observations.length;
        this.observations.delete(key);
      }
    }
    return Promise.resolve(removed);
  }

  saveRun(run: PopularityRunRecord, values: readonly ComposedValue[]): Promise<void> {
    if (this.failNext.delete('run')) return Promise.reject(new Error('The store refused the run.'));
    if (this.runs.some((one) => one.run.runId === run.runId)) {
      return Promise.reject(new Error(`The run "${run.runId}" exists already.`));
    }
    this.runs.push({
      run,
      values: values
        .map((one) => ({ placeId: one.placeId, value: one.value, known: isKnown(one.parts) }))
        .sort(byPlace),
    });
    return Promise.resolve();
  }

  lastRun(cityId: string): Promise<PopularityRunRecord | null> {
    const ofCity = this.runs
      .filter((one) => one.run.cityId === cityId)
      .sort(
        (a, b) =>
          b.run.finishedAt.getTime() - a.run.finishedAt.getTime() ||
          b.run.startedAt.getTime() - a.run.startedAt.getTime(),
      );
    return Promise.resolve(ofCity[0]?.run ?? null);
  }

  valuesOfRun(runId: string): Promise<readonly StoredValue[]> {
    return Promise.resolve(this.runs.find((one) => one.run.runId === runId)?.values ?? []);
  }

  /** Every observation kept, by licence: what a test reads to see where a Source's data went. */
  kept(licence: LicenceClass): readonly { sourceId: string; observation: PopularityObservation }[] {
    return [...this.observations.entries()].flatMap(([key, observations]) => {
      const [, sourceId = '', kept] = key.split('\u0000');
      return kept === licence ? observations.map((observation) => ({ sourceId, observation })) : [];
    });
  }

  private checked(config: PopularityConfig): PopularityConfig {
    return { ...config, settings: popularitySettingsSchema.parse(config.settings) };
  }
}

function keyOf(cityId: string, sourceId: string, licence: LicenceClass, period: string): string {
  return [cityId, sourceId, licence, period].join('\u0000');
}
