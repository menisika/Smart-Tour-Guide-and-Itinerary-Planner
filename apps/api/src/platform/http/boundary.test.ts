import { Controller, Module, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  compatibilityEndpoint,
  defineEndpoint,
  type Endpoint,
  endpoints,
  errorEnvelopeSchema,
  isErrorCode,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { InMemoryIdentityProvider } from '../../ports/identity-provider/testing/in-memory-identity-provider.ts';
import { registeredRoutes, startApi } from '../../testing/start-api.ts';
import { InMemoryInternalRoles } from '../auth/testing/in-memory-internal-roles.ts';
import { startApiWithIdentities } from '../auth/testing/start-api-with-identities.ts';
import { ApiError } from './api-error.ts';
import { Contract, Input, type InputOf } from './contract.ts';

/**
 * The boundary of ADR-0025 on the whole API: every route is bound to an
 * endpoint of `contracts`, every error answer of every endpoint is the one
 * envelope with a registered code, and every endpoint answers an old client
 * with `client.update-required`.
 */

const CURRENT = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };
const required = endpoints.filter((endpoint) => endpoint.clientVersion === 'required');
const exempt = endpoints.filter((endpoint) => endpoint.clientVersion === 'exempt');

/** Every code the API answered with in this file, checked against the registry at the end. */
const emitted = new Set<string>();

async function errorOf(response: Response): Promise<{ status: number; code: string }> {
  const envelope = errorEnvelopeSchema.parse(await response.json());
  emitted.add(envelope.error.code);
  expect(JSON.stringify(envelope)).not.toMatch(/\n\s+at |node_modules|\.ts:\d+/);
  return { status: response.status, code: envelope.error.code };
}

function call(baseUrl: string, endpoint: Endpoint, init: RequestInit = {}, query = '') {
  // Parameters of a path are filled with a placeholder.
  const path = endpoint.path.replace(/:(\w+)/g, 'placeholder');
  return fetch(`${baseUrl}${path}${query}`, {
    method: endpoint.method,
    ...init,
    headers: new Headers([['content-type', 'application/json'], ...new Headers(init.headers)]),
  });
}

/** Every API a test started; each block closes its own when it ends. */
const running: NestExpressApplication[] = [];

async function start(options: Parameters<typeof startApi>[0] = {}): Promise<string> {
  const started = await startApi(options);
  running.push(started.app);
  return started.baseUrl;
}

afterAll(async () => {
  await Promise.all(running.splice(0).map((app) => app.close()));
});

/**
 * Each test here starts the whole API: NestJS builds every module and the
 * routes of the boundary, CPU time that grows with the load. Measured on
 * 13 December 2026: about 0.2 s on a quiet machine, up to 1.5 s at a load
 * average of 33 to 44 on 14 cores, and past the default five seconds on a
 * busier one during a full run. The budget is about ten times the slowest
 * measured start; a hang still fails.
 */
vi.setConfig({ testTimeout: 15_000 });

describe('every route is bound to an endpoint of contracts', () => {
  it('and every endpoint of contracts has its route', async () => {
    const started = await startApi();
    const routes = [...registeredRoutes(started.app)].sort();
    await started.app.close();
    const declared = endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort();

    expect(routes).toEqual(declared);
  });

  it('the exempt routes are the health checks and the scheduler, as docs/development.md lists them', () => {
    expect(exempt.map((endpoint) => `${endpoint.method} ${endpoint.path}`)).toEqual([
      'GET /health',
      'GET /health/live',
      'POST /api/scheduler/tick',
      'POST /api/scheduler/launches',
      'GET /api/scheduler/launches/:launchId',
    ]);
  });

  it.each(endpoints)('$method $path rejects a query parameter it does not know', (endpoint) => {
    if (endpoint.clientVersion === 'exempt') return;
    expect(endpoint.query.safeParse({ unexpected: '1' }).success).toBe(false);
  });
});

