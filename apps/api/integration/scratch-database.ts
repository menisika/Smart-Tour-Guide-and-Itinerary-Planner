import { randomBytes } from 'node:crypto';

import { Client, Pool } from 'pg';

/**
 * The integration tests run against the Postgres of the compose environment
 * (`docker compose up`), each file in a database of its own that is created
 * empty and dropped afterwards — so they see what a fresh volume sees and
 * leave the developer's database alone.
 */
const serverUrl =
  process.env['PROMENADE_TEST_DATABASE_URL'] ??
  `postgres://promenade:promenade@127.0.0.1:${process.env['PROMENADE_POSTGRES_PORT'] ?? '5433'}/promenade`;

export interface ScratchDatabase {
  readonly url: string;
  /**
   * A pool on the scratch database. Use it, not `new Pool`, for every pool a
   * test opens on it: `pool.end()` resolves once each idle connection has been
   * told to close, before its socket has, and `drop` then ends those backends
   * by force. The pool answers the error they raise, which would otherwise be
   * thrown as an unhandled error and fail the run although every test passed.
   */
  readonly pool: (max: number) => Pool;
  readonly drop: () => Promise<void>;
}

/** The code Postgres gives a connection it ends by force: "terminating connection due to administrator command". */
const ENDED_BY_FORCE = '57P01';

function scratchPool(url: string, max: number): Pool {
  const pool = new Pool({ connectionString: url, max });
  pool.on('error', (error: Error & { code?: string }) => {
    if (error.code === ENDED_BY_FORCE) return;
    // Any other failure of an idle connection is the test's to see.
    queueMicrotask(() => {
      throw error;
    });
  });
  return pool;
}

async function onServer(statement: string): Promise<void> {
  const client = new Client({ connectionString: serverUrl });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `The integration tests need the Postgres of the compose environment (docker compose up --wait postgres). Could not connect: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

export async function createScratchDatabase(): Promise<ScratchDatabase> {
  // The name is generated here from hexadecimal digits, so it is safe to write into the statement.
  const name = `promenade_test_${randomBytes(6).toString('hex')}`;
  await onServer(`CREATE DATABASE ${name}`);

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;

  return {
    url: url.toString(),
    pool: (max) => scratchPool(url.toString(), max),
    drop: () => onServer(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`),
  };
}
