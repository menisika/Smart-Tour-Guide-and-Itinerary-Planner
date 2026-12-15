import { Logger, type LoggerService } from '@nestjs/common';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import { Database, sql, type Transaction, UnitOfWork } from '../src/platform/database/index.ts';
import { ApiError, type RequestCaller } from '../src/platform/http/index.ts';
import { DatabaseCostlyRequests } from '../src/platform/rate-limits/database-costly-requests.ts';
import {
  LIMITS_CACHE_SECONDS,
  RateLimitRefusals,
  RequestLimits,
} from '../src/platform/rate-limits/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The count of costly requests and the limits an Administrator changes,
 * against a real Postgres with every migration applied (ADR-0028, point 3;
 * S1.1-07). What is asserted is what a second connection sees, so only what
 * was committed.
 *
 * A table of the test stands for the work a costly request does; the clock is
 * the test's. The network addresses are of the ranges reserved for
 * documentation (RFC 5737, RFC 3849).
 */

const LIMIT = 5;
const WINDOW_SECONDS = 3600;
const config = {
  rateLimits: {
    cheap: { maxRequests: 300, windowSeconds: 60 },
    routeRequest: { maxRequests: LIMIT, windowSeconds: WINDOW_SECONDS },
    invitationAnswer: { maxRequests: LIMIT, windowSeconds: WINDOW_SECONDS },
  },
};

/** The start of an hour, so of a window of the configured limit. */
const WINDOW_START_MS = 500_000 * WINDOW_SECONDS * 1000;

/** Every full network address a test sent; none may be found afterwards. */
const ADDRESSES = [
  '203.0.113.77',
  '203.0.113.200',
  '198.51.100.9',
  '2001:db8:12:3456:789a:bcde:f012:3456',
  '::ffff:192.0.2.146',
  '192.0.2.146',
] as const;

interface CountRow {
  limit_id: string;
  key_kind: string;
  key_value: string;
  window_start: Date;
  requests: number;
}

