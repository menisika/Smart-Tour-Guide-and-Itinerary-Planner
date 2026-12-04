import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { Inject, Injectable } from '@nestjs/common';
import type { RouteResponse, RouteRun, RouteRunList, TravelMode } from '@promenade/contracts';

import { UnitOfWork } from '../../../../platform/database/index.ts';
import { ApiError } from '../../../../platform/http/index.ts';
import { PLANNING_API, type PlanningApi } from '../../planning.api.ts';
import { LoadedCities } from '../loaded-cities.ts';
import { PLANNING_CLOCK, type PlanningClock } from '../planning.settings.ts';
import { RouteRunStore, type RunEntryToStore } from './route-run.store.ts';
import { timeOrderedId } from './run-id.ts';
import { generatedRequests } from './bench-requests.ts';
import type {
  RouteBench,
  RouteBenchEntry,
  RouteBenchOptions,
  RouteRunsApi,
} from './route-runs.api.ts';
import { readRunFile, requestsOfRunFile, type RouteRunFile, type RunRequest } from './run-file.ts';
import { measuredRun } from './run-measures.ts';

/** The city of a run has no published version for a Travel Mode its requests ask for. */
export class RouteRunCityError extends Error {
  constructor(
    readonly cityId: string,
    readonly travelMode: TravelMode,
  ) {
    super(
      `The city "${cityId}" has no published version for the Travel Mode "${travelMode}": publish it first, then run the requests.`,
    );
    this.name = 'RouteRunCityError';
  }
}

/**
 * What an answer offered, as two repetitions of a request compare it: the
 * versions, the instant, the answer and the Places — not the identifier the
 * request was stored under, nor the instant its Places were checked.
 */
function answerHash(response: RouteResponse): string {
  const { versions, startAt, answer, places, breaks } = response;
  return createHash('sha256')
    .update(JSON.stringify({ versions, startAt, answer, places, breaks }))
    .digest('hex');
}

/** What one answer of a benchmark gave, before its time is added. */
interface BenchAnswer {
  readonly outcome: RouteBenchEntry['outcome'];
  readonly optionCount: number;
  readonly errorCode: string | null;
  readonly hash: string;
}

@Injectable()
export class RouteRunsService implements RouteRunsApi {
  constructor(
    @Inject(PLANNING_API) private readonly planning: PlanningApi,
    private readonly cities: LoadedCities,
    private readonly store: RouteRunStore,
    private readonly unitOfWork: UnitOfWork,
    @Inject(PLANNING_CLOCK) private readonly clock: PlanningClock,
  ) {}

  async recordFile(name: string): Promise<RouteRun> {
    return this.record(name, await readRunFile(name));
  }

  /**
   * 1. The city must have a published version for every Travel Mode asked
   *    for, or nothing is sent. Loading it here also keeps the time of
   *    reading its files out of the timings of the first request.
   * 2. The requests are sent one after another, never together, so that the
   *    timings of one are not the wait of another for a thread of the pool.
   *    A request the module refuses is kept with the code it was refused
   *    with; anything else ends the run, and nothing of it is kept.
   * 3. The run is written in one unit of work and read back: what is
   *    returned is what the page will read, measures included.
   */
  async record(name: string, file: RouteRunFile): Promise<RouteRun> {
    const requests = requestsOfRunFile(file);
    await this.loadCity(file.cityId, requests);

    const runId = timeOrderedId();
    const startedAt = this.clock();
    const entries: RunEntryToStore[] = [];
    for (const [position, { label, request }] of requests.entries()) {
      try {
        const response = await this.planning.requestRoutesForJob(request);
        entries.push({ position, label, request, answer: { response } });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        entries.push({ position, label, request, answer: { errorCode: error.code } });
      }
    }
    const finishedAt = this.clock();

    await this.unitOfWork.run((tx) =>
      this.store.insert(tx, { runId, name, cityId: file.cityId, startedAt, finishedAt, entries }),
    );
    const stored = await this.run(runId);
    if (stored === null) throw new Error(`The run ${runId} was written and cannot be read back.`);
    return stored;
  }

  /**
   * 1. The city is loaded first, as for a run, so that reading its files is no
   *    part of the time of the first request.
   * 2. Every request is sent once, one after another, before any is sent
   *    again: the first answer of each is what a person asking it first gets.
   * 3. A request is timed from the call to its answer or refusal, and both
   *    count: a refusal, `planning.timed-out` above all, is an answer too.
   */
  async benchFile(name: string, options: RouteBenchOptions): Promise<RouteBench> {
    return this.bench(name, await readRunFile(name), options);
  }

  async bench(name: string, file: RouteRunFile, options: RouteBenchOptions): Promise<RouteBench> {
    const written = requestsOfRunFile(file);
    const requests = [...written, ...generatedRequests(file, options.generated, options.seed)];
    await this.loadCity(file.cityId, requests);

    const answers = requests.map((): BenchAnswer[] => []);
    const millis = requests.map((): number[] => []);
    for (let repetition = 0; repetition < options.repetitions; repetition += 1) {
      for (const [position, { request }] of requests.entries()) {
        const started = performance.now();
        const answer = await this.benchAnswer(request);
        millis[position]?.push(Math.round(performance.now() - started));
        answers[position]?.push(answer);
      }
    }

    return {
      name,
      cityId: file.cityId,
      repetitions: options.repetitions,
      entries: requests.map(({ label }, position) => {
        const given = answers[position] ?? [];
        const first = given[0];
        return {
          position,
          label,
          generated: position >= written.length,
          outcome: first?.outcome ?? 'refused',
          optionCount: first?.optionCount ?? 0,
          errorCode: first?.errorCode ?? null,
          millis: millis[position] ?? [],
          distinctAnswers: new Set(given.map(({ hash }) => hash)).size,
        };
      }),
    };
  }

  /** The answer to one request of a benchmark; a refusal by the module is an answer too. */
  private async benchAnswer(request: RunRequest['request']): Promise<BenchAnswer> {
    try {
      const response = await this.planning.requestRoutesForJob(request);
      const { answer } = response;
      return {
        outcome: answer.outcome,
        optionCount: answer.outcome === 'options' ? answer.routes.length : 0,
        errorCode: null,
        hash: answerHash(response),
      };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return { outcome: 'refused', optionCount: 0, errorCode: error.code, hash: error.code };
    }
  }

  /** Loads the published version of the city for every Travel Mode the requests ask for. */
  private async loadCity(cityId: string, requests: readonly RunRequest[]): Promise<void> {
    for (const travelMode of new Set(requests.map(({ request }) => request.travelMode))) {
      if ((await this.cities.published(cityId, travelMode)) === null) {
        throw new RouteRunCityError(cityId, travelMode);
      }
    }
  }

  async runs(): Promise<RouteRunList> {
    return { runs: [...(await this.store.list())] };
  }

  /** The run as it was stored, each request with the measures of its options counted now. */
  async run(runId: string): Promise<RouteRun | null> {
    const stored = await this.store.read(runId);
    return stored === null ? null : measuredRun(stored);
  }
}
