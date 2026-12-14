/** What the rest of the API uses to start the worker and the batch jobs: the port, never a process. */
export { JobLauncherModule } from './job-launcher.module.ts';
export {
  commandOf,
  JOB_EXECUTOR,
  JOB_LAUNCHER,
  JobLaunchError,
  LAUNCH_ID_VARIABLE,
  type JobExecution,
  type JobExecutor,
  type JobLaunch,
  type JobLauncher,
  type JobLaunchRecord,
  type JobStart,
  type JobTarget,
} from './job-launcher.port.ts';
export { LAUNCH_RECORDS, type LaunchRecords } from './launch-records.ts';
export {
  defaultJobLauncherSettings,
  IdempotentJobLauncher,
  JOB_LAUNCHER_CLOCK,
  JOB_LAUNCHER_SETTINGS,
  type JobLauncherSettings,
  type LauncherClock,
} from './idempotent-job-launcher.ts';
