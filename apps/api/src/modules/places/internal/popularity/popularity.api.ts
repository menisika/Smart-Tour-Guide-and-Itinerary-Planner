/**
 * The popularity of the Places of a city as a composite of Sources (ADR-0015,
 * point 7, as amended on 3 December 2026; `NFR-39`; S1.1-10).
 *
 * The open base — QRank and the markers of significance — always runs;
 * restricted Sources are added on top by configuration. Every observation is
 * kept with its Source, record, period, snapshot, match and licence class,
 * and every value with the part of each Source and the configuration it was
 * composed with. The build of a city version reads the values through this
 * interface and names their configuration and Sources in the manifest.
 *
 * The interface is fixed by the session before the lanes of S1.1-10 start:
 * the lane "The open base of popularity" implements it, the lane of the city
 * version and the job `city-from-extract` call it.
 */
import type { CityVersionPopularity } from '@promenade/contracts';

export const POPULARITY_API = Symbol('PopularityApi');

/** How one Source fared in a run. */
export interface PopularitySourceOutcome {
  readonly sourceId: string;
  /**
   * `fresh` — observed in this run; `kept` — it failed, and its observations
   * of the last run stay in force (`NFR-11`); `off` — the configuration
   * switches it off.
   */
  readonly state: 'fresh' | 'kept' | 'off';
  /** How many Places of the city it has a value for. */
  readonly found: number;
  /** How many it covers and looked for, and does not have. */
  readonly absent: number;
  /** Why it failed, for a Source that is `kept`. */
  readonly failure: string | null;
}

/** What a run of the composite did. */
export interface PopularityRunReport {
  readonly runId: string;
  readonly cityId: string;
  readonly configId: string;
  readonly sources: readonly PopularitySourceOutcome[];
  /** How many Places of the city got a value. */
  readonly placeCount: number;
}

/** The values of a city as the last finished run composed them. */
export interface CityPopularity {
  /** What the values were composed from: what the manifest of a version names. */
  readonly provenance: CityVersionPopularity;
  /**
   * The value of each Place, from 0 to 10 000, by the Place's identifier as
   * the base issues it. A Place of the city with no value here counts as 0.
   */
  readonly values: ReadonlyMap<string, number>;
  /**
   * The Places some Source of the composite knows. The value of any other
   * Place of the city — one in `values` with the prior, or one with no value —
   * says nothing of it: the version marks it `unknownPopularity`, and the
   * planner puts it in the middle (ADR-0015, point 7, as amended on
   * 4 December 2026).
   */
  readonly known: ReadonlySet<string>;
}

export interface PopularityApi {
  /**
   * Observes every Source the configuration in force switches on, for the
   * Places of the city, and composes their values. A Source that fails keeps
   * the observations of its last run, and the run says so; the run fails
   * only when nothing can be composed.
   */
  refreshCity(cityId: string): Promise<PopularityRunReport>;

  /**
   * Composes the values of a city as `refreshCity` does, from what its
   * Sources are recorded to have said instead of asking them: the files of
   * the folder `popularity` of the seed in `seedDir`, one per Source, which
   * name the Places by their keys in the seed (S1.1-11). The fixed town of
   * the local environment reaches no network, and is judged on these. A
   * Source with no recording cannot be read, as one that fails; nothing is
   * asked of any Source. Fails when nothing is recorded, or when a recording
   * names a Source or a Place there is not.
   */
  replayCity(cityId: string, seedDir: string): Promise<PopularityRunReport>;

  /** The values of the last finished run for the city, or `null` when it has none. */
  valuesOfCity(cityId: string): Promise<CityPopularity | null>;
}
