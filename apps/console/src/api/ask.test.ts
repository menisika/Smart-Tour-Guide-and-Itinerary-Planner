import { consoleMeEndpoint } from '@promenade/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTranslator, interfaceCatalogue, translate } from '@promenade/i18n';

import { ANSWER_MS, ApiFailure, addressOf, ask, failureText } from './ask.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A server that never answers, and stops when the request is aborted. */
function silentServer() {
  vi.stubGlobal(
    'fetch',
    (_path: string, init: RequestInit = {}) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      }),
  );
}

describe('the console’s requests', () => {
  it('put the parameters in the path and leave empty values out of the query', () => {
    expect(
      addressOf(
        { ...consoleMeEndpoint, path: '/api/console/places/:placeId' },
        { params: { placeId: 'a b' }, query: { q: 'x', kind: '', limit: 30, near: undefined } },
      ),
    ).toBe('/api/console/places/a%20b?q=x&limit=30');
  });

  it('give up waiting after a limit, as a request that could not reach the API', async () => {
    vi.useFakeTimers();
    silentServer();
    const asked = ask(consoleMeEndpoint, {}, 'token', undefined);
    const failed = expect(asked).rejects.toEqual(new ApiFailure('network', 0));
    await vi.advanceTimersByTimeAsync(ANSWER_MS);
    await failed;
  });

  it('stop when the screen that asked moves on, without calling that a failure of the API', async () => {
    silentServer();
    const moved = new AbortController();
    const asked = ask(consoleMeEndpoint, {}, 'token', moved.signal);
    moved.abort();
    await expect(asked).rejects.toHaveProperty('name', 'AbortError');
  });

  it('read an answer that is not what the contract says as a failure, not as data', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ roles: ['nobody'] })));
    await expect(ask(consoleMeEndpoint, {}, 'token')).rejects.toEqual(
      new ApiFailure('server.unexpected', 200),
    );
  });

  it('read the code of the error envelope', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ error: { code: 'access.refused', message: 'no' } }, { status: 403 }),
      ),
    );
    await expect(ask(consoleMeEndpoint, {}, 'token')).rejects.toMatchObject({
      code: 'access.refused',
      status: 403,
    });
  });

  it('say of a request that never reached the API what happened, and of the others what the API said', () => {
    const translator = createTranslator(interfaceCatalogue, 'en');
    expect(failureText(translator, 'network')).toBe(translate('en', 'console.unreachable.text'));
    expect(failureText(translator, 'access.refused')).toBe(translator.error('access.refused'));
  });
});
