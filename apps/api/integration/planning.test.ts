import { Logger } from '@nestjs/common';
import {
  errorEnvelopeSchema,
  type PlannedRoute,
  type RouteRequest,
  type RouteResponse,
  stopCandidateId,
} from '@promenade/contracts';
import { type NodeCoordinates, readNodeCoordinates } from '@promenade/geo';
import { currentPlannerConfig } from '@promenade/planner/config';
import { type PedestrianGraph, readGraph, readMatrix } from '@promenade/routing';
import { verifyRoute } from '@promenade/verifier';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { PublishedCity } from '../src/modules/places/index.ts';
import { PLANNING_API, type PlanningApi } from '../src/modules/planning/index.ts';
import { loadCity } from '../src/modules/planning/internal/loaded-cities.ts';
import { defaultPlanningSettings } from '../src/modules/planning/internal/planning.settings.ts';
import { breakIdAt, prepareRequest } from '../src/modules/planning/internal/prepare-request.ts';
import { rebuildOption } from '../src/modules/planning/internal/rebuild-option.ts';
import { breakingPlannerPool } from '../src/modules/planning/internal/testing/breaking-planner.ts';
import { ApiError } from '../src/platform/http/index.ts';
import { PlannerPool } from '../src/platform/planner-pool/index.ts';
import {
  answered,
  ask,
  type FixedTown,
  publishFixedTown,
  routesOf,
  rowsIn,
  type RunningPlanning,
  townRequest as requestIn,
  TUESDAY_MORNING,
} from './planning-fixed-town.ts';

/**
 * `POST /api/routes/requests` against the Postgres and the object storage of
 * the compose environment, over the published version of the fixed town, with
 * the real planner pool: the "Lane done when" of the planning module of
 * S1.1-07.
 *
 * The count of costly requests is a stand-in here, so that what the module
 * asks of it is seen; `planning-limits.test.ts` runs the same endpoint with
 * the real count.
 */
let fixed: FixedTown;
let api: RunningPlanning;
let town: PublishedCity;
let graph: PedestrianGraph;
let nodes: NodeCoordinates;
let database: Client;

const townRequest = (change: Partial<RouteRequest> = {}): RouteRequest => requestIn(town, change);
/** The stand-in that counts: this file starts the API with it. */
function costly() {
  if (api.costly === null) throw new Error('The API of this file counts with a stand-in.');
  return api.costly;
}
const count = (table: Parameters<typeof rowsIn>[1]): Promise<number> => rowsIn(database, table);

beforeAll(async () => {
  fixed = await publishFixedTown();
  ({ town, database } = fixed);
  api = await fixed.start();
  graph = readGraph(town.graph, 'foot');
  nodes = readNodeCoordinates(town.nodes, graph.nodeCount);
}, 120_000);

afterAll(async () => {
  await fixed.close();
});

