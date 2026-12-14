import { randomUUID } from 'node:crypto';

import { Controller, Inject } from '@nestjs/common';
import {
  hourlyTickEndpoint,
  type JobLaunchAnswer,
  jobLaunchEndpoint,
  type JobLaunchRecord,
  jobLaunchStateEndpoint,
  type TickReport,
} from '@promenade/contracts';

import { JOB_LAUNCHER, type JobLauncher } from '../../ports/job-launcher/index.ts';
import { ApiError, Contract, Input, type InputOf } from '../http/index.ts';
import { HourlyTick } from './hourly-tick.ts';
import { SCHEDULER_CLOCK, type SchedulerClock } from './scheduler-clock.ts';
import { SchedulerRegistry } from './scheduler-registry.ts';

/**
 * The endpoints of the scheduler, for the platform's scheduler job and for
 * whoever operates the environment (`access: 'scheduler'`): the hourly tick,
 * and the launch of the worker or of a registered job with where it stands —
 * what the smoke test of the local environment checks a launch by.
 */
@Controller()
export class SchedulerController {
  constructor(
    @Inject(HourlyTick) private readonly ticks: HourlyTick,
    @Inject(SchedulerRegistry) private readonly registry: SchedulerRegistry,
    @Inject(JOB_LAUNCHER) private readonly launcher: JobLauncher,
    @Inject(SCHEDULER_CLOCK) private readonly clock: SchedulerClock,
  ) {}

  @Contract(hourlyTickEndpoint)
  tick(): Promise<TickReport> {
    return this.ticks.tick(new Date(this.clock()));
  }

  @Contract(jobLaunchEndpoint)
  async launch(@Input() input: InputOf<typeof jobLaunchEndpoint>): Promise<JobLaunchAnswer> {
    const { target, idempotencyKey } = input.body;
    if (!this.registry.launches(target)) {
      throw new ApiError(
        'scheduler.job-unknown',
        'The API launches the worker and the jobs registered for launching, and no other.',
      );
    }
    return this.launcher.launch({
      target,
      idempotencyKey: idempotencyKey ?? `api:${randomUUID()}`,
    });
  }

  @Contract(jobLaunchStateEndpoint)
  async launchOf(@Input() input: InputOf<typeof jobLaunchStateEndpoint>): Promise<JobLaunchRecord> {
    const launch = await this.launcher.launchOf(input.params.launchId);
    if (launch === null) {
      throw new ApiError('scheduler.launch-unknown', 'No launch has this identifier.');
    }
    return launch;
  }
}
