import { AUTHORIZATION_HEADER, CLIENT_VERSION_HEADER } from '@promenade/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { startApiWithIdentities } from './platform/auth/testing/start-api-with-identities.ts';
import { InMemoryIdentityProvider } from './ports/identity-provider/testing/in-memory-identity-provider.ts';
import { type RunningApi, testConfig } from './testing/start-api.ts';

/**
 * The guards of every route run in one order (S1.1-07): the client's version,
 * then who is asking, then the limits of requests. The order is the order in
 * which `app.module.ts` imports their modules, so nothing but this test would
 * notice a line moved there.
 *
 * The limit is one request a minute, so the second request of a caller is
 * what shows which guard answered first.
 */
const VERSION = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };
const ONE_A_MINUTE = {
  rateLimits: { ...testConfig.rateLimits, cheap: { maxRequests: 1, windowSeconds: 60 } },
};

describe('the order of the guards of every route', () => {
  let api: RunningApi | undefined;

  afterEach(async () => {
    await api?.app.close();
    api = undefined;
  });

  async function start(identities = new InMemoryIdentityProvider()) {
    api = await startApiWithIdentities(identities, { config: ONE_A_MINUTE });
    const { baseUrl } = api;
    const ask = async (headers: Record<string, string>) => {
      const response = await fetch(`${baseUrl}/api/compatibility`, { headers });
      const body = (await response.json()) as { error?: { code?: string } };
      return response.ok ? 'answered' : (body.error?.code ?? 'no code');
    };
    return { ask, identities };
  }

  const bearer = (token: string) => ({ ...VERSION, [AUTHORIZATION_HEADER]: `Bearer ${token}` });

  it('refuses the request over the limit, so the limit of this test is in force', async () => {
    const { ask } = await start();

    expect(await ask(VERSION)).toBe('answered');
    expect(await ask(VERSION)).toBe('request.too-many');
  });

  it("checks the client's version before the token and before the limit", async () => {
    const { ask } = await start();

    expect(await ask(VERSION)).toBe('answered');
    // Over the limit and with a forged token, an old or silent client still hears of its version.
    expect(await ask({ [AUTHORIZATION_HEADER]: 'Bearer forged' })).toBe('client.version-missing');
  });

  it('verifies the token before the limit: a forged token is refused as forged, over the limit too', async () => {
    const { ask } = await start();

    expect(await ask(VERSION)).toBe('answered');
    expect(await ask(bearer('forged'))).toBe('access.unauthenticated');
  });

  it('limits a person by the person, not by the address the request came from', async () => {
    const { ask, identities } = await start();
    const first = identities.signInAnonymously();
    const second = identities.signInAnonymously();

    // Three callers at one network address: no token, and two Guests.
    expect(await ask(VERSION)).toBe('answered');
    expect(await ask(bearer(first.token))).toBe('answered');
    expect(await ask(bearer(second.token))).toBe('answered');
    expect(await ask(bearer(first.token))).toBe('request.too-many');
  });
});
