/**
 * The hourly tick and the launches of the worker and the batch jobs
 * (ADR-0024, rules 2 and 3; ADR-0003, points 2 and 3; S1.3-07).
 *
 * One scheduler job calls the tick once an hour; the API answers what was due
 * and what it did of it — a task run in the request, a job launched through
 * the `JobLauncher` port — and never waits for a job to end. A job is started
 * by a name and a small set of arguments, under an idempotency key, so that
 * two starts with one key within a short window launch one execution.
 */
import { z } from 'zod';

/**
 * What a launch starts: the worker, which drains its queue and exits, or one
 * batch job by its name with its arguments (`job <name> [args]`).
 */
export const jobTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('worker') }),
  z.strictObject({
    kind: z.literal('job'),
    name: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/, 'a job is named in lower case with hyphens'),
    /** A small set: what follows the name on the command line. */
    args: z.array(z.string().min(1).max(256)).max(8),
  }),
]);
export type JobTarget = z.infer<typeof jobTargetSchema>;

/**
 * Where a launch stands:
 *
 * - `requested` — recorded, the execution not yet started;
 * - `launch-failed` — the execution could not be started; whatever asked for
 *   it is due again at the next tick;
 * - `started` — the execution started and has not said it ended;
 * - `succeeded`, `failed` — it ended, with its exit status.
 */
export const jobLaunchStates = [
  'requested',
  'launch-failed',
  'started',
  'succeeded',
  'failed',
] as const;
export const jobLaunchStateSchema = z.enum(jobLaunchStates);
export type JobLaunchState = z.infer<typeof jobLaunchStateSchema>;

/** A launch as the API tells it. Times are ISO 8601. */
export const jobLaunchSchema = z.strictObject({
  launchId: z.uuid(),
  target: jobTargetSchema,
  /** The key two starts are told to be one by. */
  idempotencyKey: z.string().min(1).max(256),
  state: jobLaunchStateSchema,
  requestedAt: z.iso.datetime({ offset: true }),
  startedAt: z.iso.datetime({ offset: true }).nullable(),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
  /** The exit status of an execution that ended; `null` before. */
  exitCode: z.int().min(0).max(255).nullable(),
  /** Why the launch failed, for developers; `null` otherwise. */
  failure: z.string().max(2000).nullable(),
});
export type JobLaunchRecord = z.infer<typeof jobLaunchSchema>;

/** What `POST /api/scheduler/launches` takes: what to start, and the key of the start when two may be one. */
export const jobLaunchRequestSchema = z.strictObject({
  target: jobTargetSchema,
  /** Left out, every request launches. */
  idempotencyKey: z.string().min(1).max(200).optional(),
});
export type JobLaunchRequest = z.infer<typeof jobLaunchRequestSchema>;

/** How a launch asked for over the API was answered. */
export const jobLaunchAnswerSchema = z.strictObject({
  launchId: z.uuid(),
  /** `false` when a start with the same key within the window stands: no second execution. */
  launched: z.boolean(),
});
export type JobLaunchAnswer = z.infer<typeof jobLaunchAnswerSchema>;

/** What became of one thing that was due at a tick. */
export const tickDispatchSchema = z.strictObject({
  /** The task, or the row of a table of tasks: `places.freshness-check:map`. */
  taskId: z.string().min(1).max(256),
  /**
   * `ran` — run inside the tick's request; `launched` — a job started through
   * the port; `launch-failed` — it could not be started, and stays due for the
   * next tick; `failed` — a task run in the request threw, and stays due.
   */
  outcome: z.enum(['ran', 'launched', 'launch-failed', 'failed']),
  launchId: z.uuid().nullable(),
});
export type TickDispatch = z.infer<typeof tickDispatchSchema>;

/** What the tick of an hour did. */
export const tickReportSchema = z.strictObject({
  /** The hour the tick is of, its start in UTC. */
  hour: z.iso.datetime({ offset: true }),
  /**
   * `ticked` — this call is the tick of the hour; `already-ticked` — the hour
   * had its tick, and nothing was done again.
   */
  outcome: z.enum(['ticked', 'already-ticked']),
  dispatched: z.array(tickDispatchSchema),
});
export type TickReport = z.infer<typeof tickReportSchema>;

export const launchIdParamsSchema = z.strictObject({ launchId: z.uuid() });

/** The codes the endpoints of the scheduler answer with. */
export const schedulerErrorCodes = [
  /** No launch has this identifier. */
  'scheduler.launch-unknown',
  /** The API does not launch this job: it is not one registered for launching. */
  'scheduler.job-unknown',
] as const;
export type SchedulerErrorCode = (typeof schedulerErrorCodes)[number];

/**
 * The header the scheduler's credential travels in: in the local environment
 * a secret shared with the cron container; S2.0-11 replaces it with the
 * identity token of the cloud's scheduler.
 */
export const SCHEDULER_HEADER = 'x-promenade-scheduler';
