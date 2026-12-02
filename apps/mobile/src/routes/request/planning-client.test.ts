// @vitest-environment jsdom
import {
  CLIENT_VERSION_HEADER,
  routeRequestSchema,
  type RequestMember,
} from '@promenade/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { planningApi } from '../../api/planning';
import { buildRouteRequest, firstForm } from './request-form';
import { cityList, inTown, response, townMap } from './testing/answers';

const neutralMember: RequestMember = {
  memberId: 'me',
  interests: [],
  dealbreakers: [],
  pace: 'normal',
};

interface Asked {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
}

/** Answers every request with `body` and remembers what was asked. */
function answer(status: number, body: unknown): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    asked.push({
      url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    });
    return Promise.resolve(Response.json(body, { status }));
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the client of the planning API (ADR-0025, point 2)', () => {
  it('reads the cities and the map of a city at the addresses of contracts, stating its version', async () => {
    const asked = answer(200, cityList);
    expect(await planningApi.cities()).toEqual({ kind: 'ok', data: cityList });

    const second = answer(200, townMap);
    expect(await planningApi.cityMap('a town/with a slash')).toEqual({ kind: 'ok', data: townMap });

    expect(asked[0]).toMatchObject({ url: '/api/cities', method: 'GET' });
    expect(asked[0]?.headers.get(CLIENT_VERSION_HEADER)).toMatch(/^web\//);
    expect(second[0]?.url).toBe('/api/cities/a%20town%2Fwith%20a%20slash/map');
  });

  it('sends a Route request in the body, and no coordinate in the address', async () => {
    const built = buildRouteRequest(firstForm, {
      cityId: 'a-town',
      member: neutralMember,
      position: inTown,
      optionNumber: 0,
    });
    if (!built.ok) throw new Error('nothing was built');
    const asked = answer(201, response({ outcome: 'no-further-option' }));

    const answered = await planningApi.routes(built.request);

    expect(answered.kind).toBe('ok');
    expect(asked[0]).toMatchObject({ url: '/api/routes/requests', method: 'POST' });
    expect(asked[0]?.headers.get('content-type')).toBe('application/json');
    expect(routeRequestSchema.parse(asked[0]?.body)).toEqual(built.request);
    expect(asked[0]?.url).not.toMatch(/\d/);
  });

  it('over the limit, says the code and when to try again', async () => {
    answer(429, {
      error: { code: 'request.too-many', message: 'too many', retryAfterSeconds: 240 },
    });
    const built = buildRouteRequest(firstForm, {
      cityId: 'a-town',
      member: neutralMember,
      position: inTown,
      optionNumber: 0,
    });
    if (!built.ok) throw new Error('nothing was built');

    expect(await planningApi.routes(built.request)).toEqual({
      kind: 'refused',
      code: 'request.too-many',
      retryAfterSeconds: 240,
    });
  });

  it('says that the API cannot be reached, and throws nothing', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no network')));

    expect(await planningApi.cities()).toEqual({ kind: 'unreachable' });
  });

  it('passes on a signal, so that an answer nobody waits for is not read', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal('fetch', (_url: string, init: RequestInit = {}) => {
      signals.push(init.signal);
      return Promise.resolve(Response.json(cityList));
    });
    const abort = new AbortController();

    await planningApi.cities(abort.signal);

    expect(signals[0]).toBe(abort.signal);
  });
});