describe('a Route request in the fixed town', () => {
  it('sent with no token gets two or three verified options whose legs carry their walking lines, and creates no person record', async () => {
    const request = townRequest();

    const response = await answered(await ask(api, request));

    const routes = routesOf(response);
    expect(routes.length).toBeGreaterThanOrEqual(2);
    expect(routes.length).toBeLessThanOrEqual(3);
    expect(routes.map(({ route }) => route.optionNumber)).toEqual(routes.map((_, index) => index));
    expect(new Set(routes.map(({ route }) => route.character)).size).toBe(routes.length);
    expect(response.versions).toEqual({
      cityVersion: { cityId: town.manifest.cityId, versionId: town.manifest.versionId },
      scoreVersions: town.manifest.scoreVersions,
      plannerConfigId: currentPlannerConfig.id,
    });

    // Verified once more here, by the verifier itself, against the problem of the request.
    const { problem } = prepareRequest({
      request,
      startAt: response.startAt,
      city: loadCity(town, 'foot'),
      settings: defaultPlanningSettings,
      config: currentPlannerConfig,
    });
    for (const { route, legLines } of routes) {
      expect(verifyRoute({ ...problem, optionNumber: route.optionNumber }, route)).toEqual([]);
      expect(route.stops.length).toBeGreaterThan(0);
      expect(legLines).toHaveLength(route.legs.length);
    }

    // Every Place a stop names is told, in ascending order of identifier.
    const named = new Set(
      routes.flatMap(({ route }) =>
        route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
      ),
    );
    expect(response.places.map((place) => place.placeId)).toEqual([...named].sort());

    // A Route asked for is no remembered action (ADR-0019, point 1).
    expect(await count('identity.person')).toBe(0);
  });

  it('asked for ten times gets identical options (RTE-8, NFR-2)', async () => {
    const first = await answered(await ask(api, townRequest()));
    const same = (response: RouteResponse): string =>
      JSON.stringify([response.answer, response.places, response.versions, response.startAt]);

    const took: number[] = [];
    for (let run = 1; run < 10; run += 1) {
      const began = performance.now();
      const again = await answered(await ask(api, townRequest()));
      took.push(performance.now() - began);

      expect(same(again)).toBe(same(first));
    }

    took.sort((a, b) => a - b);
    // For the report of the step: what one Route request takes on the fixed town.
    console.info(
      `A Route request on the fixed town: median ${took[4]?.toFixed(0) ?? '?'} ms, slowest ${took.at(-1)?.toFixed(0) ?? '?'} ms of nine.`,
    );
  });

  it('answers "another option" with the same Route for the same number', async () => {
    const first = routesOf(await answered(await ask(api, townRequest())));

    for (const offered of first) {
      const one = await answered(
        await ask(api, townRequest({ optionNumber: offered.route.optionNumber })),
      );
      // Number 0 asks for the first options; any other for that one option.
      if (offered.route.optionNumber === 0) expect(routesOf(one)).toEqual(first);
      else expect(routesOf(one)).toEqual([offered]);
    }
  });

  it('says what to relax when nothing fits', async () => {
    const response = await answered(await ask(api, townRequest({ durationSeconds: 60 })));

    if (response.answer.outcome !== 'infeasible') throw new Error('A minute holds no Route.');
    expect(response.answer.relaxations[0]?.relax).toBe('time-budget');
    expect(response.places).toEqual([]);
  });
});

describe('the walking line of every leg (RTE-19)', () => {
  /** The nodes of the graph that stand at a position, by the position as the line writes it. */
  let nodesAt: Map<string, number[]>;
  const key = (position: readonly number[]): string => `${position[0]} ${position[1]}`;

  beforeAll(() => {
    nodesAt = new Map();
    for (let node = 0; node < nodes.nodeCount; node += 1) {
      const at = key([
        (nodes.longitudeE7[node] ?? 0) / 10_000_000,
        (nodes.latitudeE7[node] ?? 0) / 10_000_000,
      ]);
      nodesAt.set(at, [...(nodesAt.get(at) ?? []), node]);
    }
  });

  function joined(from: number, to: number): boolean {
    for (let edge = graph.firstOut[from] ?? 0; edge < (graph.firstOut[from + 1] ?? 0); edge += 1) {
      if (graph.head[edge] === to) return true;
    }
    return false;
  }

  it('begins at its stop, ends at the next one and follows edges of the graph', async () => {
    const request = townRequest();
    const response = await answered(await ask(api, request));
    const whereOf = new Map(response.places.map((place) => [place.placeId, place.location]));
    const door = request.start.kind === 'point' ? request.start : null;
    if (door === null) throw new Error('The request starts at a point.');

    let positions = 0;
    for (const { route, legLines } of routesOf(response)) {
      // Where each leg begins and ends: the start, every stop in order, the finish.
      const ends = [
        door,
        ...route.stops.map((stop) =>
          stop.type === 'place' ? whereOf.get(stop.placeId) : undefined,
        ),
        door,
      ];

      legLines.forEach((line, leg) => {
        const [from, to] = [ends[leg], ends[leg + 1]];
        // A Break names no Place; its line is held to the graph below like any other.
        if (from !== undefined) expect(line[0]).toEqual([from.longitude, from.latitude]);
        if (to !== undefined) expect(line.at(-1)).toEqual([to.longitude, to.latitude]);

        for (let index = 0; index + 1 < line.length; index += 1) {
          const [here, next] = [line[index] ?? [], line[index + 1] ?? []];
          const [fromNodes, toNodes] = [nodesAt.get(key(here)) ?? [], nodesAt.get(key(next)) ?? []];
          // Every position is a node of the graph, and every step an edge of it —
          // or no step at all, for a leg that goes nowhere.
          expect(fromNodes.length).toBeGreaterThan(0);
          expect(toNodes.length).toBeGreaterThan(0);
          expect(
            key(here) === key(next) || fromNodes.some((a) => toNodes.some((b) => joined(a, b))),
          ).toBe(true);
          positions += 1;
        }
      });

      // One leg ends where the next begins.
      for (let leg = 0; leg + 1 < legLines.length; leg += 1) {
        expect(legLines[leg]?.at(-1)).toEqual(legLines[leg + 1]?.[0]);
      }
    }
    expect(positions).toBeGreaterThan(20);
  });

  it('is the same on every repetition', async () => {
    const lines = async (): Promise<string> =>
      JSON.stringify(
        routesOf(await answered(await ask(api, townRequest()))).map((one) => one.legLines),
      );
    const first = await lines();

    for (let run = 1; run < 10; run += 1) expect(await lines()).toBe(first);
  });

  it('leads a Party that rules out stairs along paths without them', async () => {
    const response = await answered(
      await ask(
        api,
        townRequest({
          members: [
            { memberId: 'member-1', interests: [], dealbreakers: ['no-stairs'], pace: 'normal' },
          ],
        }),
      ),
    );

    for (const { legLines } of routesOf(response)) {
      for (const line of legLines) {
        for (let index = 0; index + 1 < line.length; index += 1) {
          const [fromNodes, toNodes] = [
            nodesAt.get(key(line[index] ?? [])) ?? [],
            nodesAt.get(key(line[index + 1] ?? [])) ?? [],
          ];
          const stairsOnly = fromNodes.every((a) =>
            toNodes.every((b) => {
              let plain = false;
              for (
                let edge = graph.firstOut[a] ?? 0;
                edge < (graph.firstOut[a + 1] ?? 0);
                edge += 1
              ) {
                if (graph.head[edge] === b && ((graph.flags[edge] ?? 0) & 1) === 0) plain = true;
              }
              return !plain;
            }),
          );
          expect(key(line[index] ?? []) === key(line[index + 1] ?? []) || !stairsOnly).toBe(true);
        }
      }
    }
  });
});

