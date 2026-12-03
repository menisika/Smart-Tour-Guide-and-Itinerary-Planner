import { Module } from '@nestjs/common';

import { PlacesModule } from '../../places/index.ts';
import { PLANNING_API } from '../planning.api.ts';
import { LoadedCities } from './loaded-cities.ts';
import { PlanningController } from './planning.controller.ts';
import { PlanningService } from './planning.service.ts';
import {
  defaultPlanningSettings,
  PLANNING_CLOCK,
  PLANNING_SETTINGS,
  systemClock,
} from './planning.settings.ts';
import { RouteRequestCodeGuard } from './route-request-code.guard.ts';
import { RouteRequestStore } from './route-request.store.ts';
import { RouteRunStore } from './runs/route-run.store.ts';
import { ROUTE_RUNS_API } from './runs/route-runs.api.ts';
import { RouteRunsController } from './runs/route-runs.controller.ts';
import { RouteRunsService } from './runs/route-runs.service.ts';

/**
 * The planning module, with the named runs of Route requests (S1.1-10) that
 * the job `route-run` records and a service page draws. It reads the
 * published version of a city through the interface of the places module, plans in the planner pool, counts through
 * `COSTLY_REQUESTS` and writes through the unit of work — the last three are
 * offered to the whole application by the platform.
 */
@Module({
  imports: [PlacesModule],
  controllers: [PlanningController, RouteRunsController],
  providers: [
    { provide: PLANNING_SETTINGS, useValue: defaultPlanningSettings },
    { provide: PLANNING_CLOCK, useValue: systemClock },
    LoadedCities,
    RouteRequestStore,
    RouteRequestCodeGuard,
    PlanningService,
    { provide: PLANNING_API, useExisting: PlanningService },
    RouteRunStore,
    RouteRunsService,
    { provide: ROUTE_RUNS_API, useExisting: RouteRunsService },
  ],
  exports: [PLANNING_API, ROUTE_RUNS_API],
})
export class PlanningModule {}
