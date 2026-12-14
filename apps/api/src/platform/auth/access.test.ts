import { Controller, Logger, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  defineEndpoint,
  type Endpoint,
  endpointAccesses,
  endpoints,
  errorEnvelopeSchema,
  SCHEDULER_HEADER,
} from '@promenade/contracts';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import { z } from 'zod';

import { FaultyIdentityProvider } from '../../ports/identity-provider/testing/faulty-identity-provider.ts';
import {
  InMemoryIdentityProvider,
  type SignedIn,
} from '../../ports/identity-provider/testing/in-memory-identity-provider.ts';
import { Caller, Contract, type RequestCaller } from '../http/index.ts';
import { InMemoryInternalRoles } from './testing/in-memory-internal-roles.ts';
import { startApiWithIdentities } from './testing/start-api-with-identities.ts';

/**
 * Who may call what, on the whole API (ADR-0019; ADR-0028, point 5): the
 * rule of `endpointAccesses` of `contracts`, walked over every endpoint the
 * API serves and over three routes of this file — one of each access — so
 * that the walk proves the rule while no endpoint of the product needs a
 * person yet.
 */

// ── One route of each access ────────────────────────────────────────────────

const whoever = z.strictObject({ personId: z.string().nullable() });

const openEndpoint = defineEndpoint({
  operationId: 'testOpen',
  method: 'POST',
  path: '/api/test/open',
  summary: 'Test only.',
  response: whoever,
});
const personEndpoint = defineEndpoint({
  operationId: 'testPerson',
  method: 'POST',
  path: '/api/test/person',
  summary: 'Test only.',
  response: whoever,
  access: 'person',
});
const internalEndpoint = defineEndpoint({
  operationId: 'testInternal',
  method: 'POST',
  path: '/api/test/internal',
  summary: 'Test only.',
  response: whoever,
  access: 'internal',
  roles: ['curator', 'administrator'],
});

/** How often a handler ran: a refused request must not reach one. */
let handled = 0;

@Controller()
class TestController {
  @Contract(openEndpoint)
  open(@Caller() caller: RequestCaller): z.infer<typeof whoever> {
    handled += 1;
    return { personId: caller.personId };
  }

  @Contract(personEndpoint)
  person(@Caller() caller: RequestCaller): z.infer<typeof whoever> {
    handled += 1;
    return { personId: caller.personId };
  }

  @Contract(internalEndpoint)
  internal(@Caller() caller: RequestCaller): z.infer<typeof whoever> {
    handled += 1;
    return { personId: caller.personId };
  }
}

@Module({ controllers: [TestController] })
class TestModule {}

/** Every endpoint the API serves in this file: the product's and the three above. */
const served: readonly Endpoint[] = [...endpoints, openEndpoint, personEndpoint, internalEndpoint];
const withAccess = (access: Endpoint['access']) =>
  served.filter((endpoint) => endpoint.access === access);

// ── The API under test ──────────────────────────────────────────────────────

const CURRENT = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };
const bearer = (token: string) => ({ ...CURRENT, [AUTHORIZATION_HEADER]: `Bearer ${token}` });

const UNAUTHENTICATED = { status: 401, code: 'access.unauthenticated' };
const REFUSED = { status: 403, code: 'access.refused' };

let users: InMemoryIdentityProvider;
let identities: FaultyIdentityProvider;
let roles: InMemoryInternalRoles;
let guest: SignedIn;
/** A person who holds an internal role the test endpoint accepts, and one who holds another. */
let curator: SignedIn;
let moderator: SignedIn;
let expired: string;
const FORGED = 'in-memory-token.0.someone-else';

const running: NestExpressApplication[] = [];

async function start(options: Parameters<typeof startApiWithIdentities>[1] = {}): Promise<string> {
  const started = await startApiWithIdentities(identities, {
    extra: [TestModule],
    roles,
    ...options,
  });
  running.push(started.app);
  return started.baseUrl;
}