describe('what is stored with a Route offered (§3.4)', () => {
  it('is the request, the versions and every option, and nothing of who asked', async () => {
    const before = await count('planning.route_request');
    const request = townRequest();

    const response = await answered(await ask(api, request));

    expect(await count('planning.route_request')).toBe(before + 1);
    const { rows } = await database.query<Record<string, unknown>>(
      'select * from planning.route_request where request_id = $1',
      [response.requestId],
    );
    expect(rows[0]).toMatchObject({
      request_id: response.requestId,
      city_id: town.manifest.cityId,
      city_version_id: town.manifest.versionId,
      score_versions: town.manifest.scoreVersions,
      planner_config_id: currentPlannerConfig.id,
      request,
      settings: defaultPlanningSettings,
      start_at: String(TUESDAY_MORNING),
      outcome: 'options',
    });
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
      'city_id',
      'city_version_id',
      'created_at',
      'outcome',
      'plan_millis',
      'planner_config_id',
      'prepare_millis',
      'request',
      'request_id',
      'score_versions',
      'settings',
      'start_at',
      'total_millis',
    ]);

    const stored = await api.app
      .get<PlanningApi>(PLANNING_API)
      .storedRouteRequest(response.requestId);
    expect(
      stored?.routes.map(({ optionNumber, route, legLines }) => ({
        optionNumber,
        route,
        legLines,
      })),
    ).toEqual(
      routesOf(response).map(({ route, legLines }) => ({
        optionNumber: route.optionNumber,
        route,
        legLines,
      })),
    );
    for (const offered of stored?.routes ?? []) expect(offered.checkedAt).toBe(response.checkedAt);
  });

  it('is enough to rebuild the same option offline: the record, and the files of the version it names', async () => {
    // "Now": the instant is read from the clock of the server, and only the record holds it.
    const response = await answered(
      await ask(api, townRequest({ when: { kind: 'now' }, durationSeconds: 2 * 3600 })),
    );
    const stored = await api.app
      .get<PlanningApi>(PLANNING_API)
      .storedRouteRequest(response.requestId);
    if (stored === null) throw new Error('The request was stored.');
    expect(stored.startAt).toBe(response.startAt);
    expect(Math.abs(stored.startAt - Date.now() / 1000)).toBeLessThan(60);
    // The numbers the request was turned into a problem with are part of the record.
    expect(stored.settings).toEqual(defaultPlanningSettings);

    // From here on nothing is asked of the API, of the database or of a clock: a
    // planner pool of the test's own, the record as it came out of the database,
    // and the bytes of the version.
    const pool = new PlannerPool({ size: 1, queueLength: 0, timeoutSeconds: 60 });
    try {
      const options = stored.outcome === 'options' ? stored.routes : [];
      expect(options.length).toBe(
        response.answer.outcome === 'options' ? response.answer.routes.length : 0,
      );
      for (const offered of options) {
        const rebuilt = await rebuildOption({
          stored,
          optionNumber: offered.optionNumber,
          version: town,
          plan: (problem) => pool.plan(problem, stored.settings.sparesPerStop),
        });

        expect(rebuilt).toEqual({
          kind: 'offered',
          offered: { route: offered.route, legLines: offered.legLines, travel: offered.travel },
        });
      }
      // The town at night may hold no Route; the record of the morning request does.
      const morning = await answered(await ask(api, townRequest()));
      const kept = await api.app
        .get<PlanningApi>(PLANNING_API)
        .storedRouteRequest(morning.requestId);
      if (kept === null) throw new Error('The request was stored.');
      expect(kept.routes.length).toBeGreaterThanOrEqual(2);
      for (const offered of kept.routes) {
        const rebuilt = await rebuildOption({
          stored: kept,
          optionNumber: offered.optionNumber,
          version: town,
          plan: (problem) => pool.plan(problem, kept.settings.sparesPerStop),
        });
        expect(rebuilt).toEqual({
          kind: 'offered',
          offered: { route: offered.route, legLines: offered.legLines, travel: offered.travel },
        });
      }
    } finally {
      await pool.close();
    }
  });

  it('counts the request in the unit of work that stores it, and neither stores nor counts a refused one', async () => {
    const stored = await count('planning.route_request');
    const calls = costly().calls.length;

    await answered(await ask(api, townRequest()));
    expect(costly().calls.slice(calls)).toEqual(['check route-request', 'count route-request']);
    expect(await count('planning.route_request')).toBe(stored + 1);

    // Refused: an unknown pinned Place. Checked, never counted, never stored.
    const refused = await ask(api, townRequest({ pinnedPlaceIds: ['no-such-place'] }));
    expect(errorEnvelopeSchema.parse(await refused.json()).error.code).toBe(
      'planning.unknown-place',
    );
    expect(costly().calls.slice(calls + 2)).toEqual(['check route-request']);
    expect(await count('planning.route_request')).toBe(stored + 1);

    // Refused by the count itself, inside the unit of work: the request is rolled back.
    costly().refuseCount = new ApiError('request.too-many', 'Too many Route requests.', {
      retryAfterSeconds: 30,
    });
    const over = await ask(api, townRequest());
    costly().refuseCount = null;
    expect(over.status).toBe(429);
    expect(await count('planning.route_request')).toBe(stored + 1);
  });
});

