/**
 * The API under the suite, which the suite can kill and start again.
 */
import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface ServerUnderTest {
  /** The API, as `http://127.0.0.1:8080`. */
  readonly baseUrl: string;
  /**
   * When to order the kill of a batch's handling, in milliseconds after the
   * request goes on: a range to draw from, earlier where a kill takes long to
   * land.
   */
  readonly killOffsets: readonly [number, number];
  /** Kills the API's process with SIGKILL; resolves once the order was carried out. */
  kill(): Promise<void>;
  /** Whether it was killed and not started again. */
  readonly killed: boolean;
  /** Starts it again when it was killed, and resolves once it answers. */
  restartIfKilled(): Promise<void>;
}

/** Waits until `GET /health/live` answers, which queries nothing (ADR-0024). */
export async function waitUntilLive(baseUrl: string, seconds: number): Promise<void> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    try {
      const answer = await fetch(`${baseUrl}/health/live`, { signal: AbortSignal.timeout(1000) });
      if (answer.ok) return;
    } catch {
      // Not up yet.
    }
    if (Date.now() > deadline)
      throw new Error(`The API at ${baseUrl} did not answer within ${seconds} s.`);
    await sleep(200);
  }
}

export interface ComposeServerOptions {
  readonly baseUrl: string;
  /**
   * The command that runs Compose for the environment, as words: `docker
   * compose` by default. The project and its ports come from the environment
   * of the process (`COMPOSE_PROJECT_NAME`, `PROMENADE_*_PORT`), as for any
   * other command of the environment.
   */
  readonly compose: readonly string[];
  /** The service of the API in `compose.yaml`. */
  readonly service: string;
}

/** The API of the compose environment: killed with `kill -s SIGKILL`, started again with `start`. */
export function composeServer(options: ComposeServerOptions): ServerUnderTest {
  const [command, ...prefix] = options.compose;
  if (command === undefined) throw new Error('No command to run Compose with.');
  let killed = false;

  const compose = async (...words: string[]) => {
    await run(command, [...prefix, ...words], { env: process.env });
  };

  return {
    baseUrl: options.baseUrl,
    // `docker compose kill` takes a few hundred milliseconds to land.
    killOffsets: [-400, 30],
    get killed() {
      return killed;
    },
    async kill() {
      killed = true;
      await compose('kill', '--signal', 'SIGKILL', options.service);
    },
    async restartIfKilled() {
      if (!killed) return;
      await compose('start', options.service);
      await waitUntilLive(options.baseUrl, 120);
      killed = false;
    },
  };
}
