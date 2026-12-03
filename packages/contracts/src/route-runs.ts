/**
 * A named run of Route requests (S1.1-10): requests written as data, sent
 * through the planning module by a job of the server, and kept with their
 * answers and timings, so that a service page draws them on the map of the
 * city and two runs of the same requests are compared after a change of
 * configuration. Served in the local environment only.
 */
import { z } from 'zod';

import { routeRequestSchema, routeResponseSchema } from './planning-wire.ts';

const identifierSchema = z.string().min(1).max(128);

/** How long a request took, by part, in whole milliseconds. */
export const routeRequestTimingsSchema = z.strictObject({
  /**
   * Turning the request into planning problems, in the request's own thread:
   * the searches of the graph from the start and to the finish, the reach,
   * the matrix of the candidates.
   */
  prepareMillis: z.int().min(0),
  /** The planner's runs in the pool, the wait for a thread included. */
  planMillis: z.int().min(0),
  /** The whole of the planning, from the request to its answer; storing it is not counted. */
  totalMillis: z.int().min(0),
});
export type RouteRequestTimings = z.infer<typeof routeRequestTimingsSchema>;

/** One request of a run, in the order of its file. */
export const routeRunEntrySchema = z.strictObject({
  /** From 0. */
  position: z.int().min(0),
  /** What the request is about, as the file says it: "an hour from the station, art". */
  label: z.string().min(1).max(256),
  request: routeRequestSchema,
  /** The answer as it was given; `null` when the request was refused. */
  response: routeResponseSchema.nullable(),
  /** The code the request was refused with; `null` when it was answered. */
  errorCode: z.string().min(1).max(128).nullable(),
  /** `null` when the request was refused. */
  timings: routeRequestTimingsSchema.nullable(),
});
export type RouteRunEntry = z.infer<typeof routeRunEntrySchema>;

/** A run as a list shows it. */
export const routeRunSummarySchema = z.strictObject({
  runId: z.uuid(),
  /** The name of the file of requests: runs of the same name are of the same requests. */
  name: identifierSchema,
  cityId: identifierSchema,
  /** In whole seconds since the Unix epoch. */
  startedAt: z.int().min(0),
  finishedAt: z.int().min(0),
  requestCount: z.int().min(0),
});
export type RouteRunSummary = z.infer<typeof routeRunSummarySchema>;

/** The runs, the latest first. */
export const routeRunListSchema = z.strictObject({ runs: z.array(routeRunSummarySchema) });
export type RouteRunList = z.infer<typeof routeRunListSchema>;

export const routeRunSchema = z.strictObject({
  ...routeRunSummarySchema.shape,
  entries: z.array(routeRunEntrySchema),
});
export type RouteRun = z.infer<typeof routeRunSchema>;

/** The codes of the endpoints of runs. */
export const routeRunErrorCodes = [
  /** No run has this identifier. */
  'planning.run-unknown',
] as const;
export type RouteRunErrorCode = (typeof routeRunErrorCodes)[number];
