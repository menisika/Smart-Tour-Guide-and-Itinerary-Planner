/**
 * Stored Route requests to save options of. An entry "Route version created"
 * names the request an option was offered in and the option's number, and
 * the server builds the version from what it stored; so before its scripts
 * the suite asks the API for a few Routes, in the first city with a
 * published version — in the pipeline, the fixed town. Each keeps its options
 * as offered, which the edits of a script start from (S1.2-02).
 */
import { randomUUID } from 'node:crypto';

import {
  type CityListing,
  citiesEndpoint,
  cityListSchema,
  type RouteEntry,
  routeActionEndpoint,
  routePageAddressEndpoint,
  routePageAddressSchema,
  type RouteRequest,
  routeRequestEndpoint,
  routeResponseSchema,
} from '@promenade/contracts';

import type { StoredRequest } from './entry-kind.ts';
import type { Person } from './people.ts';

/** A point inside a city: the middle of the first ring of its boundary. */
export function middleOf(city: CityListing): { latitude: number; longitude: number } {
  const ring = city.boundary.coordinates[0]?.[0] ?? [];
  if (ring.length === 0) throw new Error(`City ${city.cityId} has an empty boundary.`);
  const sum = ring.reduce(
    (total, [longitude, latitude]) => [total[0] + longitude, total[1] + latitude],
    [0, 0],
  );
  return { longitude: sum[0] / ring.length, latitude: sum[1] / ring.length };
}

/** Asks for `count` Route requests, from tomorrow morning on by the clock of Greenwich, and keeps those answered with options. */
export async function storeRouteRequests(
  baseUrl: string,
  client: string,
  count: number,
): Promise<StoredRequest[]> {
  const headers = { 'content-type': 'application/json', 'x-promenade-client': client };
  const listed = await fetch(`${baseUrl}${citiesEndpoint.path}`, { headers });
  const cities = cityListSchema.parse(await listed.json()).cities;
  const city = cities.find((item) => item.versionId !== null);
  if (city === undefined) {
    throw new Error(
      'No city has a published version. Publish the fixed town first: docker compose run --rm job fixed-city',
    );
  }
  const door = { kind: 'point', ...middleOf(city) } as const;

  const stored: StoredRequest[] = [];
  for (let index = 0; index < count; index += 1) {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 1);
    start.setUTCHours(9 + index, 0, 0, 0);
    const request: RouteRequest = {
      cityId: city.cityId,
      travelMode: 'foot',
      members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
      start: door,
      finish: door,
      when: { kind: 'at', startAt: start.getTime() / 1000 },
      durationSeconds: 3 * 3600,
      goInside: true,
      unusualPercent: 50,
      excludeUnknownHours: false,
      pinnedPlaceIds: [],
      requestedKindIds: [],
      break: 'auto',
      optionNumber: 0,
    };
    const answer = await fetch(`${baseUrl}${routeRequestEndpoint.path}`, {
      method: routeRequestEndpoint.method,
      headers,
      body: JSON.stringify(request),
    });
    const text = await answer.text();
    if (answer.status !== routeRequestEndpoint.status) {
      throw new Error(`A Route request was answered ${answer.status}: ${text.slice(0, 300)}`);
    }
    const response = routeResponseSchema.parse(JSON.parse(text));
    if (response.answer.outcome === 'options') {
      stored.push({
        requestId: response.requestId,
        options: response.answer.routes.length,
        grounds: response.answer.routes.map((offered) =>
          offered.travel === undefined
            ? null
            : { route: offered.route, problem: offered.travel.problem },
        ),
      });
    }
  }
  if (stored.length === 0) throw new Error('No Route request was answered with options.');
  return stored;
}

/**
 * Shares a Route for the scripts to copy (`CAT-1`): `sharer` saves option 0
 * of `request` straight, as the web build does, and the server gives the
 * address of its Route Page. The request comes back with the page.
 */
export async function shareRoute(
  baseUrl: string,
  client: string,
  sharer: Person,
  request: StoredRequest,
): Promise<StoredRequest> {
  const headers = {
    'content-type': 'application/json',
    'x-promenade-client': client,
    authorization: `Bearer ${sharer.token}`,
  };
  const routeId = randomUUID();
  const versionId = randomUUID();
  const saved: RouteEntry = {
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId,
      versionId,
      parentVersionId: null,
      createdAt: Math.floor(Date.now() / 1000),
      requestId: request.requestId,
      optionNumber: 0,
    },
  };
  const action = await fetch(`${baseUrl}${routeActionEndpoint.path}`, {
    method: routeActionEndpoint.method,
    headers,
    body: JSON.stringify(saved),
  });
  if (!action.ok) {
    throw new Error(
      `Saving the Route to share was answered ${action.status}: ${await action.text()}`,
    );
  }
  const address = await fetch(
    `${baseUrl}${routePageAddressEndpoint.path.replace(':routeId', routeId)}`,
    { headers },
  );
  if (!address.ok) {
    throw new Error(
      `The page of the shared Route was answered ${address.status}: ${await address.text()}`,
    );
  }
  const { pageId } = routePageAddressSchema.parse(await address.json());
  return { ...request, shared: { pageId, versionId } };
}