describe('validation errors, on every endpoint', () => {
  let baseUrl: string;
  /**
   * The current client with the token of a person who holds every internal
   * role: who is asking is checked before the request is read, so an
   * endpoint that serves a person only, or an internal role only, would
   * refuse a request without one before its query or its body.
   */
  let signedIn: Record<string, string>;

  beforeAll(async () => {
    const identities = new InMemoryIdentityProvider();
    const person = identities.signInAnonymously();
    const roles = new InMemoryInternalRoles().grant(
      person.personId,
      'curator',
      'moderator',
      'administrator',
    );
    const started = await startApiWithIdentities(identities, { roles });
    running.push(started.app);
    baseUrl = started.baseUrl;
    signedIn = { ...CURRENT, [AUTHORIZATION_HEADER]: `Bearer ${person.token}` };
  });

  it.each(required)('$method $path: a query it does not know', async (endpoint) => {
    const response = await call(baseUrl, endpoint, { headers: signedIn }, '?unexpected=1');

    expect(await errorOf(response)).toEqual({ status: 400, code: 'request.invalid' });
  });

  it('says in plain words which part of the request does not match', async () => {
    const [endpoint] = required;
    if (endpoint === undefined) throw new Error('No endpoint requires the client version.');
    const response = await call(baseUrl, endpoint, { headers: signedIn }, '?unexpected=1');

    const envelope = errorEnvelopeSchema.parse(await response.json());
    expect(envelope.error.message).toMatch(
      /^The query does not match the schema of this endpoint: /,
    );
  });

  it.each(required.filter((endpoint) => endpoint.body !== null))(
    '$method $path: a body of the wrong shape',
    async (endpoint) => {
      const response = await call(baseUrl, endpoint, { headers: signedIn, body: '[]' });

      expect(await errorOf(response)).toEqual({ status: 400, code: 'request.invalid' });
    },
  );
});

describe('the version of the client (ADR-0025, point 4)', () => {
  let baseUrl: string;

  beforeAll(async () => {
    baseUrl = await start({
      config: { minimumClientVersion: { mobile: '2.0.0', web: '2.1.0', console: '1.0.0' } },
    });
  });

  it.each(required)(
    '$method $path answers an old client with update-required',
    async (endpoint) => {
      for (const header of ['mobile/1.9.9', 'web/2.0.5', 'console/0.9.0']) {
        // An old client may send an old, invalid shape: it still hears "update".
        const response = await call(
          baseUrl,
          endpoint,
          {
            headers: { [CLIENT_VERSION_HEADER]: header },
            body: endpoint.body === null ? null : '[]',
          },
          '?unexpected=1',
        );

        expect(await errorOf(response)).toEqual({ status: 426, code: 'client.update-required' });
      }
    },
  );

  it.each(required)('$method $path refuses a request without the header', async (endpoint) => {
    const response = await call(baseUrl, endpoint);

    expect(await errorOf(response)).toEqual({ status: 400, code: 'client.version-missing' });
  });

  it.each(['mobile', 'mobile/1.0', 'watch/3.0.0', 'mobile/v3.0.0', 'mobile/3.0.0/x'])(
    'refuses the header "%s" as unreadable',
    async (header) => {
      const response = await call(baseUrl, compatibilityEndpoint, {
        headers: { [CLIENT_VERSION_HEADER]: header },
      });

      expect(await errorOf(response)).toEqual({ status: 400, code: 'client.version-invalid' });
    },
  );

  it('serves a client at or above the minimum of its kind', async () => {
    for (const header of ['mobile/2.0.0', 'web/2.1.0', 'console/1.0.0', 'mobile/10.0.0']) {
      const response = await call(baseUrl, compatibilityEndpoint, {
        headers: { [CLIENT_VERSION_HEADER]: header },
      });
      expect(response.status).toBe(200);
    }
  });

  it.each(exempt)('$method $path does not ask for the version', async (endpoint) => {
    const response = await call(baseUrl, endpoint);

    // The scheduler's own endpoints refuse a call without its credential, and for nothing else.
    if (endpoint.access === 'scheduler') {
      expect(await errorOf(response)).toEqual({ status: 403, code: 'access.refused' });
    } else {
      expect(response.status).toBe(200);
    }
  });

  it('GET /api/compatibility tells the minimum of each client', async () => {
    const response = await fetch(`${baseUrl}/api/compatibility`, {
      headers: { [CLIENT_VERSION_HEADER]: 'console/1.0.0' },
    });

    expect(await response.json()).toEqual({
      minimumClientVersion: { mobile: '2.0.0', web: '2.1.0', console: '1.0.0' },
    });
  });
});

// ── Errors that do not come from validation ─────────────────────────────────

