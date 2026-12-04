import { Inject, Injectable } from '@nestjs/common';
import type { RouteRun, RouteRunList, TravelMode } from '@promenade/contracts';

import { UnitOfWork } from '../../../../platform/database/index.ts';
import { ApiError } from '../../../../platform/http/index.ts';
import { PLANNING_API, type PlanningApi } from '../../planning.api.ts';
import { LoadedCities } from '../loaded-cities.ts';
import { PLANNING_CLOCK, type PlanningClock } from '../planning.settings.ts';
import { RouteRunStore, type RunEntryToStore } from './route-run.store.ts';
import { timeOrderedId } from './run-id.ts';
import type { RouteRunsApi } from './route-runs.api.ts';
import { readRunFile, requestsOfRunFile, type RouteRunFile } from './run-file.ts';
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
    for (const travelMode of new Set(requests.map(({ request }) => request.travelMode))) {
      if ((await this.cities.published(file.cityId, travelMode)) === null) {
        throw new RouteRunCityError(file.cityId, travelMode);
      }
    }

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

  async runs(): Promise<RouteRunList> {
    return { runs: [...(await this.store.list())] };
  }

  /** The run as it was stored, each request with the measures of its options counted now. */
  async run(runId: string): Promise<RouteRun | null> {
    const stored = await this.store.read(runId);
    return stored === null ? null : measuredRun(stored);
  }
}
