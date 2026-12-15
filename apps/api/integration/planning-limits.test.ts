import { errorEnvelopeSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  answered,
  ask,
  type FixedTown,
  publishFixedTown,
  rowsIn,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * The planning endpoint with the real count of costly requests (ADR-0028,
 * point 3), against the Postgres of the compose environment: a Route request
 * is counted in the unit of work that stores it, so what is refused, what
 * fails and what is rolled back does not count.
 *
 * The requests carry no token, as the web build sends them: they are counted
 * by the coarse prefix of the address they come from. Counting by the person
 * a token names is the same count under another key; the end-to-end check of
 * the step runs it with the identity emulator.
 */
const LIMIT = 3;

describe('the limit of Route requests on the planning endpoint', () => {
  let fixed: FixedTown;
  let api: RunningPlanning;

  beforeAll(async () => {
    fixed = await publishFixedTown();
    api = await fixed.start({
      count: 'real',
      config: {
        rateLimits: {
          cheap: { maxRequests: 1000, windowSeconds: 60 },
          // A day: the test meets the end of a window only if it runs across midnight, UTC.
          routeRequest: { maxRequests: LIMIT, windowSeconds: 24 * 3600 },
          invitationAnswer: { maxRequests: LIMIT, windowSeconds: 24 * 3600 },
        },
      },
    });
  }, 120_000);

  afterAll(async () => {
    await fixed.close();
  });

  it('counts a request that was answered, and not one that was refused or rolled back; the request one over the limit is refused', async () => {
    const { town, database } = fixed;
    const stored = (): Promise<number> => rowsIn(database, 'planning.route_request');
    const counted = async (): Promise<number> => {
      const { rows } = await database.query<{ requests: number }>(
        'select requests from platform.costly_request_count',
      );
      return rows.reduce((sum, row) => sum + row.requests, 0);
    };

    // One answered.
    await answered(await ask(api, townRequest(town)));
    expect([await stored(), await counted()]).toEqual([1, 1]);

    // One refused before anything was planned: it is neither stored nor counted.
    const refused = await ask(api, townRequest(town, { pinnedPlaceIds: ['no-such-place'] }));
    expect(errorEnvelopeSchema.parse(await refused.json()).error.code).toBe(
      'planning.unknown-place',
    );
    expect([await stored(), await counted()]).toEqual([1, 1]);

    // One that fails in its unit of work, after it was counted and stored: rolled back.
    api.failNextStore();
    const failed = await ask(api, townRequest(town));
    expect(failed.status).toBe(500);
    expect(errorEnvelopeSchema.parse(await failed.json()).error.code).toBe('server.unexpected');
    expect([await stored(), await counted()]).toEqual([1, 1]);
    expect(await rowsIn(database, 'planning.offered_route')).toBeGreaterThan(0);

    // A request with no Route is a request all the same: stored and counted.
    const none = await answered(await ask(api, townRequest(town, { durationSeconds: 60 })));
    expect(none.answer.outcome).toBe('infeasible');
    expect([await stored(), await counted()]).toEqual([2, 2]);

    // Up to the limit.
    await answered(await ask(api, townRequest(town)));
    expect([await stored(), await counted()]).toEqual([LIMIT, LIMIT]);

    // One over: refused with the stable code and when to try again, before anything is planned.
    const routes = await rowsIn(database, 'planning.offered_route');
    const over = await ask(api, townRequest(town));
    expect(over.status).toBe(429);
    const { error } = errorEnvelopeSchema.parse(await over.json());
    expect(error.code).toBe('request.too-many');
    expect(error.retryAfterSeconds).toBeGreaterThan(0);
    expect(over.headers.get('retry-after')).toBe(String(error.retryAfterSeconds));
    expect([await stored(), await counted()]).toEqual([LIMIT, LIMIT]);
    expect(await rowsIn(database, 'planning.offered_route')).toBe(routes);

    // Asking for a Route made no record of a person, and kept no full network address.
    expect(await rowsIn(database, 'identity.person')).toBe(0);
    const keys = await database.query<{ key_kind: string; key_value: string }>(
      'select key_kind, key_value from platform.costly_request_count',
    );
    expect(keys.rows).toEqual([{ key_kind: 'network', key_value: '127.0.0.0/24' }]);
  });

  it('refuses ten requests at once beyond the limit, and stores no more than the limit allows', async () => {
    const { town, database } = fixed;

    const answers = await Promise.all(
      Array.from({ length: 10 }, () => ask(api, townRequest(town))),
    );

    // The limit was reached by the test before: every one of the ten is refused.
    expect(answers.map((answer) => answer.status)).toEqual(Array.from({ length: 10 }, () => 429));
    expect(await rowsIn(database, 'planning.route_request')).toBe(LIMIT);
  });
});
