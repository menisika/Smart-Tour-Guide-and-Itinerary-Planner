/**
 * Stored Route requests to save options of. An entry "Route version created"
 * names the request an option was offered in and the option's number, and
 * the server builds the version from what it stored; so before its scripts
 * the suite asks the API for a few Routes, in the first city with a
 * published version — in the pipeline, the fixed town. Each keeps its options
 * as offered, which the edits of a script start from (S1.2-02).
 */
import {
  type CityListing,
  citiesEndpoint,
  cityListSchema,
  type RouteRequest,
  routeRequestEndpoint,
  routeResponseSchema,
} from '@promenade/contracts';

import type { StoredRequest } from './entry-kind.ts';

/** A point inside a city: the middle of the first ring of its boundary. */
function middleOf(city: CityListing): { latitude: number; longitude: number } {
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
