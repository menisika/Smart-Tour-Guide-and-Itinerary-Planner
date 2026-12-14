import { Module } from '@nestjs/common';

import { IdentityModule } from './modules/identity/index.ts';
import { PlacesModule } from './modules/places/index.ts';
import { PlanningModule } from './modules/planning/index.ts';
import { ConfigModule } from './platform/config/config.module.ts';
import { DatabaseModule } from './platform/database/database.module.ts';
import { DomainEventsModule } from './platform/events/index.ts';
import { PlannerPoolModule } from './platform/planner-pool/index.ts';
import { RateLimitsModule } from './platform/rate-limits/index.ts';
import { ModelPortsModule } from './ports/model-ports.module.ts';
import { JobLauncherModule } from './ports/job-launcher/index.ts';
import { ObjectStoreModule } from './ports/object-store/index.ts';

/**
 * The worker and the batch jobs: the same codebase without the HTTP side,
 * on a direct database connection (ADR-0010, point 9).
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot('direct'),
    DomainEventsModule,
    ModelPortsModule,
    ObjectStoreModule,
    // An execution the API launched records its start and its end under its launch.
    JobLauncherModule,
    // The build of a city version is a job, and it lives in the places module.
    PlacesModule,
    // A run of Route requests is a job of the planning module (S1.1-10). It
    // plans in a pool of its own and is never limited; the module still binds
    // the count of costly requests, so the worker offers it.
    PlannerPoolModule,
    RateLimitsModule,
    PlanningModule,
    // The job that grants the first internal roles (S1.3-05).
    IdentityModule,
  ],
})
export class WorkerModule {}
