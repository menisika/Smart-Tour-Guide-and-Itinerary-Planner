import fc from 'fast-check';

import type { JournalEnvelope } from '../journal.ts';
import {
  MAX_ROUTE_NAME_LENGTH,
  ROUTES_JOURNAL_STREAM,
  type RouteEntry,
  type RouteVersion,
  routeNameSchema,
} from '../saved-routes.ts';
import {
  planningVersionsArbitrary,
  plannedRouteArbitrary,
  routePlaceArbitrary,
  routeRequestArbitrary,
  routeViolationArbitrary,
} from './planning-arbitraries.ts';

const instant = fc.integer({ min: 1_000_000, max: 2_000_000_000 });
const uuid = fc.uuid({ version: 4 });

/**
 * A coordinate with at most five decimal places, so that it survives JSON
 * unchanged on every engine.
 */
const coordinate = (limit: number): fc.Arbitrary<number> =>
  fc.integer({ min: -limit * 100_000, max: limit * 100_000 }).map((value) => value / 100_000);

const walkingLine = fc.array(fc.tuple(coordinate(180), coordinate(90)), {
  minLength: 2,
  maxLength: 5,
});

/** Names a person may give a Route. */
export const routeNameArbitrary: fc.Arbitrary<string> = fc
  .string({ minLength: 1, maxLength: MAX_ROUTE_NAME_LENGTH })
  .filter((name) => routeNameSchema.safeParse(name).success);

/**
 * Versions of Routes that the schema accepts. They are shapes, not feasible
 * schedules: a version the planner made has every line and breaks nothing,
 * an edited one may miss a line and list violations.
 */
export const routeVersionArbitrary: fc.Arbitrary<RouteVersion> = plannedRouteArbitrary.chain(
  (route) =>
    fc.record({
      routeId: uuid,
      versionId: uuid,
      parentVersionId: fc.option(uuid, { nil: null }),
      createdAt: instant,
      requestId: uuid,
      request: routeRequestArbitrary,
      versions: planningVersionsArbitrary,
      checkedAt: instant,
      route: fc.constant(route),
      legLines: fc.array(
        route.origin === 'edited' ? fc.option(walkingLine, { nil: null }) : walkingLine,
        { minLength: route.legs.length, maxLength: route.legs.length },
      ),
      violations:
        route.origin === 'edited'
          ? fc.array(routeViolationArbitrary, { maxLength: 3 })
          : fc.constant([]),
      places: fc.uniqueArray(routePlaceArbitrary, {
        maxLength: 4,
        selector: (place) => place.placeId,
      }),
      breaks: fc.constant([]),
    }),
);

/** Entries about saved Routes, at the version a client writes today. */
export const routeEntryArbitrary: fc.Arbitrary<RouteEntry> = fc.oneof(
  fc.record({
    type: fc.constant('route.version-created' as const),
    version: fc.constant(1 as const),
    payload: fc.record({
      routeId: uuid,
      versionId: uuid,
      parentVersionId: fc.option(uuid, { nil: null }),
      createdAt: instant,
      requestId: uuid,
      optionNumber: fc.integer({ min: 0, max: 5 }),
    }),
  }),
  fc.record({
    type: fc.constant('route.renamed' as const),
    version: fc.constant(1 as const),
    payload: fc.record({
      routeId: uuid,
      name: fc.option(routeNameArbitrary, { nil: null }),
      renamedAt: instant,
    }),
  }),
  fc.record({
    type: fc.constant('route.deleted' as const),
    version: fc.constant(1 as const),
    payload: fc.record({ routeId: uuid, deletedAt: instant }),
  }),
);

/** An entry about saved Routes in the envelope of the journal, as a device sends it. */
export function routeEntryEnvelope(
  entry: RouteEntry,
  deviceId: string,
  sequence: number,
): JournalEnvelope {
  return { deviceId, stream: ROUTES_JOURNAL_STREAM, sequence, outingId: null, ...entry };
}

/**
 * The same versions for the same seed, on every machine: for a test that has
 * no generator of its own — of the device, of the API, of a tool.
 */
export function sampleRouteVersions(seed: number, count: number): RouteVersion[] {
  return fc.sample(routeVersionArbitrary, { seed, numRuns: count });
}

/** The same entries about saved Routes for the same seed, on every machine. */
export function sampleRouteEntries(seed: number, count: number): RouteEntry[] {
  return fc.sample(routeEntryArbitrary, { seed, numRuns: count });
}
