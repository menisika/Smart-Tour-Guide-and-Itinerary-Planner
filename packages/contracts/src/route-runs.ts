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

/**
 * How one option of a request of a run reads by numbers (S1.1-11), counted
 * from the request and its answer as they were stored, so that a run stored
 * before the measures existed has them too. Breaks are not stops here.
 */
export const routeOptionMeasuresSchema = z.strictObject({
  optionNumber: z.int().min(0),
  /** From leaving the start to reaching the finish, in whole per cent of the time asked for. */
  timeUsedPercent: z.int().min(0),
  /** The Places the option stops at. */
  stopCount: z.int().min(0),
  /** Stops per hour from the start to the finish, in tenths: 25 is two and a half an hour. */
  stopsPerHourTenths: z.int().min(0),
  /** The stops visited inside, in whole per cent of the stops; 0 for an option with none. */
  insidePercent: z.int().min(0).max(100),
  /**
   * The stops whose Place another option of the same answer also holds, in
   * whole per cent of the stops; 0 for an option with none.
   */
  repeatedPercent: z.int().min(0).max(100),
});
export type RouteOptionMeasures = z.infer<typeof routeOptionMeasuresSchema>;

/** A request of a run as the page reads it: as stored, with the measures of each option offered. */
export const measuredRouteRunEntrySchema = z.strictObject({
  ...routeRunEntrySchema.shape,
  /** One per option offered, in the order of the options; empty when none was. */
  measures: z.array(routeOptionMeasuresSchema),
});
export type MeasuredRouteRunEntry = z.infer<typeof measuredRouteRunEntrySchema>;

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
  entries: z.array(measuredRouteRunEntrySchema),
});
export type RouteRun = z.infer<typeof routeRunSchema>;

/** The codes of the endpoints of runs. */
export const routeRunErrorCodes = [
  /** No run has this identifier. */
  'planning.run-unknown',
] as const;
export type RouteRunErrorCode = (typeof routeRunErrorCodes)[number];
