import { Controller, Inject, UseGuards } from '@nestjs/common';
import { routeRequestEndpoint, type RouteResponse } from '@promenade/contracts';

import {
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../platform/http/index.ts';
import { PLANNING_API, type PlanningApi } from '../planning.api.ts';
import { RouteRequestCodeGuard } from './route-request-code.guard.ts';

/**
 * `POST /api/routes/requests` (`RTE-1`): a Route request in, verified Route
 * options out — or the statement that nothing fits, with what to relax.
 *
 * It needs no token: a Route asked for is not yet a Route kept (ADR-0019,
 * point 1). Who sent the request is read for the count of Route requests
 * only — the person's identifier when a token came with it, the coarse
 * network address otherwise (ADR-0028, point 1) — and is neither stored with
 * the request nor made a record of a person.
 */
@Controller()
export class PlanningController {
  constructor(@Inject(PLANNING_API) private readonly planning: PlanningApi) {}

  @Contract(routeRequestEndpoint)
  @UseGuards(RouteRequestCodeGuard)
  requestRoutes(
    @Input() input: InputOf<typeof routeRequestEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<RouteResponse> {
    return this.planning.requestRoutes(input.body, caller);
  }
}
