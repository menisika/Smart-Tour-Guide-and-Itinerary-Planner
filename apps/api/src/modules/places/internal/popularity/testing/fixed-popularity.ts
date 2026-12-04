import type { CityVersionPopularity } from '@promenade/contracts';

import type { CityPopularity, PopularityApi, PopularityRunReport } from '../popularity.api.ts';

/** The provenance a double answers with: the open base under a configuration of tests. */
export const TEST_POPULARITY_PROVENANCE: CityVersionPopularity = {
  configId: 'test-open-base-1',
  sources: [{ sourceId: 'osm-tags', licence: 'open', snapshotId: null }],
  restricted: false,
};

/**
 * A `PopularityApi` that answers values a test sets, for the tests of what
 * reads them — the build of a city version, the job of a city.
 */
export class FixedPopularity implements PopularityApi {
  private readonly cities = new Map<string, CityPopularity>();
  /** The cities `refreshCity` was asked for, in order. */
  readonly refreshed: string[] = [];

  /**
   * Sets the values of a city: by Place identifier, from 0 to 10 000. Every
   * Place given a value is known to some Source, but those named `unknown`.
   */
  set(
    cityId: string,
    values: Readonly<Record<string, number>>,
    provenance: CityVersionPopularity = TEST_POPULARITY_PROVENANCE,
    unknown: readonly string[] = [],
  ): void {
    const known = new Set(Object.keys(values).filter((placeId) => !unknown.includes(placeId)));
    this.cities.set(cityId, { provenance, values: new Map(Object.entries(values)), known });
  }

  refreshCity(cityId: string): Promise<PopularityRunReport> {
    this.refreshed.push(cityId);
    const city = this.cities.get(cityId);
    return Promise.resolve({
      runId: `test-run-${this.refreshed.length}`,
      cityId,
      configId: (city?.provenance ?? TEST_POPULARITY_PROVENANCE).configId,
      sources: [],
      placeCount: city?.values.size ?? 0,
    });
  }

  /** The cities `replayCity` was asked for, with the folder of their seed, in order. */
  readonly replayed: { readonly cityId: string; readonly seedDir: string }[] = [];

  replayCity(cityId: string, seedDir: string): Promise<PopularityRunReport> {
    this.replayed.push({ cityId, seedDir });
    return this.refreshCity(cityId);
  }

  valuesOfCity(cityId: string): Promise<CityPopularity | null> {
    return Promise.resolve(this.cities.get(cityId) ?? null);
  }
}
