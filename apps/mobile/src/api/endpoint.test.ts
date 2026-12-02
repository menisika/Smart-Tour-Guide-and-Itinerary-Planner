// @vitest-environment jsdom
import {
  cityMapEndpoint,
  type CityMapAddress,
  compatibilityEndpoint,
  routeRequestEndpoint,
} from '@promenade/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { callApi } from './client';
import { askEndpoint, pathOf } from './endpoint';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const address: CityMapAddress = {
  cityId: 'town',
  versionId: 'v1',
  archiveUrl: 'https://files.example.test/town.pmtiles',
  attribution: '© OpenStreetMap',
};

describe('asking an endpoint of contracts', () => {
  it('fills the parameters of the path, and escapes them', () => {
    expect(pathOf(cityMapEndpoint, { cityId: 'old town/1' })).toBe(
      '/api/cities/old%20town%2F1/map',
    );
    expect(pathOf(compatibilityEndpoint)).toBe('/api/compatibility');
  });

  it('sends the method, the path and the body of the definition, and parses the answer by its schema', async () => {
    const call = vi.fn<typeof callApi>(() => Promise.resolve(json(200, address)));

    const answer = await askEndpoint(cityMapEndpoint, { params: { cityId: 'town' } }, call, '');

    expect(answer).toEqual({ kind: 'ok', data: address });
    expect(call).toHaveBeenCalledWith('', '/api/cities/town/map', { method: 'GET' });
  });

  it('answers a refusal with its code and, over a limit, with when to try again', async () => {
    const call: typeof callApi = () =>
      Promise.resolve(
        json(429, { error: { code: 'request.too-many', message: 'x', retryAfterSeconds: 90 } }),
      );

    expect(await askEndpoint(compatibilityEndpoint, {}, call, '')).toEqual({
      kind: 'refused',
      code: 'request.too-many',
      retryAfterSeconds: 90,
    });
  });

  it('keeps a code it does not know: a newer server may answer one', async () => {
    const call: typeof callApi = () =>
      Promise.resolve(json(418, { error: { code: 'tea.pot', message: 'x' } }));

    expect(await askEndpoint(compatibilityEndpoint, {}, call, '')).toEqual({
      kind: 'refused',
      code: 'tea.pot',
      retryAfterSeconds: null,
    });
  });

  it('answers what is neither the schema nor the envelope as an unexpected failure of the server', async () => {
    const wrong: typeof callApi = () => Promise.resolve(json(200, { cityId: 7 }));
    const broken: typeof callApi = () => Promise.resolve(json(502, '<html>'));
    const unexpected = { kind: 'refused', code: 'server.unexpected', retryAfterSeconds: null };

    expect(await askEndpoint(cityMapEndpoint, { params: { cityId: 't' } }, wrong, '')).toEqual(
      unexpected,
    );
    expect(await askEndpoint(compatibilityEndpoint, {}, broken, '')).toEqual(unexpected);
  });

  it('says "unreachable" and throws nothing when there is no answer or no address of the API', async () => {
    const offline: typeof callApi = () => Promise.reject(new TypeError('Network request failed'));
    const never = vi.fn<typeof callApi>();

    expect(await askEndpoint(compatibilityEndpoint, {}, offline, '')).toEqual({
      kind: 'unreachable',
    });
    expect(await askEndpoint(compatibilityEndpoint, {}, never, null)).toEqual({
      kind: 'unreachable',
    });
    expect(never).not.toHaveBeenCalled();
  });

  it('sends a body as JSON', async () => {
    const call = vi.fn<typeof callApi>(() =>
      Promise.resolve(json(400, { error: { code: 'request.invalid', message: 'x' } })),
    );
    const body = { cityId: 'town' } as never;

    await askEndpoint(routeRequestEndpoint, { body }, call, 'http://api.test');

    expect(call).toHaveBeenCalledWith('http://api.test', '/api/routes/requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  });
});
