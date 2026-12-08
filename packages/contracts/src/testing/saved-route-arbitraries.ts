import fc from 'fast-check';

import type { JournalEnvelope } from '../journal.ts';
import type { EntryEdit, RouteChange, StopRef } from '../planning-editing.ts';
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
const placeId = fc.stringMatching(/^place-[a-z0-9]{1,8}$/);
const index = fc.integer({ min: 0, max: 20 });

const stopRefArbitrary: fc.Arbitrary<StopRef> = fc.oneof(
  placeId.map((id): StopRef => ({ type: 'place', placeId: id })),
  fc.stringMatching(/^break-[a-z0-9]{1,8}$/).map((id): StopRef => ({ type: 'break', breakId: id })),
);

/** The edits an entry states: one computed on the device, or the adoption of one the server computed. */
const entryEditArbitrary: fc.Arbitrary<EntryEdit> = fc.oneof(
  stopRefArbitrary.map((stop): EntryEdit => ({ op: 'remove', stop })),
  fc
    .tuple(stopRefArbitrary, index)
    .map(([stop, toIndex]): EntryEdit => ({ op: 'move', stop, toIndex })),
  placeId.map((id): EntryEdit => ({ op: 'pin', placeId: id })),
  placeId.map((id): EntryEdit => ({ op: 'unpin', placeId: id })),
  fc
    .tuple(placeId, placeId)
    .map(([id, withPlaceId]): EntryEdit => ({ op: 'replace', placeId: id, withPlaceId })),
  uuid.map((editId): EntryEdit => ({ op: 'adopt', editId })),
);

/** The summaries of a change that a version of the history shows. */
const routeChangeArbitrary: fc.Arbitrary<RouteChange> = fc.oneof(
  stopRefArbitrary.map((stop): RouteChange => ({ change: 'removed', stop })),
  fc
    .tuple(stopRefArbitrary, index)
    .map(([stop, toIndex]): RouteChange => ({ change: 'moved', stop, toIndex })),
  placeId.map((id): RouteChange => ({ change: 'pinned', placeId: id })),
  placeId.map((id): RouteChange => ({ change: 'unpinned', placeId: id })),
  fc
    .tuple(placeId, placeId)
    .map(([id, withPlaceId]): RouteChange => ({ change: 'replaced', placeId: id, withPlaceId })),
  fc
    .tuple(placeId, index)
    .map(([id, atIndex]): RouteChange => ({ change: 'added', placeId: id, atIndex })),
  fc
    .tuple(placeId, index)
    .map(([id, atIndex]): RouteChange => ({ change: 'custom-added', placeId: id, atIndex })),
  fc.constant<RouteChange>({ change: 'rebuilt' }),
);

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
  (route): fc.Arbitrary<RouteVersion> =>
    fc
      .record({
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
            : fc.constant<RouteVersion['violations']>([]),
        places: fc.uniqueArray(routePlaceArbitrary, {
          maxLength: 4,
          selector: (place) => place.placeId,
        }),
        breaks: fc.constant<RouteVersion['breaks']>([]),
        // An edited version says what it changed; one saved before S1.2-02 does not.
        change:
          route.origin === 'edited'
            ? fc.option(routeChangeArbitrary, { nil: undefined })
            : fc.constant(undefined),
      })
      .map(({ change, ...version }): RouteVersion =>
        change === undefined || version.parentVersionId === null ? version : { ...version, change },
      ),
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
    type: fc.constant('route.version-edited' as const),
    version: fc.constant(1 as const),
    payload: fc.record({
      routeId: uuid,
      versionId: uuid,
      parentVersionId: uuid,
      createdAt: instant,
      edit: entryEditArbitrary,
      result: fc.record({
        stops: fc.array(stopRefArbitrary, { maxLength: 6 }),
        finishAt: instant,
      }),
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
  fc.record({
    type: fc.constant('route.copied' as const),
    version: fc.constant(1 as const),
    payload: fc.record({
      routeId: uuid,
      versionId: uuid,
      requestId: uuid,
      createdAt: instant,
      pageId: uuid,
      sourceVersionId: uuid,
    }),
  }),
);

/**
 * Versions whose Places are those of their stops, in the Travel Mode asked for: every stop that is a Place
 * has its Place, and a Break has its Venue or, now and then, none — what a
 * Route is handed over and shared from (`EDT-9`, `EDT-7`).
 */
export const coherentRouteVersionArbitrary: fc.Arbitrary<RouteVersion> =
  routeVersionArbitrary.chain((version) => {
    const { stops } = version.route;
    return fc
      .tuple(
        fc.array(routePlaceArbitrary, { minLength: stops.length, maxLength: stops.length }),
        fc.array(fc.boolean(), { minLength: stops.length, maxLength: stops.length }),
      )
      .map(([made, venues]): RouteVersion => {
        const places = new Map<string, RouteVersion['places'][number]>();
        const breaks = new Map<string, string>();
        stops.forEach((stop, at) => {
          const place = made[at];
          if (place === undefined) return;
          if (stop.type === 'place') {
            if (!places.has(stop.placeId))
              places.set(stop.placeId, { ...place, placeId: stop.placeId });
            return;
          }
          if (venues[at] !== true || breaks.has(stop.breakId)) return;
          const venueId = `venue-${stop.breakId}`;
          places.set(venueId, { ...place, placeId: venueId });
          breaks.set(stop.breakId, venueId);
        });
        const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
        return {
          ...version,
          // A Route is planned in the Travel Mode it was asked for.
          route: { ...version.route, travelMode: version.request.travelMode },
          places: [...places.values()].sort((a, b) => byId(a.placeId, b.placeId)),
          breaks: [...breaks]
            .map(([breakId, placeId]) => ({ breakId, placeId }))
            .sort((a, b) => byId(a.breakId, b.breakId)),
        };
      });
  });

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

/** The same versions whose stops have their Places, for the same seed, on every machine. */
export function sampleCoherentRouteVersions(seed: number, count: number): RouteVersion[] {
  return fc.sample(coherentRouteVersionArbitrary, { seed, numRuns: count });
}

/** The same entries about saved Routes for the same seed, on every machine. */
export function sampleRouteEntries(seed: number, count: number): RouteEntry[] {
  return fc.sample(routeEntryArbitrary, { seed, numRuns: count });
}
