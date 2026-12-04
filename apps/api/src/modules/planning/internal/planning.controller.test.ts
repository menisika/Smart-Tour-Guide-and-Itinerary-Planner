import {
  CLIENT_VERSION_HEADER,
  errorEnvelopeSchema,
  routeRequestEndpoint,
  type RouteResponse,
  routeResponseSchema,
} from '@promenade/contracts';
import { pointOfNode } from '@promenade/geo';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ApiError } from '../../../platform/http/index.ts';
import {
  PlannerPoolBusyError,
  PlannerTimedOutError,
} from '../../../platform/planner-pool/index.ts';
import { registeredRoutes } from '../../../testing/start-api.ts';
import { loadCity } from './loaded-cities.ts';
import { routeRequest } from './testing/requests.ts';
import { type RunningPlanningApi, startPlanningApi } from './testing/start-planning-api.ts';
import { onTheStreet, publishedTown } from './testing/town.ts';
import { poolOfPlan } from './testing/pool-of-plan.ts';

const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

let api: RunningPlanningApi;

beforeAll(async () => {
  api = await startPlanningApi();
});

afterAll(async () => {
  await api.app.close();
});

function post(body: unknown, headers: Record<string, string> = CLIENT): Promise<Response> {
  return fetch(`${api.baseUrl}${routeRequestEndpoint.path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function refused(response: Response): Promise<{ status: number; code: string }> {
  const envelope = errorEnvelopeSchema.parse(await response.json());
  return { status: response.status, code: envelope.error.code };
}

async function answered(response: Response): Promise<RouteResponse> {
  expect(response.status).toBe(routeRequestEndpoint.status);
  return routeResponseSchema.parse(await response.json());
}

describe('POST /api/routes/requests', () => {
  it('is bound to its endpoint of contracts', () => {
    expect(registeredRoutes(api.app)).toContain(
      `${routeRequestEndpoint.method} ${routeRequestEndpoint.path}`,
    );
  });

  it('answers a request sent with no token with two or three verified options and their lines', async () => {
    const response = await answered(await post(routeRequest()));

    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    expect(response.answer.routes.length).toBeGreaterThanOrEqual(2);
    expect(response.answer.routes.length).toBeLessThanOrEqual(3);
    expect(new Set(response.answer.routes.map(({ route }) => route.character)).size).toBe(
      response.answer.routes.length,
    );
    for (const { route, legLines } of response.answer.routes) {
      expect(legLines).toHaveLength(route.legs.length);
    }
  });

  it('counts the request for who sent it: no person, and the address the request came from', async () => {
    const before = api.costly.calls.length;

    await answered(await post(routeRequest()));

    expect(api.costly.calls.slice(before)).toEqual(['check route-request', 'count route-request']);
    expect(api.costly.callers.at(-1)).toEqual({
      personId: null,
      networkAddress: expect.stringContaining('127.0.0.1') as string,
    });
  });

  it('asks for the version of the client like every endpoint of a client', async () => {
    expect(await refused(await post(routeRequest(), {}))).toEqual({
      status: 400,
      code: 'client.version-missing',
    });
  });
});

describe('where a Route starts and ends (invariant 8 of §3.6)', () => {
  it("a start tagged as the person's position that carries exact coordinates instead of a cell is refused", async () => {
    const stored = api.requests.stored.length;
    const counted = api.costly.calls.length;
    const exact = { kind: 'cell', latitude: 1.000_012_3, longitude: 2.000_045_6 };

    for (const start of [
      exact,
      // Exact coordinates beside a cell, and a cell finer than a position may be sent as.
      { kind: 'cell', centerLatitude: 1, centerLongitude: 2, sizeMeters: 120, ...onTheStreet(3) },
      { kind: 'cell', centerLatitude: 1, centerLongitude: 2, sizeMeters: 5 },
      { kind: 'cell', centerLatitude: 1, centerLongitude: 2 },
    ]) {
      expect(await refused(await post({ ...routeRequest(), start }))).toEqual({
        status: 400,
        code: 'request.invalid',
      });
    }

    // Nothing was planned, counted or kept of it.
    expect(api.requests.stored).toHaveLength(stored);
    expect(api.costly.calls).toHaveLength(counted);
  });

  it('a point picked on the map is accepted as picked', async () => {
    const picked = { kind: 'point', latitude: 1.000_012_3, longitude: 2.002_701_9 } as const;

    const response = await answered(await post(routeRequest({ start: picked })));

    // Stored as it was sent, and routed from the node nearest to it: the fourth of the street.
    expect(api.requests.stored.at(-1)?.request.start).toEqual(picked);
    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    const city = loadCity(publishedTown(), 'foot');
    const { latitude, longitude } = pointOfNode(city.nodes, 3);
    for (const { legLines } of response.answer.routes) {
      expect(legLines[0]?.[0]).toEqual([longitude, latitude]);
    }
  });

  it('a cell is accepted and routed from its centre', async () => {
    const centre = onTheStreet(510);
    const cell = {
      kind: 'cell',
      centerLatitude: centre.latitude,
      centerLongitude: centre.longitude,
      sizeMeters: 150,
    } as const;

    const response = await answered(
      await post(routeRequest({ start: cell, finish: cell, durationSeconds: 3000 })),
    );

    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    const city = loadCity(publishedTown(), 'foot');
    const { latitude, longitude } = pointOfNode(city.nodes, 5);
    for (const { legLines } of response.answer.routes) {
      expect(legLines[0]?.[0]).toEqual([longitude, latitude]);
      expect(legLines.at(-1)?.at(-1)).toEqual([longitude, latitude]);
    }
  });
});

describe('every error of the endpoint is a stable code', () => {
  it('a Travel Mode that is not offered yet', async () => {
    for (const travelMode of ['bicycle', 'car']) {
      expect(await refused(await post({ ...routeRequest(), travelMode }))).toEqual({
        status: 422,
        code: 'planning.travel-mode-not-offered',
      });
    }
  });

  it('a body of the wrong shape, as on every endpoint', async () => {
    expect(await refused(await post([]))).toEqual({ status: 400, code: 'request.invalid' });
    expect(await refused(await post({ ...routeRequest(), surprise: true }))).toEqual({
      status: 400,
      code: 'request.invalid',
    });
  });

  it('a member listed twice: planning.invalid-request, never an unexpected error', async () => {
    const [member] = routeRequest().members;

    expect(await refused(await post(routeRequest({ members: [member, member] as never })))).toEqual(
      {
        status: 400,
        code: 'planning.invalid-request',
      },
    );
  });

  it('a Dealbreaker listed twice is folded, and the request is answered', async () => {
    const response = await post(
      routeRequest({
        members: [
          {
            memberId: 'member-1',
            interests: [],
            dealbreakers: ['no-alcohol', 'no-alcohol'],
            pace: 'normal',
          },
        ],
      }),
    );

    expect(response.status).toBe(201);
  });

  it('a city that is unknown or has no published version', async () => {
    expect(await refused(await post(routeRequest({ cityId: 'another-town' })))).toEqual({
      status: 422,
      code: 'planning.city-not-published',
    });
  });

  it('a start outside any city with data', async () => {
    const away = { kind: 'point', latitude: 1.5, longitude: 2.5 } as const;

    expect(await refused(await post(routeRequest({ start: away })))).toEqual({
      status: 422,
      code: 'planning.outside-any-city',
    });
  });

  it('a pinned Place the city does not hold', async () => {
    expect(await refused(await post(routeRequest({ pinnedPlaceIds: ['nowhere'] })))).toEqual({
      status: 422,
      code: 'planning.unknown-place',
    });
  });

  it('too many Route requests, with when to try again', async () => {
    api.costly.refuseCheck = new ApiError('request.too-many', 'Too many Route requests.', {
      retryAfterSeconds: 90,
    });

    const response = await post(routeRequest());
    api.costly.refuseCheck = null;

    expect(response.headers.get('retry-after')).toBe('90');
    expect(await refused(response)).toEqual({ status: 429, code: 'request.too-many' });
  });

  it('every planning thread taken: server.busy', async () => {
    const busy = await startPlanningApi({
      pool: poolOfPlan(() => Promise.reject(new PlannerPoolBusyError())),
    });
    try {
      const response = await fetch(`${busy.baseUrl}${routeRequestEndpoint.path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...CLIENT },
        body: JSON.stringify(routeRequest()),
      });

      expect(await refused(response)).toEqual({ status: 503, code: 'server.busy' });
    } finally {
      await busy.app.close();
    }
  });

  it('a plan past the limit: planning.timed-out, and no Route', async () => {
    const slow = await startPlanningApi({
      pool: poolOfPlan(() => Promise.reject(new PlannerTimedOutError(10))),
    });
    try {
      const response = await fetch(`${slow.baseUrl}${routeRequestEndpoint.path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...CLIENT },
        body: JSON.stringify(routeRequest()),
      });

      expect(await refused(response)).toEqual({ status: 503, code: 'planning.timed-out' });
    } finally {
      await slow.app.close();
    }
  });
});