describe('a planner that returns a breaking Route (RTE-6)', () => {
  it('is never answered: the endpoint leaves the Route out, stores none of it and logs the incident', async () => {
    const sound = routesOf(await answered(await ask(api, townRequest())));
    expect(sound.length).toBeGreaterThanOrEqual(2);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    // The same API with a deliberately broken planner in the threads of its pool:
    // the Route of option 1 comes back with legs that take no time.
    const broken = await fixed.start({ pool: breakingPlannerPool([1]) });
    try {
      const response = await answered(await ask(broken, townRequest()));

      expect(routesOf(response)).toEqual([sound[0]]);
      const stored = await broken.app
        .get<PlanningApi>(PLANNING_API)
        .storedRouteRequest(response.requestId);
      expect(stored?.routes.map((route) => route.optionNumber)).toEqual([0]);

      const incident = JSON.parse(String(error.mock.calls.at(-1)?.[0])) as {
        incident: string;
        requestId: string;
        options: { optionNumber: number; reasons: string[] }[];
      };
      expect(incident.incident).toBe('planned-route-not-offered');
      expect(incident.requestId).toBe(response.requestId);
      expect(incident.options.map((option) => option.optionNumber)).toEqual([1]);
      expect(incident.options[0]?.reasons).toContain('leg-time-mismatch');

      // Asked for by its number, the broken option is no option.
      const alone = await answered(await ask(broken, townRequest({ optionNumber: 1 })));
      expect(alone.answer).toEqual({ outcome: 'no-further-option' });
    } finally {
      await broken.app.close();
      error.mockRestore();
    }
  });

  it('is never answered when every Route breaks: the request is answered as one with no Route', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const offered = await count('planning.offered_route');
    const broken = await fixed.start({ pool: breakingPlannerPool([0, 1, 2]) });
    try {
      const response = await answered(await ask(broken, townRequest()));

      expect(response.answer).toEqual({
        outcome: 'infeasible',
        reason: 'nothing-fits',
        relaxations: [],
      });
      expect(response.places).toEqual([]);
      expect(await count('planning.offered_route')).toBe(offered);
    } finally {
      await broken.app.close();
      error.mockRestore();
    }
  });
});