function call(baseUrl: string, endpoint: Endpoint, headers: Record<string, string> = CURRENT) {
  // The guard answers before anything reads the path parameters or the body.
  const path = endpoint.path.replace(/:(\w+)/g, 'placeholder');
  return fetch(`${baseUrl}${path}`, {
    method: endpoint.method,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

async function errorOf(response: Response): Promise<{ status: number; code: string }> {
  const envelope = errorEnvelopeSchema.parse(await response.json());
  return { status: response.status, code: envelope.error.code };
}

beforeAll(() => {
  users = new InMemoryIdentityProvider();
  identities = new FaultyIdentityProvider(users);
  guest = users.signInAnonymously();
  curator = users.signInWithAddress('curator@example.test');
  moderator = users.signInWithAddress('moderator@example.test');
  roles = new InMemoryInternalRoles()
    .grant(curator.personId, 'curator')
    .grant(moderator.personId, 'moderator');
  expired = users.tokenOf(guest.personId);
  users.expire(expired);
});

beforeEach(() => {
  handled = 0;
  identities.clear();
  identities.calls.length = 0;
});

afterAll(async () => {
  await Promise.all(running.splice(0).map((app) => app.close()));
});

describe('the walk is not empty', () => {
  it('there is a route of every access', () => {
    for (const access of endpointAccesses) {
      expect(withAccess(access).length, access).toBeGreaterThan(0);
    }
  });
});

describe('a token that is sent is verified, whatever the endpoint', () => {
  let baseUrl: string;

  beforeAll(async () => {
    baseUrl = await start();
  });

  it.each(served)('$method $path refuses a forged token', async (endpoint) => {
    expect(await errorOf(await call(baseUrl, endpoint, bearer(FORGED)))).toEqual(UNAUTHENTICATED);
    expect(handled).toBe(0);
  });

  it.each(served)('$method $path refuses an expired token', async (endpoint) => {
    expect(await errorOf(await call(baseUrl, endpoint, bearer(expired)))).toEqual(UNAUTHENTICATED);
    expect(handled).toBe(0);
  });

  it.each(served)('$method $path verifies a token once', async (endpoint) => {
    await call(baseUrl, endpoint, bearer(guest.token));

    expect(identities.calls).toEqual(['verifyToken']);
  });

  it.each([
    'Basic dXNlcjpwYXNz',
    'Bearer',
    'Bearer ',
    'Bearer one two',
    'Bearer "quoted"',
    'Token abc',
    '',
  ])('refuses the header "%s" as unreadable, without asking the provider', async (header) => {
    for (const endpoint of [openEndpoint, personEndpoint, internalEndpoint]) {
      const response = await call(baseUrl, endpoint, {
        ...CURRENT,
        [AUTHORIZATION_HEADER]: header,
      });

      expect(await errorOf(response)).toEqual(UNAUTHENTICATED);
    }
    expect(identities.calls).toEqual([]);
    expect(handled).toBe(0);
  });

  it('reads the scheme in any case', async () => {
    const response = await call(baseUrl, personEndpoint, {
      ...CURRENT,
      [AUTHORIZATION_HEADER]: `bearer ${guest.token}`,
    });

    expect(await response.json()).toEqual({ personId: guest.personId });
  });

  it('tells an expired token from a forged one in words, and echoes neither', async () => {
    const ofExpired = await (await call(baseUrl, personEndpoint, bearer(expired))).text();
    const ofForged = await (await call(baseUrl, personEndpoint, bearer(FORGED))).text();

    expect(ofExpired).toMatch(/expired/);
    expect(ofForged).not.toMatch(/expired/);
    expect(ofExpired).not.toContain(expired);
    expect(ofForged).not.toContain(FORGED);
  });
});

describe('a public endpoint', () => {
  let baseUrl: string;

  beforeAll(async () => {
    baseUrl = await start();
  });

  it.each(withAccess('public'))(
    '$method $path is served without a token, and the provider is not asked',
    async (endpoint) => {
      const response = await call(baseUrl, endpoint);

      expect([401, 403]).not.toContain(response.status);
      expect(identities.calls).toEqual([]);
    },
  );

  it.each(withAccess('public'))('$method $path is served with a valid token', async (endpoint) => {
    const response = await call(baseUrl, endpoint, bearer(guest.token));

    expect([401, 403]).not.toContain(response.status);
  });

  it('knows the person of a request that carries a token, and none of one that does not', async () => {
    const withToken = await call(baseUrl, openEndpoint, bearer(guest.token));
    const without = await call(baseUrl, openEndpoint);

    expect(await withToken.json()).toEqual({ personId: guest.personId });
    expect(await without.json()).toEqual({ personId: null });
  });

  it('keeps answering requests without a token while the provider is down', async () => {
    identities.injectAll({ kind: 'fail' });

    const response = await call(baseUrl, openEndpoint);

    expect(response.status).toBe(200);
  });
});

describe('a person-required endpoint', () => {
  let baseUrl: string;

  beforeAll(async () => {
    baseUrl = await start();
  });

  it.each(withAccess('person'))('$method $path refuses a missing token', async (endpoint) => {
    expect(await errorOf(await call(baseUrl, endpoint))).toEqual(UNAUTHENTICATED);
    expect(identities.calls).toEqual([]);
    expect(handled).toBe(0);
  });

  it.each(withAccess('person'))('$method $path refuses a forged token', async (endpoint) => {
    expect(await errorOf(await call(baseUrl, endpoint, bearer(FORGED)))).toEqual(UNAUTHENTICATED);
    expect(handled).toBe(0);
  });

  it.each(withAccess('person'))(
    '$method $path refuses the token of a user who is disabled, signed out everywhere or deleted',
    async (endpoint) => {
      const disabled = users.signInAnonymously();
      const signedOut = users.signInAnonymously();
      const deleted = users.signInAnonymously();
      users.disable(disabled.personId);
      users.revokeTokensOf(signedOut.personId);
      await users.deleteUser(deleted.personId);

      for (const { token } of [disabled, signedOut, deleted]) {
        expect(await errorOf(await call(baseUrl, endpoint, bearer(token)))).toEqual(
          UNAUTHENTICATED,
        );
      }
      expect(handled).toBe(0);
    },
  );

  it.each(withAccess('person'))(
    '$method $path lets a valid token through: not refused for who is asking',
    async (endpoint) => {
      const response = await call(baseUrl, endpoint, bearer(guest.token));

      expect([401, 403]).not.toContain(response.status);
    },
  );

  it('gives the handler the person the token names', async () => {
    const other = users.signInAnonymously();

    const first = await call(baseUrl, personEndpoint, bearer(guest.token));
    const second = await call(baseUrl, personEndpoint, bearer(other.token));

    expect(await first.json()).toEqual({ personId: guest.personId });
    expect(await second.json()).toEqual({ personId: other.personId });
  });

  it('a provider that cannot be asked is not a refusal: the answer is unexpected, never unauthenticated', async () => {
    identities.inject('verifyToken', { kind: 'fail' });

    const response = await call(baseUrl, personEndpoint, bearer(guest.token));
    const text = await response.clone().text();

    expect(await errorOf(response)).toEqual({ status: 500, code: 'server.unexpected' });
    expect(text).not.toContain(guest.token);
    expect(handled).toBe(0);
  });
});

describe('an internal endpoint', () => {
  let baseUrl: string;
  const warned = vi.spyOn(Logger.prototype, 'warn');

  beforeAll(async () => {
    baseUrl = await start();
  });

  beforeEach(() => {
    warned.mockClear();
  });

  afterAll(() => {
    warned.mockRestore();
  });

  it.each(withAccess('internal'))(
    '$method $path refuses a request without a token',
    async (endpoint) => {
      expect(await errorOf(await call(baseUrl, endpoint))).toEqual(REFUSED);
      expect(handled).toBe(0);
    },
  );

  it.each(withAccess('internal'))(
    '$method $path refuses a person with no internal role',
    async (endpoint) => {
      expect(await errorOf(await call(baseUrl, endpoint, bearer(guest.token)))).toEqual(REFUSED);
      expect(handled).toBe(0);
    },
  );

  it.each(withAccess('internal').filter((endpoint) => !endpoint.roles.includes('moderator')))(
    '$method $path refuses a person with another internal role',
    async (endpoint) => {
      expect(await errorOf(await call(baseUrl, endpoint, bearer(moderator.token)))).toEqual(
        REFUSED,
      );
      expect(handled).toBe(0);
    },
  );

  it.each(withAccess('internal'))(
    '$method $path refuses a forged token as unauthenticated',
    async (endpoint) => {
      expect(await errorOf(await call(baseUrl, endpoint, bearer(FORGED)))).toEqual(UNAUTHENTICATED);
    },
  );

  it('serves a person who holds one of the roles it names, read from the database and not from the token', async () => {
    const response = await call(baseUrl, internalEndpoint, bearer(curator.token));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ personId: curator.personId });
    expect(handled).toBe(1);
    // Nothing was mirrored into the token: the roles came from the reader of the database.
    expect(users.claimedRolesOf(curator.personId)).toEqual([]);
    expect(roles.asked).toContain(curator.personId);
  });

  it('refuses a person whose role was taken away, from the next request on', async () => {
    const leaving = users.signInWithAddress('leaving@example.test');
    roles.grant(leaving.personId, 'curator');
    expect((await call(baseUrl, internalEndpoint, bearer(leaving.token))).status).toBe(200);

    roles.revoke(leaving.personId);

    expect(await errorOf(await call(baseUrl, internalEndpoint, bearer(leaving.token)))).toEqual(
      REFUSED,
    );
  });

  it('walks every route marked internal and finds every refusal of it logged, by its endpoint', async () => {
    const internal = withAccess('internal');
    expect(internal.length).toBeGreaterThan(1);
    for (const endpoint of internal) {
      warned.mockClear();
      const refusals = [CURRENT, bearer(guest.token)];
      if (!endpoint.roles.includes('moderator')) refusals.push(bearer(moderator.token));

      for (const headers of refusals) {
        expect(await errorOf(await call(baseUrl, endpoint, headers))).toEqual(REFUSED);
      }

      const lines = warned.mock.calls
        .map((arguments_) => String(arguments_[0]))
        .filter((line) => line.startsWith(`Refused ${endpoint.operationId} (`));
      expect(lines, `${endpoint.method} ${endpoint.path}`).toHaveLength(refusals.length);
    }
    expect(handled).toBe(0);
  });

  it('logs each refusal with the endpoint, the roles it needs, the time, and neither the token nor the identifier of the person', async () => {
    await call(baseUrl, internalEndpoint, bearer(guest.token));
    await call(baseUrl, internalEndpoint);
    await call(baseUrl, internalEndpoint, bearer(moderator.token));

    const lines = warned.mock.calls.map((arguments_) => String(arguments_[0]));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toContain('testInternal');
      expect(line).toContain('curator or administrator');
      expect(line).toMatch(/ at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\.$/);
    }
    expect(lines[0]).toMatch(/person #[0-9a-f]{16} holding no internal role/);
    expect(lines[1]).toContain('nobody known');
    expect(lines[2]).toMatch(/person #[0-9a-f]{16} holding moderator/);
    for (const line of lines) {
      for (const secret of [guest.token, guest.personId, moderator.token, moderator.personId]) {
        expect(line).not.toContain(secret);
      }
    }
  });
});

describe('an endpoint of the scheduler', () => {
  const SECRET = 'a-secret-of-the-local-scheduler';
  let baseUrl: string;
  let warned: MockInstance<Logger['warn']>;

  beforeAll(async () => {
    warned = vi.spyOn(Logger.prototype, 'warn');
    baseUrl = await start({ config: { scheduler: { secret: SECRET } } });
  });

  beforeEach(() => {
    warned.mockClear();
  });

  afterAll(() => {
    warned.mockRestore();
  });

  it.each(withAccess('scheduler'))(
    '$method $path refuses a request without the credential, with a wrong one, and a person with every role',
    async (endpoint) => {
      for (const headers of [
        CURRENT,
        { ...CURRENT, [SCHEDULER_HEADER]: 'a-guess-of-the-local-scheduler' },
        { ...CURRENT, [SCHEDULER_HEADER]: `${SECRET}-and-more` },
        bearer(curator.token),
      ]) {
        expect(await errorOf(await call(baseUrl, endpoint, headers))).toEqual(REFUSED);
      }
      expect(handled).toBe(0);
      const lines = warned.mock.calls.map((arguments_) => String(arguments_[0]));
      expect(
        lines.filter((line) => line.startsWith(`Refused ${endpoint.operationId} (`)),
      ).toHaveLength(4);
      for (const line of lines) expect(line).not.toContain(SECRET);
    },
  );

  it.each(withAccess('scheduler'))(
    '$method $path lets the credential through: not refused for who is asking',
    async (endpoint) => {
      const response = await call(baseUrl, endpoint, { [SCHEDULER_HEADER]: SECRET });

      expect([401, 403]).not.toContain(response.status);
    },
  );

  it('refuses everyone when no secret is configured', async () => {
    const closed = await start();
    const [endpoint] = withAccess('scheduler');
    if (endpoint === undefined) throw new Error('No endpoint of the scheduler.');

    expect(await errorOf(await call(closed, endpoint, { [SCHEDULER_HEADER]: SECRET }))).toEqual(
      REFUSED,
    );
  });
});

describe('the order of the guards', () => {
  let baseUrl: string;

  beforeAll(async () => {
    baseUrl = await start({
      config: { minimumClientVersion: { mobile: '2.0.0', web: '2.0.0', console: '2.0.0' } },
    });
  });

  afterEach(() => {
    expect(identities.calls).toEqual([]);
  });

  it.each([openEndpoint, personEndpoint, internalEndpoint])(
    '$method $path: an old client hears "update" whatever token it sends, and the token is not verified',
    async (endpoint) => {
      for (const headers of [CURRENT, bearer(FORGED), bearer(guest.token)]) {
        const response = await call(baseUrl, endpoint, headers);

        expect(await errorOf(response)).toEqual({ status: 426, code: 'client.update-required' });
      }
    },
  );
});