describe('costly requests and the limits against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let observer: Pool;
  let unitOfWork: UnitOfWork;
  let database: Database;
  let refusals: RateLimitRefusals;
  let costly: DatabaseCostlyRequests;
  let nowMs = WINDOW_START_MS;
  let callers = 0;
  const logged: string[] = [];

  /** A person no other test has used. */
  const newPerson = (): RequestCaller => {
    callers += 1;
    return { personId: `person-${callers}`, networkAddress: '203.0.113.77' };
  };
  const guestAt = (networkAddress: string | null): RequestCaller => ({
    personId: null,
    networkAddress,
  });

  /** A costly request: counts, then does its work, in one unit of work. */
  const request = (
    caller: RequestCaller,
    work: (tx: Transaction) => Promise<void> = () => Promise.resolve(),
  ): Promise<void> =>
    unitOfWork.run(async (tx) => {
      await costly.count(tx, 'route-request', caller);
      await tx.query(sql`insert into scratch.work (caller) values (${keyValueOf(caller)})`);
      await work(tx);
    });

  const keyValueOf = (caller: RequestCaller): string => caller.personId ?? 'guest';

  const countsOf = async (keyValue: string): Promise<CountRow[]> => {
    const result = await observer.query<CountRow>(
      'select * from platform.costly_request_count where key_value = $1 order by window_start',
      [keyValue],
    );
    return result.rows;
  };
  const committedOf = async (keyValue: string): Promise<number> =>
    (await countsOf(keyValue)).reduce((sum, row) => sum + row.requests, 0);
  const workOf = async (caller: RequestCaller): Promise<number> => {
    const result = await observer.query<{ done: number }>(
      'select count(*)::integer as done from scratch.work where caller = $1',
      [keyValueOf(caller)],
    );
    return result.rows[0]?.done ?? 0;
  };
  const tooMany = (error: unknown): boolean =>
    error instanceof ApiError && error.code === 'request.too-many';

  beforeAll(async () => {
    const keep = (message: unknown) => {
      logged.push(String(message));
    };
    const logger: LoggerService = { log: keep, warn: keep, error: keep, debug: keep };
    Logger.overrideLogger(logger);

    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = scratch.pool(5);
    observer = scratch.pool(1);
    await pool.query(`
      create schema scratch;
      create table scratch.work (caller text not null);
    `);
    unitOfWork = new UnitOfWork(pool);
    database = new Database(pool);
    refusals = new RateLimitRefusals();
    costly = new DatabaseCostlyRequests(config, database, refusals, () => nowMs);
  });

  afterEach(async () => {
    nowMs = WINDOW_START_MS;
    await pool.query('delete from platform.rate_limit');
  });

  afterAll(async () => {
    await pool.end();
    await observer.end();
    await scratch.drop();
  });

  describe('the limit of a class', () => {
    it('refuses the request one over the limit, with when to try again', async () => {
      const caller = newPerson();
      nowMs = WINDOW_START_MS + 100_000;

      for (let index = 0; index < LIMIT; index += 1) await request(caller);
      const refused = await request(caller).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).toMatchObject({
        code: 'request.too-many',
        details: { retryAfterSeconds: WINDOW_SECONDS - 100 },
      });
      expect(await committedOf(keyValueOf(caller))).toBe(LIMIT);
      expect(await workOf(caller)).toBe(LIMIT);
    });

    it('refuses the request one over the limit even under ten concurrent requests from the same identity', async () => {
      const caller = newPerson();

      const outcomes = await Promise.allSettled(Array.from({ length: 10 }, () => request(caller)));

      const passed = outcomes.filter((outcome) => outcome.status === 'fulfilled');
      const refused = outcomes.filter(
        (outcome) => outcome.status === 'rejected' && tooMany(outcome.reason),
      );
      expect(passed).toHaveLength(LIMIT);
      expect(refused).toHaveLength(10 - LIMIT);
      expect(await committedOf(keyValueOf(caller))).toBe(LIMIT);
      expect(await workOf(caller)).toBe(LIMIT);
    });

    it('counts exactly under concurrent requests that start a window together', async () => {
      // Twenty rounds, each on a caller with no row yet: the first statements race to insert it.
      for (let round = 0; round < 20; round += 1) {
        const caller = newPerson();
        const outcomes = await Promise.allSettled(
          Array.from({ length: LIMIT + 2 }, () => request(caller)),
        );

        expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(LIMIT);
        expect(await committedOf(keyValueOf(caller))).toBe(LIMIT);
      }
    });

    it('a rolled-back request does not consume the count', async () => {
      const caller = newPerson();
      const failing = () => Promise.reject(new Error('the work failed after the count'));

      for (let index = 0; index < LIMIT * 2; index += 1) {
        await expect(request(caller, failing)).rejects.toThrow('the work failed after the count');
      }
      expect(await committedOf(keyValueOf(caller))).toBe(0);

      for (let index = 0; index < LIMIT; index += 1) await request(caller);
      await expect(request(caller)).rejects.toSatisfy(tooMany);
      expect(await workOf(caller)).toBe(LIMIT);
    });

    it('a rolled-back request does not consume the count under concurrent requests either', async () => {
      const caller = newPerson();
      const failing = () => Promise.reject(new Error('the work failed after the count'));

      // Ten at once, six of them failing after they counted. In whatever order
      // they run, the count never passes the limit, so none is refused.
      const outcomes = await Promise.allSettled(
        Array.from({ length: 10 }, (_, index) =>
          index < LIMIT - 1 ? request(caller) : request(caller, failing),
        ),
      );

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(LIMIT - 1);
      expect(
        outcomes.filter((outcome) => outcome.status === 'rejected' && tooMany(outcome.reason)),
      ).toHaveLength(0);
      expect(await committedOf(keyValueOf(caller))).toBe(LIMIT - 1);

      // The six that failed left room for exactly one more.
      await expect(request(caller)).resolves.toBeUndefined();
      await expect(request(caller)).rejects.toSatisfy(tooMany);
    });

    it('a refused request commits nothing, even when its caller swallows the refusal', async () => {
      const caller = newPerson();
      for (let index = 0; index < LIMIT; index += 1) await request(caller);

      await expect(
        unitOfWork.run(async (tx) => {
          await tx.query(sql`insert into scratch.work (caller) values (${keyValueOf(caller)})`);
          await costly.count(tx, 'route-request', caller).catch(() => undefined);
        }),
      ).rejects.toThrow();

      expect(await committedOf(keyValueOf(caller))).toBe(LIMIT);
      expect(await workOf(caller)).toBe(LIMIT);
    });

    it('one person does not use up the limit of another', async () => {
      const first = newPerson();
      const second = newPerson();
      for (let index = 0; index < LIMIT; index += 1) await request(first);

      await expect(request(second)).resolves.toBeUndefined();
    });
  });

  describe('check, before the costly work starts', () => {
    it('passes a caller below the limit and counts nothing', async () => {
      const caller = newPerson();
      for (let index = 0; index < LIMIT - 1; index += 1) await request(caller);

      for (let index = 0; index < 20; index += 1) await costly.check('route-request', caller);

      expect(await committedOf(keyValueOf(caller))).toBe(LIMIT - 1);
      await expect(request(caller)).resolves.toBeUndefined();
    });

    it('refuses a caller already at the limit, as count would', async () => {
      const caller = newPerson();
      nowMs = WINDOW_START_MS + 1_800_000;
      for (let index = 0; index < LIMIT; index += 1) await request(caller);

      await expect(costly.check('route-request', caller)).rejects.toMatchObject({
        code: 'request.too-many',
        details: { retryAfterSeconds: WINDOW_SECONDS - 1800 },
      });
    });

    it('passes a caller the database has never seen', async () => {
      await expect(costly.check('route-request', newPerson())).resolves.toBeUndefined();
    });
  });

  describe('the window', () => {
    it('starts the count afresh when it ends', async () => {
      const caller = newPerson();
      nowMs = WINDOW_START_MS + (WINDOW_SECONDS - 1) * 1000;
      for (let index = 0; index < LIMIT; index += 1) await request(caller);
      await expect(request(caller)).rejects.toMatchObject({ details: { retryAfterSeconds: 1 } });

      nowMs = WINDOW_START_MS + WINDOW_SECONDS * 1000;

      await expect(costly.check('route-request', caller)).resolves.toBeUndefined();
      for (let index = 0; index < LIMIT; index += 1) await request(caller);
      await expect(request(caller)).rejects.toSatisfy(tooMany);
    });

    it("removes the caller's ended windows with the first request of a new one", async () => {
      const caller = newPerson();
      await request(caller);
      await request(caller);
      expect(await countsOf(keyValueOf(caller))).toHaveLength(1);

      nowMs = WINDOW_START_MS + WINDOW_SECONDS * 1000;
      await request(caller);

      const rows = await countsOf(keyValueOf(caller));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        requests: 1,
        window_start: new Date(WINDOW_START_MS + WINDOW_SECONDS * 1000),
      });
    });

    it('keeps the ended windows when the request that would remove them is rolled back', async () => {
      const caller = newPerson();
      await request(caller);

      nowMs = WINDOW_START_MS + WINDOW_SECONDS * 1000;
      await request(caller, () => Promise.reject(new Error('failed'))).catch(() => undefined);

      expect(await countsOf(keyValueOf(caller))).toHaveLength(1);
      expect(await committedOf(keyValueOf(caller))).toBe(1);
    });

    it('removes windows of callers who never came back, and leaves every window still running', async () => {
      const gone = newPerson();
      const recent = newPerson();
      await request(gone);
      nowMs = WINDOW_START_MS + 3 * WINDOW_SECONDS * 1000;
      await request(recent);

      nowMs += 60_000;
      await request(newPerson());

      expect(await countsOf(keyValueOf(gone))).toEqual([]);
      expect(await committedOf(keyValueOf(recent))).toBe(1);
    });

    it('removes a bounded number of ended windows with one request', async () => {
      await pool.query(
        `insert into platform.costly_request_count (limit_id, key_kind, key_value, window_start, requests)
         select 'route-request', 'person', 'left-behind-' || n, to_timestamp(0), 1
         from generate_series(1, 250) as n`,
      );
      const left = async () =>
        (
          await observer.query<{ rows: number }>(
            `select count(*)::integer as rows from platform.costly_request_count where key_value like 'left-behind-%'`,
          )
        ).rows[0]?.rows;

      await request(newPerson());
      expect(await left()).toBe(150);

      await request(newPerson());
      await request(newPerson());
      expect(await left()).toBe(0);
    });
  });

  describe('a caller with no token (ADR-0028, point 1)', () => {
    it('is counted by the coarse prefix of the network address, which neighbours share', async () => {
      nowMs = WINDOW_START_MS + 10 * WINDOW_SECONDS * 1000;
      for (let index = 0; index < LIMIT - 1; index += 1) await request(guestAt('203.0.113.77'));
      await request(guestAt('203.0.113.200'));

      await expect(request(guestAt('203.0.113.77'))).rejects.toSatisfy(tooMany);
      await expect(request(guestAt('203.0.113.200'))).rejects.toSatisfy(tooMany);
      await expect(request(guestAt('198.51.100.9'))).resolves.toBeUndefined();

      expect(await countsOf('203.0.113.0/24')).toMatchObject([
        { limit_id: 'route-request', key_kind: 'network', requests: LIMIT },
      ]);
      expect(await countsOf('198.51.100.0/24')).toMatchObject([
        { key_kind: 'network', requests: 1 },
      ]);
    });

    it('is counted by the first 48 bits of an IPv6 address, and an IPv4 address inside one as IPv4', async () => {
      nowMs = WINDOW_START_MS + 20 * WINDOW_SECONDS * 1000;
      await request(guestAt('2001:db8:12:3456:789a:bcde:f012:3456'));
      await request(guestAt('::ffff:192.0.2.146'));
      await request(guestAt('192.0.2.146'));

      expect(await committedOf('2001:db8:12::/48')).toBe(1);
      expect(await committedOf('192.0.2.0/24')).toBe(2);
    });

    it('shares one count with every other caller whose address is not known', async () => {
      nowMs = WINDOW_START_MS + 30 * WINDOW_SECONDS * 1000;
      for (let index = 0; index < LIMIT; index += 1) await request(guestAt(null));

      await expect(request(guestAt('not an address'))).rejects.toSatisfy(tooMany);
      expect(await countsOf('unknown')).toMatchObject([{ key_kind: 'network', requests: LIMIT }]);
    });

    it('a person with a token is not counted with the network they are on', async () => {
      nowMs = WINDOW_START_MS + 40 * WINDOW_SECONDS * 1000;
      for (let index = 0; index < LIMIT; index += 1) await request(guestAt('203.0.113.77'));

      await expect(request(newPerson())).resolves.toBeUndefined();
    });
  });

  describe('a limit an Administrator changed (platform.rate_limit)', () => {
    it('holds for costly requests from the next request on, and the configuration returns with its removal', async () => {
      const caller = newPerson();
      await request(caller);
      await request(caller);

      await pool.query(
        `insert into platform.rate_limit (limit_id, max_requests, window_seconds) values ('route-request', 2, ${WINDOW_SECONDS})`,
      );
      await expect(costly.check('route-request', caller)).rejects.toSatisfy(tooMany);
      await expect(request(caller)).rejects.toSatisfy(tooMany);

      await pool.query(`delete from platform.rate_limit`);
      await expect(request(caller)).resolves.toBeUndefined();
    });

    it('may change the length of the window too', async () => {
      const caller = newPerson();
      await pool.query(
        `insert into platform.rate_limit (limit_id, max_requests, window_seconds) values ('route-request', 1, 60)`,
      );
      nowMs = WINDOW_START_MS + 15_000;

      await request(caller);
      await expect(request(caller)).rejects.toMatchObject({ details: { retryAfterSeconds: 45 } });

      nowMs = WINDOW_START_MS + 60_000;
      await expect(request(caller)).resolves.toBeUndefined();
    });

    it('does not shorten the life of windows of a class whose window is longer', async () => {
      // A day-long window for Route requests; the sweep must keep its running rows.
      await pool.query(
        `insert into platform.rate_limit (limit_id, max_requests, window_seconds) values ('route-request', 2, 86400)`,
      );
      const caller = newPerson();
      const other = newPerson();
      nowMs = WINDOW_START_MS + 50 * WINDOW_SECONDS * 1000;
      const dayStartMs = Math.floor(nowMs / 86_400_000) * 86_400_000;
      nowMs = dayStartMs + 1000;
      await request(caller);

      nowMs = dayStartMs + 20 * WINDOW_SECONDS * 1000;
      await request(other);
      await request(caller);

      await expect(request(caller)).rejects.toSatisfy(tooMany);
    });

    it('is read by the limiter of the cheap endpoints within the cache time, without a restart', async () => {
      let clockMs = 0;
      const limits = new RequestLimits(config, database, () => clockMs);
      expect(await limits.limitOf('cheap')).toEqual({ maxRequests: 300, windowSeconds: 60 });

      await pool.query(
        `insert into platform.rate_limit (limit_id, max_requests, window_seconds) values ('cheap', 7, 10)`,
      );
      clockMs += (LIMITS_CACHE_SECONDS - 1) * 1000;
      expect(await limits.limitOf('cheap')).toEqual({ maxRequests: 300, windowSeconds: 60 });

      clockMs += 1000;
      expect(await limits.limitOf('cheap')).toEqual({ maxRequests: 7, windowSeconds: 10 });
      expect(await limits.limitOf('route-request')).toEqual({
        maxRequests: LIMIT,
        windowSeconds: WINDOW_SECONDS,
      });

      await pool.query(`delete from platform.rate_limit`);
      clockMs += LIMITS_CACHE_SECONDS * 1000;
      expect(await limits.limitOf('cheap')).toEqual({ maxRequests: 300, windowSeconds: 60 });
    });

    it('the limiter of the cheap endpoints outlives a database it cannot reach', async () => {
      const unreachable = new Pool({
        connectionString: 'postgres://nobody@127.0.0.1:1/nothing',
        connectionTimeoutMillis: 2000,
      });
      try {
        const limits = new RequestLimits(config, new Database(unreachable), () => 0);

        expect(await limits.limitOf('cheap')).toEqual({ maxRequests: 300, windowSeconds: 60 });
      } finally {
        await unreachable.end();
      }
    });
  });

  describe('privacy (ADR-0028, point 1)', () => {
    it('no full network address is found in the database or in the logs after the tests', async () => {
      // Every way an address can come in: counted, refused, checked — in each form.
      nowMs = WINDOW_START_MS + 100 * WINDOW_SECONDS * 1000;
      for (const address of ADDRESSES) {
        for (let index = 0; index < LIMIT + 1; index += 1) {
          await request(guestAt(address)).catch(() => undefined);
          await costly.check('route-request', guestAt(address)).catch(() => undefined);
        }
      }
      expect(refusals.snapshot().some((count) => count.keyKind === 'network')).toBe(true);
      expect(logged.some((line) => line.includes('rate-limit.refused'))).toBe(true);

      // Every row of every table of the schema the limits write to, as text.
      const tables = await observer.query<{ name: string }>(
        `select table_name as name from information_schema.tables where table_schema = 'platform' order by table_name`,
      );
      expect(tables.rows.map((table) => table.name)).toEqual(
        expect.arrayContaining(['costly_request_count', 'rate_limit']),
      );
      let stored = '';
      for (const table of tables.rows) {
        const rows = await observer.query<{ row: string }>(
          `select t::text as row from platform.${table.name} as t`,
        );
        stored += rows.rows.map((row) => row.row).join('\n');
      }
      expect(stored).toContain('203.0.113.0/24');

      const written = `${stored}\n${logged.join('\n')}`;
      for (const address of ADDRESSES) {
        expect(written, `the full address ${address}`).not.toContain(address);
      }
    });

    it('no identifier of a person is found in the logs either', () => {
      expect(logged.join('\n')).not.toMatch(/person-\d+/);
    });
  });
});
