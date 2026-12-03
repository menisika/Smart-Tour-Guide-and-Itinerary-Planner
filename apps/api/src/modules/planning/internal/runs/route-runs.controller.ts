import { Controller, Inject } from '@nestjs/common';
import {
  type RouteRun,
  routeRunEndpoint,
  type RouteRunList,
  routeRunsEndpoint,
} from '@promenade/contracts';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { ApiError, Contract, Input, type InputOf } from '../../../../platform/http/index.ts';
import { ROUTE_RUNS_API, type RouteRunsApi } from './route-runs.api.ts';

/**
 * The stored runs of Route requests (S1.1-10), for the service page
 * `/routes-check`. In the local environment only: elsewhere both answer
 * `request.not-found`, as a route that does not exist, and read nothing.
 */
@Controller()
export class RouteRunsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'serviceEndpoints'>,
    @Inject(ROUTE_RUNS_API) private readonly runs: RouteRunsApi,
  ) {}

  @Contract(routeRunsEndpoint)
  routeRuns(): Promise<RouteRunList> {
    this.refuseOutsideTheLocalEnvironment();
    return this.runs.runs();
  }

  @Contract(routeRunEndpoint)
  async routeRun(@Input() input: InputOf<typeof routeRunEndpoint>): Promise<RouteRun> {
    this.refuseOutsideTheLocalEnvironment();
    const run = await this.runs.run(input.params.runId);
    if (run === null) {
      throw new ApiError(
        'planning.run-unknown',
        `No run has the identifier ${input.params.runId}.`,
      );
    }
    return run;
  }

  private refuseOutsideTheLocalEnvironment(): void {
    if (!this.config.serviceEndpoints) {
      throw new ApiError('request.not-found', 'No route answers this method and path.');
    }
  }
}
