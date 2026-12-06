import type { RouteEntry } from '@promenade/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { ApiAnswer } from '../../api/endpoint';
import { routeActionSender } from './route-action-sender';

const entry: RouteEntry = {
  type: 'route.deleted',
  version: 1,
  payload: { routeId: '4d3c2b1a-0000-4000-8000-000000000001', deletedAt: 1_700_000_000 },
};

function senderFor(answer: ApiAnswer<unknown>, ensure = () => Promise.resolve('token')) {
  const ask = vi.fn(() => Promise.resolve(answer));
  const ensureGuest = vi.fn(ensure);
  return { send: routeActionSender({ ensureGuest, ask }), ask, ensureGuest };
}

describe('the web build sending a Route action', () => {
  it('makes the Guest first, then sends the entry as it is', async () => {
    const { send, ask, ensureGuest } = senderFor({ kind: 'ok', data: { route: null } });
    expect(await send(entry)).toBe('applied');
    expect(ensureGuest).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(entry);
    expect(ensureGuest.mock.invocationCallOrder[0]).toBeLessThan(
      ask.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('sends nothing, and tries later, when no Guest can be made', async () => {
    const { send, ask } = senderFor({ kind: 'ok', data: {} }, () =>
      Promise.reject(new Error('offline')),
    );
    expect(await send(entry)).toBe('later');
    expect(ask).not.toHaveBeenCalled();
  });

  it('tries later when there is no answer, too many requests, or a busy server', async () => {
    expect(await senderFor({ kind: 'unreachable' }).send(entry)).toBe('later');
    for (const code of [
      'request.too-many',
      'server.busy',
      'server.unexpected',
      'client.update-required',
    ]) {
      expect(await senderFor({ kind: 'refused', code, retryAfterSeconds: null }).send(entry)).toBe(
        'later',
      );
    }
  });

  it('takes the codes that will never change as a refusal for good', async () => {
    for (const code of [
      'planning.route-request-unknown',
      'planning.route-unknown',
      'planning.route-version-unknown',
      'request.invalid',
    ]) {
      expect(await senderFor({ kind: 'refused', code, retryAfterSeconds: null }).send(entry)).toBe(
        'rejected',
      );
    }
  });
});
