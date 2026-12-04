import type { RouteRequestAnswer, RouteRun, RouteRunList } from '@promenade/contracts';

import type { RouteRunFile } from './run-file.ts';

/**
 * Named runs of Route requests (S1.1-10): the requests of a file of data,
 * sent through the planning module one after another by a job of the server
 * and kept in the base with their answers and timings — so that a service
 * page draws them on the map of the city, and two runs of the same file show
 * what a change of configuration did to the same requests.
 *
 * A request of a run is answered exactly as a person's (`NFR-2`), stored the
 * same way, and counted against no limit (`PlanningApi.requestRoutesForJob`).
 */
export const ROUTE_RUNS_API = Symbol('RouteRunsApi');

/** What a benchmark sends (S1.1-12). */
export interface RouteBenchOptions {
  /** How many requests are made from those of the file and sent after them. */
  readonly generated: number;
  /** The seed they are made with: the same seed, the same requests. */
  readonly seed: number;
  /** How many times every request is sent, all of them once before any again. */
  readonly repetitions: number;
}

/** One request of a benchmark: what it was answered and how long each answer took. */
export interface RouteBenchEntry {
  readonly position: number;
  readonly label: string;
  /** Made by the benchmark, not written in the file. */
  readonly generated: boolean;
  /** How the first answer ended: an outcome of the module, or `refused` with a code. */
  readonly outcome: RouteRequestAnswer['outcome'] | 'refused';
  /** The options of the first answer; 0 unless it offered Routes. */
  readonly optionCount: number;
  /** The code of a refusal, or `null`. */
  readonly errorCode: string | null;
  /** From request to answer, in whole milliseconds, one for each repetition in its order. */
  readonly millis: readonly number[];
  /**
   * How many different answers the repetitions gave: 1 when every answer
   * offered the same Routes over the same Places, or was refused the same way
   * (`NFR-2`). The identifier of a stored request and the instant of its
   * check are no part of what is compared.
   */
  readonly distinctAnswers: number;
}

export interface RouteBench {
  readonly name: string;
  readonly cityId: string;
  readonly repetitions: number;
  /** The requests of the file in its order, then the generated ones. */
  readonly entries: readonly RouteBenchEntry[];
}

export interface RouteRunsApi {
  /**
   * Sends the requests of `data/route-runs/<name>.json` and keeps them as a
   * run of that name. Rejects with a `RouteRunFileError` when the file is
   * missing or wrong, and with a `RouteRunCityError` when its city has no
   * published version; nothing is stored then.
   */
  recordFile(name: string): Promise<RouteRun>;

  /** The same for requests that are not in a file of the image: a test's, built from its town. */
  record(name: string, file: RouteRunFile): Promise<RouteRun>;

  /**
   * Sends the requests of `data/route-runs/<name>.json`, then requests made
   * from them, each as many times as asked, one after another, and times each
   * from request to answer (S1.1-12). Each is answered and stored as a request
   * of a run is; nothing is kept as a run. Rejects as {@link recordFile} does.
   */
  benchFile(name: string, options: RouteBenchOptions): Promise<RouteBench>;

  /** The same for requests that are not in a file of the image: a test's. */
  bench(name: string, file: RouteRunFile, options: RouteBenchOptions): Promise<RouteBench>;

  /** The runs, the latest first. */
  runs(): Promise<RouteRunList>;

  /**
   * A run with each request, its answer, its timings and the measures of its
   * options (S1.1-11), or `null` when there is none.
   */
  run(runId: string): Promise<RouteRun | null>;
}