describe('the Places of the fixed town in a Route', () => {
  it('a Break is planned where the person asks for one, and its line leads to where it is taken', async () => {
    const response = await answered(await ask(api, townRequest({ break: 'requested' })));

    for (const { route, legLines } of routesOf(response)) {
      const index = route.stops.findIndex((stop) => stop.type === 'break');
      expect(index).toBeGreaterThan(-1);
      const stop = route.stops[index];
      if (stop === undefined) continue;
      // A Break is taken at a Place of the town, and the answer says which.
      const at = town.places.find((place) => breakIdAt(place.placeId) === stopCandidateId(stop));
      expect(legLines[index]?.at(-1)).toEqual([at?.location.longitude, at?.location.latitude]);
      expect(response.breaks).toContainEqual({
        breakId: stopCandidateId(stop),
        placeId: at?.placeId,
      });
      expect(response.places.map((place) => place.placeId)).toContain(at?.placeId);
    }
  });

  it('never holds lodging, a Place shown near a Route only, or a kind left out by default', async () => {
    const response = await answered(await ask(api, townRequest({ durationSeconds: 6 * 3600 })));

    for (const place of response.places) {
      expect(place.role).toBe('stop');
      const inVersion = town.places.find((one) => one.placeId === place.placeId);
      expect(inVersion?.excludedByDefault).toBe(false);
    }
  });

  it('reads its network from the files of the version: the matrix names every Place', () => {
    expect(readMatrix(town.matrix, 'foot').placeCount).toBe(town.places.length);
  });
});

describe('the outing a local would walk in the fixed town (S1.1-11)', () => {
  /** The Places a Route stops at, in order; its Breaks are not Places of it. */
  const placesOf = (route: PlannedRoute): string[] =>
    route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : []));
  const firstOption = async (change: Partial<RouteRequest>): Promise<PlannedRoute> => {
    const [first] = routesOf(await answered(await ask(api, townRequest(change))));
    if (first === undefined) throw new Error('The town has Routes, and none was offered.');
    return first.route;
  };

  it('gives first options for "Main sights" and "Off the beaten path" that differ in a third of their Places at least', async () => {
    const main = placesOf(await firstOption({ unusualPercent: 0 }));
    const off = placesOf(await firstOption({ unusualPercent: 100 }));
    const onlyIn = (one: string[], other: string[]) =>
      one.filter((placeId) => !other.includes(placeId)).length;

    expect(main.length).toBeGreaterThan(0);
    expect(off.length).toBeGreaterThan(0);
    expect(onlyIn(main, off) * 3).toBeGreaterThanOrEqual(main.length);
    expect(onlyIn(off, main) * 3).toBeGreaterThanOrEqual(off.length);
  });

  it('goes inside at least once in an option of three hours with going inside allowed and a museum within reach', async () => {
    const insidePlaceIds = new Set(
      town.places.filter((place) => place.experience === 'inside').map((place) => place.placeId),
    );
    expect(insidePlaceIds.size).toBeGreaterThan(0);

    const routes = routesOf(await answered(await ask(api, townRequest({ goInside: true }))));
    const inside = routes.filter(({ route }) =>
      placesOf(route).some((placeId) => insidePlaceIds.has(placeId)),
    );
    expect(inside.length).toBeGreaterThan(0);
  });

  it('never opens a Route with a Place a minute from its start, and calls no Place of unknown popularity well or little known', async () => {
    const unknown = new Set(
      town.places.filter((place) => place.unknownPopularity).map((place) => place.placeId),
    );
    expect(unknown.size).toBeGreaterThan(0);

    for (const unusualPercent of [0, 50, 100]) {
      for (const { route } of routesOf(
        await answered(await ask(api, townRequest({ unusualPercent }))),
      )) {
        const first = route.stops.find((stop) => stop.type === 'place');
        if (first !== undefined) expect(first.arriveAt - route.startAt).toBeGreaterThan(60);
        for (const stop of route.stops) {
          if (stop.type !== 'place' || !unknown.has(stop.placeId)) continue;
          const features = stop.why.map((reason) => reason.feature);
          expect(features).not.toContain('popular');
          expect(features).not.toContain('off-the-beaten-path');
        }
      }
    }
  });
});
