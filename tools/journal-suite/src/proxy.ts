/**
 * The network between the phones and the API: an HTTP proxy that forwards
 * every request of the journal and, for the batch a script names, drops it,
 * delays it, cuts its answer, sends it twice, or kills the phone or the API
 * at a chosen point of the exchange.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

import { DEVICE_HEADER } from './device-protocol.ts';
import type { Fault, FaultKind } from './script.ts';

/** The headers the API reads; the others stay with the proxy. */
const FORWARDED = ['authorization', 'content-type', 'accept', 'x-promenade-client'];

export interface ProxyHooks {
  /** Kills the process of the phone numbered `device` and returns once it is gone. */
  killDevice(device: number): Promise<void>;
  /** Orders the API's process killed; returns once it is gone. */
  killServer(): Promise<void>;
}

/** What one exchange through the proxy was, for the report of a script. */
export interface Exchange {
  readonly batch: number;
  readonly device: number;
  readonly fault: FaultKind | null;
  /**
   * The answer the server gave and the phone never read — with
   * `kill-device-after-server`, `cut-answer` and `stall` — or `null`.
   */
  readonly unread: { readonly status: number; readonly body: string } | null;
}

export interface FaultyProxy {
  readonly url: string;
  /** Plans the faults of the next batches, counted from 0 again, and forgets the exchanges. */
  plan(faults: ReadonlyMap<number, Fault>): void;
  readonly exchanges: readonly Exchange[];
  /** What went wrong in the proxy itself: a script with any of it fails. */
  readonly errors: readonly string[];
  /** Resolves once no request is passing through: a stalled one may outlive the pass that sent it. */
  idle(): Promise<void>;
  close(): Promise<void>;
}

export interface ProxyOptions {
  /** The API, as `http://127.0.0.1:8080`. */
  readonly upstream: string;
  readonly hooks: ProxyHooks;
  /** How long a stalled request waits: longer than the phone waits for an answer. */
  readonly stallMilliseconds: number;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function startProxy(options: ProxyOptions): Promise<FaultyProxy> {
  let faults: ReadonlyMap<number, Fault> = new Map();
  let batches = 0;
  let passing = 0;
  const quiet: (() => void)[] = [];
  const exchanges: Exchange[] = [];
  const errors: string[] = [];

  const forward = async (request: IncomingMessage, body: Buffer) => {
    const headers: Record<string, string> = {};
    for (const name of FORWARDED) {
      const value = request.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const method = request.method ?? 'GET';
    const answer = await fetch(`${options.upstream}${request.url ?? '/'}`, {
      method,
      headers,
      ...(method === 'GET' || method === 'HEAD' ? {} : { body }),
    });
    return {
      status: answer.status,
      contentType: answer.headers.get('content-type') ?? 'application/json',
      retryAfter: answer.headers.get('retry-after'),
      body: await answer.text(),
    };
  };

  const server: Server = createServer((request, response) => {
    passing += 1;
    void (async () => {
      const body = await bodyOf(request);
      const batch = batches;
      batches += 1;
      const device = Number.parseInt(String(request.headers[DEVICE_HEADER] ?? '0'), 10);
      const fault = faults.get(batch) ?? null;
      let unread: Exchange['unread'] = null;
      const record = () => exchanges.push({ batch, device, fault: fault?.kind ?? null, unread });

      try {
        if (fault?.kind === 'drop-request') {
          request.socket.destroy();
          return;
        }
        if (fault?.kind === 'kill-device-before-server') {
          await options.hooks.killDevice(device);
          response.destroy();
          return;
        }
        if (fault?.kind === 'delay') await sleep(fault.milliseconds);
        if (fault?.kind === 'stall') await sleep(options.stallMilliseconds);

        let killing: Promise<void> | null = null;
        let forwarding: ReturnType<typeof forward>;
        if (fault?.kind === 'kill-server-mid-batch') {
          if (fault.offset < 0) {
            killing = options.hooks.killServer();
            await sleep(-fault.offset);
            forwarding = forward(request, body);
          } else {
            forwarding = forward(request, body);
            await sleep(fault.offset);
            killing = options.hooks.killServer();
          }
        } else {
          forwarding = forward(request, body);
        }

        let answer: Awaited<ReturnType<typeof forward>>;
        try {
          answer = await forwarding;
          if (fault?.kind === 'duplicate-request') answer = await forward(request, body);
        } catch {
          // The API could not be reached, or died with the request: the phone gets no answer.
          await killing;
          response.destroy();
          return;
        }
        await killing;

        if (fault?.kind === 'cut-answer' || fault?.kind === 'stall') {
          unread = { status: answer.status, body: answer.body };
          response.destroy();
          return;
        }
        if (fault?.kind === 'kill-device-after-server') {
          unread = { status: answer.status, body: answer.body };
          await options.hooks.killDevice(device);
          response.destroy();
          return;
        }

        response.writeHead(answer.status, {
          'content-type': answer.contentType,
          ...(answer.retryAfter === null ? {} : { 'retry-after': answer.retryAfter }),
        });
        response.end(answer.body);
        if (fault?.kind === 'kill-device-after-answer') {
          await sleep(fault.milliseconds);
          await options.hooks.killDevice(device);
        }
      } finally {
        record();
      }
    })()
      .catch((error: unknown) => {
        // A fault of the proxy itself must fail the script, not pass as one of the network's.
        errors.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
        response.destroy();
      })
      .finally(() => {
        passing -= 1;
        if (passing === 0) {
          for (const resolve of quiet.splice(0)) resolve();
        }
      });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    plan(next) {
      faults = next;
      batches = 0;
      exchanges.length = 0;
      errors.length = 0;
    },
    exchanges,
    errors,
    idle: () =>
      passing === 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            quiet.push(resolve);
          }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error === undefined) resolve();
          else reject(error);
        });
      }),
  };
}
