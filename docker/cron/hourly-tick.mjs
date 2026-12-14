#!/usr/bin/env node
// @ts-check
/**
 * The scheduler of the local environment (ADR-0024, rule 3; S1.3-07): it
 * calls the tick of the API once an hour, as the cloud's one scheduler job
 * will (S2.0-11), and is nothing else. The API decides what is due and does
 * it; this only knocks.
 *
 *     node docker/cron/hourly-tick.mjs           every hour, on the hour, until stopped
 *     node docker/cron/hourly-tick.mjs --once    one tick now, and its report printed: the tick by hand
 *
 * Where the API is: `PROMENADE_API`, else `http://127.0.0.1:${PROMENADE_API_PORT:-8080}`.
 * Its credential: `SCHEDULER_SECRET`, the same secret the API is given.
 *
 * A tick that fails is logged and the next hour knocks again: the API keeps
 * what was due due, so nothing is lost. A second knock in one hour does
 * nothing, so a restart of this container costs nothing.
 */

const api = (
  process.env['PROMENADE_API'] ?? `http://127.0.0.1:${process.env['PROMENADE_API_PORT'] ?? '8080'}`
).replace(/\/+$/, '');
const secret = process.env['SCHEDULER_SECRET'];
const once = process.argv.includes('--once');

if (secret === undefined || secret === '') {
  console.error('SCHEDULER_SECRET is not set: the tick needs the credential the API is given.');
  process.exit(64);
}

/** One tick: the report of the API, or why there is none. */
async function tick() {
  const response = await fetch(`${api}/api/scheduler/tick`, {
    method: 'POST',
    headers: { 'x-promenade-scheduler': /** @type {string} */ (secret) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`the API answered ${response.status}: ${text}`);
  return text;
}

if (once) {
  try {
    console.log(await tick());
  } catch (error) {
    console.error(`tick failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
} else {
  // Stopping the container stops the wait at once.
  for (const signal of /** @type {const} */ (['SIGTERM', 'SIGINT'])) {
    process.on(signal, () => process.exit(0));
  }
  for (;;) {
    const now = Date.now();
    // A minute past the hour: the tick is of the hour it is called in.
    const next = Math.floor(now / 3_600_000) * 3_600_000 + 3_600_000 + 60_000;
    await new Promise((resolve) => setTimeout(resolve, next - now));
    try {
      console.log(`${new Date().toISOString()} ${await tick()}`);
    } catch (error) {
      console.error(
        `${new Date().toISOString()} tick failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
