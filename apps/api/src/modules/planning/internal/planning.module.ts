import { Module } from '@nestjs/common';

import { IdentityModule } from '../../identity/index.ts';
import { JournalModule } from '../../journal/index.ts';
import { PlacesModule } from '../../places/index.ts';
import {
  PLANNING_API,
  ROUTE_PAGES_API,
  ROUTE_PLACE_REFERENCES,
  ROUTE_VERSION_REFERENCES,
} from '../planning.api.ts';
import { RouteEditStore } from './editing/route-edit.store.ts';
import { RouteEditingController } from './editing/route-editing.controller.ts';
import { RouteEditingService } from './editing/route-editing.service.ts';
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
import { RoutePagesController } from './route-pages/route-pages.controller.ts';
import { RoutePagesService } from './route-pages/route-pages.service.ts';
import { RouteRequestStore } from './route-request.store.ts';
import { RouteRunStore } from './runs/route-run.store.ts';
import { ROUTE_RUNS_API } from './runs/route-runs.api.ts';
import { RoutePlaceReferences } from './saved-routes/route-place-references.ts';
import { RouteVersionReferences } from './saved-routes/route-version-references.ts';
import { RouteRunsController } from './runs/route-runs.controller.ts';
import { RouteRunsService } from './runs/route-runs.service.ts';
import { SavedRouteStore } from './saved-routes/saved-route.store.ts';
import { SavedRoutesController } from './saved-routes/saved-routes.controller.ts';
import { SavedRoutesService } from './saved-routes/saved-routes.service.ts';

/**
 * The planning module, with the named runs of Route requests (S1.1-10) that
 * the job `route-run` records and a service page draws, and the saved Routes
 * of every person with their versions and the collection (S1.2-01), with the
 * Route Page of each and the copy taken from one (S1.2-04). It reads
 * the published version of a city through the interface of the places
 * module, makes the record of a person through that of the identity module,
 * and owns the entries of the journal about saved Routes, which it registers
 * with the journal module. It plans in the planner pool, counts through
 * `COSTLY_REQUESTS` and writes through the unit of work — the last three are
 * offered to the whole application by the platform.
 */
@Module({
  imports: [PlacesModule, IdentityModule, JournalModule],
  controllers: [
    PlanningController,
    RouteRunsController,
    SavedRoutesController,
    RouteEditingController,
    RoutePagesController,
  ],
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
    SavedRouteStore,
    SavedRoutesService,
    RouteEditStore,
    RouteEditingService,
    RoutePagesService,
    { provide: ROUTE_PAGES_API, useExisting: RoutePagesService },
    RoutePlaceReferences,
    { provide: ROUTE_PLACE_REFERENCES, useExisting: RoutePlaceReferences },
    RouteVersionReferences,
    { provide: ROUTE_VERSION_REFERENCES, useExisting: RouteVersionReferences },
  ],
  exports: [
    PLANNING_API,
    ROUTE_RUNS_API,
    ROUTE_PAGES_API,
    ROUTE_PLACE_REFERENCES,
    ROUTE_VERSION_REFERENCES,
  ],
})
export class PlanningModule {}
