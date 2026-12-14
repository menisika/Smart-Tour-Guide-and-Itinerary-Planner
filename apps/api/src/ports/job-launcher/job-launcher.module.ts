import { Global, Module } from '@nestjs/common';

import {
  defaultJobLauncherSettings,
  IdempotentJobLauncher,
  JOB_LAUNCHER_CLOCK,
  JOB_LAUNCHER_SETTINGS,
  type JobLauncherSettings,
  type LauncherClock,
} from './idempotent-job-launcher.ts';
import { JOB_EXECUTOR, JOB_LAUNCHER, type JobExecutor } from './job-launcher.port.ts';
import { LAUNCH_RECORDS, type LaunchRecords } from './launch-records.ts';
import { LocalJobExecutor } from './local-job-executor.adapter.ts';
import { SqlLaunchRecords } from './sql-launch-records.ts';

/**
 * Offers the `JobLauncher` port to the whole application, over the executor
 * of the local environment. The cloud's executor — an execution of a Cloud
 * Run job — takes the place of `LocalJobExecutor` in S2.0-11, by
 * configuration; nothing that launches changes (`NFR-23`).
 */
@Global()
@Module({
  providers: [
    { provide: JOB_EXECUTOR, useFactory: (): JobExecutor => new LocalJobExecutor() },
    { provide: LAUNCH_RECORDS, useClass: SqlLaunchRecords },
    { provide: JOB_LAUNCHER_CLOCK, useValue: (() => Date.now()) satisfies LauncherClock },
    { provide: JOB_LAUNCHER_SETTINGS, useValue: defaultJobLauncherSettings },
    {
      provide: JOB_LAUNCHER,
      inject: [LAUNCH_RECORDS, JOB_EXECUTOR, JOB_LAUNCHER_CLOCK, JOB_LAUNCHER_SETTINGS],
      useFactory: (
        records: LaunchRecords,
        executor: JobExecutor,
        clock: LauncherClock,
        settings: JobLauncherSettings,
      ) => new IdempotentJobLauncher(records, executor, clock, settings),
    },
  ],
  exports: [JOB_LAUNCHER, LAUNCH_RECORDS],
})
export class JobLauncherModule {}
