import { afterAll, describe, expect, it, vi } from 'vitest';

import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

describe('a scratch database', () => {
  const dropped: ScratchDatabase[] = [];

  afterAll(async () => {
    for (const scratch of dropped) await scratch.drop();
  });

  it('is dropped under the idle connections of its pool without an unhandled error', async () => {
    const scratch = await createScratchDatabase();
    dropped.push(scratch);
    const pool = scratch.pool(3);
    // Three queries at once leave three idle connections in the pool.
    await Promise.all([1, 2, 3].map((n) => pool.query('select pg_sleep(0.05), $1::int', [n])));
    expect(pool.idleCount).toBe(3);

    // What `pool.end()` followed by `drop` can do under load, made certain:
    // the database is dropped while the pool still holds its connections.
    await scratch.drop();

    // Each connection fails with 57P01 and leaves the pool; an error the
    // pool did not answer would fail the run as an unhandled error.
    await vi.waitFor(
      () => {
        expect(pool.totalCount).toBe(0);
      },
      { timeout: 5_000 },
    );
    await pool.end();
  });
});