const echoEndpoint = defineEndpoint({
  operationId: 'testEcho',
  method: 'POST',
  path: '/api/test/echo',
  summary: 'Test only.',
  body: z.strictObject({ text: z.string() }),
  response: z.strictObject({ text: z.string() }),
});
const refusingEndpoint = defineEndpoint({
  operationId: 'testRefusing',
  method: 'POST',
  path: '/api/test/refusing',
  summary: 'Test only.',
  response: z.strictObject({}),
});
const crashingEndpoint = defineEndpoint({
  operationId: 'testCrashing',
  method: 'POST',
  path: '/api/test/crashing',
  summary: 'Test only.',
  response: z.strictObject({}),
});
const lyingEndpoint = defineEndpoint({
  operationId: 'testLying',
  method: 'POST',
  path: '/api/test/lying',
  summary: 'Test only.',
  response: z.strictObject({ count: z.number() }),
});

@Controller()
class TestController {
  @Contract(echoEndpoint)
  echo(@Input() input: InputOf<typeof echoEndpoint>): { text: string } {
    return { text: input.body.text };
  }

  @Contract(refusingEndpoint)
  refuse(): never {
    throw new ApiError('access.refused', 'Only a Curator may do this.');
  }

  @Contract(crashingEndpoint)
  crash(): never {
    throw new Error('connection to 10.0.0.7:5432 refused for user "promenade"');
  }

  @Contract(lyingEndpoint)
  lie(): unknown {
    return { count: 'three' };
  }

  @Post('/api/test/unbound')
  unbound(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [TestController] })
class TestModule {}

describe('every error answer is the envelope', () => {
  let baseUrl: string;
  const post = (path: string, body?: string) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...CURRENT },
      ...(body === undefined ? {} : { body }),
    });

  beforeAll(async () => {
    baseUrl = await start({ extra: [TestModule] });
  });

  it('passes the validated body to the handler', async () => {
    const response = await post('/api/test/echo', JSON.stringify({ text: 'hello' }));

    expect(await response.json()).toEqual({ text: 'hello' });
  });

  it('a body that is not JSON', async () => {
    expect(await errorOf(await post('/api/test/echo', '{"text": '))).toEqual({
      status: 400,
      code: 'request.invalid',
    });
  });

  it('a body that is too large', async () => {
    const body = JSON.stringify({ text: 'x'.repeat(2_000_000) });

    expect(await errorOf(await post('/api/test/echo', body))).toEqual({
      status: 413,
      code: 'request.too-large',
    });
  });

  it('a field of the wrong type, without echoing the value', async () => {
    const response = await post('/api/test/echo', JSON.stringify({ text: 42, secret: 'pa55' }));
    const text = await response.clone().text();

    expect(await errorOf(response)).toEqual({ status: 400, code: 'request.invalid' });
    expect(text).not.toContain('pa55');
  });

  it('a path no endpoint answers', async () => {
    const response = await fetch(`${baseUrl}/api/no-such-endpoint`, { headers: CURRENT });

    expect(await errorOf(response)).toEqual({ status: 404, code: 'request.not-found' });
  });

  it('a refusal a module raises', async () => {
    expect(await errorOf(await post('/api/test/refusing'))).toEqual({
      status: 403,
      code: 'access.refused',
    });
  });

  it('an unexpected failure, with nothing of it in the answer', async () => {
    const response = await post('/api/test/crashing');
    const text = await response.clone().text();

    expect(await errorOf(response)).toEqual({ status: 500, code: 'server.unexpected' });
    expect(text).not.toMatch(/10\.0\.0\.7|promenade|5432/);
  });

  it('an answer that does not match its own schema is caught in tests', async () => {
    expect(await errorOf(await post('/api/test/lying'))).toEqual({
      status: 500,
      code: 'server.unexpected',
    });
  });

  it('a route not bound to an endpoint is refused', async () => {
    expect(await errorOf(await post('/api/test/unbound'))).toEqual({
      status: 500,
      code: 'server.unexpected',
    });
  });
});

describe('the registry of error codes', () => {
  it('holds every code the API answered with in this file', () => {
    expect(emitted.size).toBeGreaterThanOrEqual(7);
    for (const code of emitted) expect(isErrorCode(code), code).toBe(true);
  });
});
