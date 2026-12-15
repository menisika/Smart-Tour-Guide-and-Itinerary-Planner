import { Logger } from '@nestjs/common';
import { beforeAll, describe, expect, it } from 'vitest';

import type { Database, SqlQuery, Transaction } from '../database/index.ts';
import { ApiError } from '../http/index.ts';
import { DatabaseCostlyRequests } from './database-costly-requests.ts';
import { RateLimitRefusals } from './refusals.ts';

/**
 * What the counter does around its statements, without a database: which
 * values it sends, and what it makes of the count that comes back. What the
 * statements themselves do is shown against a real Postgres by
 * `apps/api/integration/rate-limits.test.ts`.
 */

const config = {
  rateLimits: {
    cheap: { maxRequests: 100, windowSeconds: 60 },
    routeRequest: { maxRequests: 5, windowSeconds: 3600 },
    invitationAnswer: { maxRequests: 5, windowSeconds: 3600 },
  },
};

/** Ten minutes into an hour. */
const NOW_MS = 1_000_000 * 3600 * 1000 + 600_000;

interface Answer {
  requests: number;
  max_requests?: number;
}

function setUp(answer: Answer) {
  const sent: SqlQuery[] = [];
  const rolledBack: unknown[] = [];
  const query = (statement: SqlQuery) => {
    sent.push(statement);
    return Promise.resolve({
      rows: [
        {
          requests: answer.requests,
          max_requests: answer.max_requests ?? 5,
          window_seconds: 3600,
          window_epoch: String(1_000_000 * 3600),
          retry_after_seconds: 3000,
        },
      ],
      rowCount: 1,
    });
  };
  const tx = {
    query,
    afterCommit: () => undefined,
    rollbackOnly: (cause: unknown) => {
      rolledBack.push(cause);
    },
  } as unknown as Transaction;
  const refusals = new RateLimitRefusals();
  const costly = new DatabaseCostlyRequests(
    config,
    { query } as unknown as Database,
    refusals,
    () => NOW_MS,
  );

  return { costly, tx, sent, rolledBack, refusals };
}

const guest = { personId: null, networkAddress: '203.0.113.77' };
const person = { personId: 'person-1', networkAddress: '203.0.113.77' };

describe('the counter of costly requests, around its statements', () => {
  beforeAll(() => {
    // Each refusal writes its log line; the tests of the guard read those.
    Logger.overrideLogger(false);
  });

  it('sends the coarse prefix of the address and never the address', async () => {
    const { costly, tx, sent } = setUp({ requests: 1 });

    await costly.check('route-request', guest);
    await costly.count(tx, 'route-request', guest);

    const values = sent.flatMap((statement) => statement.values.map(String));
    expect(values).toContain('203.0.113.0/24');
    expect(values).toContain('network');
    expect(values.join(' ')).not.toContain('203.0.113.77');
    expect(sent.map((statement) => statement.text).join(' ')).not.toContain('203.0.113');
  });

  it('keys a caller with a token by the person, and sends no part of the address', async () => {
    const { costly, tx, sent } = setUp({ requests: 1 });

    await costly.count(tx, 'route-request', person);

    const values = sent.flatMap((statement) => statement.values.map(String));
    expect(values).toContain('person-1');
    expect(values).toContain('person');
    expect(values.join(' ')).not.toContain('203.0.113');
  });

  it('passes the request that reaches the limit', async () => {
    const { costly, tx, rolledBack } = setUp({ requests: 5 });

    await expect(costly.count(tx, 'route-request', person)).resolves.toBeUndefined();
    expect(rolledBack).toEqual([]);
  });

  it('refuses the request one over the limit, and leaves its unit of work only a rollback', async () => {
    const { costly, tx, rolledBack, refusals } = setUp({ requests: 6 });

    const refused = await costly
      .count(tx, 'route-request', person)
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({
      code: 'request.too-many',
      details: { retryAfterSeconds: 3000 },
    });
    expect(rolledBack).toEqual([refused]);
    expect(refusals.snapshot()).toEqual([
      { limitId: 'route-request', keyKind: 'person', refusals: 1 },
    ]);
  });

  it('says nothing of who was refused in the message for developers', async () => {
    const { costly, tx } = setUp({ requests: 6 });

    const refused = await costly
      .count(tx, 'route-request', person)
      .catch((error: unknown) => error);

    expect((refused as ApiError).message).not.toContain('person-1');
    expect((refused as ApiError).message).not.toContain('203.0.113');
  });

  it('removes ended windows with the first request of a window only', async () => {
    const first = setUp({ requests: 1 });
    await first.costly.count(first.tx, 'route-request', person);
    expect(first.sent).toHaveLength(3);
    expect(first.sent[1]?.text).toMatch(/delete from platform\.costly_request_count/);
    expect(first.sent[2]?.text).toMatch(/delete from platform\.costly_request_count/);

    const later = setUp({ requests: 2 });
    await later.costly.count(later.tx, 'route-request', person);
    expect(later.sent).toHaveLength(1);
  });

  it('check passes below the limit and refuses a caller already at it, writing nothing', async () => {
    const below = setUp({ requests: 4 });
    await expect(below.costly.check('route-request', person)).resolves.toBeUndefined();

    const at = setUp({ requests: 5 });
    await expect(at.costly.check('route-request', person)).rejects.toMatchObject({
      code: 'request.too-many',
      details: { retryAfterSeconds: 3000 },
    });
    for (const statement of [...below.sent, ...at.sent]) {
      expect(statement.text).not.toMatch(/\b(insert|update|delete)\b/i);
    }
  });

  it('uses the limit the statement read, which an Administrator may have changed', async () => {
    const { costly, tx } = setUp({ requests: 3, max_requests: 2 });

    await expect(costly.count(tx, 'route-request', person)).rejects.toMatchObject({
      code: 'request.too-many',
    });
  });
});
