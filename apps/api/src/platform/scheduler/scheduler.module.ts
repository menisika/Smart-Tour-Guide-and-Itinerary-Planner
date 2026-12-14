import { Global, Module, type OnModuleInit, Inject } from '@nestjs/common';

import { HourlyTick } from './hourly-tick.ts';
import { SCHEDULER_CLOCK, systemSchedulerClock } from './scheduler-clock.ts';
import { SchedulerController } from './scheduler.controller.ts';
import { SchedulerRegistry } from './scheduler-registry.ts';
import { SqlTickStore, TICK_STORE } from './tick-store.ts';

/** The job of the platform that every environment can launch: the report of what a job sees. */
export const ENVIRONMENT_REPORT_JOB = 'environment-report';

/**
 * The registry of what the hourly tick dispatches, and the tick itself
 * (ADR-0024, rule 3). Global: a module registers its tasks with
 * `SchedulerRegistry` when it starts. The API serves the endpoints of the
 * tick and of launches; the worker and the jobs import nothing of it.
 *
 * The `JobLauncher` port it launches through is `JobLauncherModule`'s.
 */
@Global()
@Module({
  controllers: [SchedulerController],
  providers: [
    SchedulerRegistry,
    HourlyTick,
    { provide: TICK_STORE, useClass: SqlTickStore },
    { provide: SCHEDULER_CLOCK, useValue: systemSchedulerClock },
  ],
  exports: [SchedulerRegistry],
})
export class SchedulerModule implements OnModuleInit {
  constructor(@Inject(SchedulerRegistry) private readonly registry: SchedulerRegistry) {}

  onModuleInit(): void {
    // The worker is launchable always; of the platform's own jobs, the report of the environment.
    this.registry.allowLaunch(ENVIRONMENT_REPORT_JOB);
  }
}
