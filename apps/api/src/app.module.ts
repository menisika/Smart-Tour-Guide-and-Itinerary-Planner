import { Module } from '@nestjs/common';

import { ConsoleModule } from './modules/console/index.ts';
import { IdentityModule } from './modules/identity/index.ts';
import { JournalModule } from './modules/journal/index.ts';
import { KnowledgeModule } from './modules/knowledge/index.ts';
import { NotificationsModule } from './modules/notifications/index.ts';
import { PartyModule } from './modules/party/index.ts';
import { PlacesModule } from './modules/places/index.ts';
import { PlanningModule } from './modules/planning/index.ts';
import { AuthenticationModule } from './platform/auth/index.ts';
import { CompatibilityModule } from './platform/compatibility/compatibility.module.ts';
import { ConfigModule } from './platform/config/config.module.ts';
import { DatabaseModule } from './platform/database/database.module.ts';
import { DomainEventsModule } from './platform/events/index.ts';
import { HealthModule } from './platform/health/health.module.ts';
import { HttpBoundaryModule } from './platform/http/http.module.ts';
import { PlannerPoolModule } from './platform/planner-pool/index.ts';
import { RateLimitedRoutesModule, RateLimitsModule } from './platform/rate-limits/index.ts';
import { SchedulerModule } from './platform/scheduler/index.ts';
import { JobLauncherModule } from './ports/job-launcher/index.ts';
import { ModelPortsModule } from './ports/model-ports.module.ts';
import { ObjectStoreModule } from './ports/object-store/index.ts';

/** The API: every request-response endpoint of the modular monolith (ADR-0003, point 1). */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule.forRoot('pooled'),
    DomainEventsModule,
    ModelPortsModule,
    ObjectStoreModule,
    // The worker and the batch jobs are launched through the port; the hourly
    // tick dispatches what the modules register with it (ADR-0024, rule 3).
    JobLauncherModule,
    SchedulerModule,
    // The guards of every route run in this order: the client's version, who
    // is asking, then the limits of requests, which key on the person.
    HttpBoundaryModule,
    AuthenticationModule,
    RateLimitsModule,
    RateLimitedRoutesModule,
    PlannerPoolModule,
    HealthModule,
    CompatibilityModule,
    IdentityModule,
    JournalModule,
    PlacesModule,
    PlanningModule,
    PartyModule,
    KnowledgeModule,
    // The outbox of notifications, which the hourly tick also empties (ADR-0020).
    NotificationsModule,
    ConsoleModule,
  ],
})
export class AppModule {}
