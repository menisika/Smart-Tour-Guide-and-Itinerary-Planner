import {
  defaultSourceClientSettings,
  SourceClient,
  type SourceClientSettings,
  type SourceClock,
  type SourceFetch,
} from '../source-client.ts';

/** How the clients of the tests name themselves. */
export const TEST_USER_AGENT = 'PromenadeTest/0.0 (client of a test)';

/** One answer of the fake: a status, its headers, a body. */
export interface FakeAnswer {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
}

/** A request the fake was sent. */
export interface FakeRequest {
  readonly url: URL;
  readonly method: string;
  readonly userAgent: string | undefined;
  readonly body: string | undefined;
}

/**
 * What the fake does with every request until told otherwise (ADR-0027,
 * point 6): answer, fail as an unreachable host fails, never answer until the
 * request is given up, or answer late.
 */
export type FakeMode =
  | { readonly kind: 'answer' }
  | { readonly kind: 'fail' }
  | { readonly kind: 'time-out' }
  | { readonly kind: 'slow'; readonly delayMs: number };

/**
 * The Sources as a double of `fetch`: a route answers the requests it matches
 * with its answers in turn, the last one again and again, and a request no
 * route matches is answered 404. It can be told to fail, to time out or to
 * answer slowly, and counts how many requests are in flight at once, so that
 * a test sees that they go one at a time. A test never reaches a Source.
 */
export class FakeSources {
  readonly requests: FakeRequest[] = [];
  /** The largest number of requests that were waiting for their answer at once. */
  mostAtOnce = 0;
  private inFlight = 0;
  private mode: FakeMode = { kind: 'answer' };
  private readonly routes: {
    matches: (url: URL, method: string) => boolean;
    answers: FakeAnswer[];
  }[] = [];

  /** Answers the requests `matches` accepts, the answers in turn. */
  on(matches: (url: URL, method: string) => boolean, ...answers: FakeAnswer[]): this {
    this.routes.push({ matches, answers: [...answers] });
    return this;
  }

  /** Does `mode` to every request from now on. */
  behave(mode: FakeMode): this {
    this.mode = mode;
    return this;
  }

  /** The requests whose parameter `name` has `value`. */
  sentWith(name: string, value: string): FakeRequest[] {
    return this.requests.filter((one) => one.url.searchParams.get(name) === value);
  }

  readonly fetch: SourceFetch = async (address, init) => {
    const url = new URL(address);
    this.requests.push({
      url,
      method: init.method,
      userAgent: init.headers['User-Agent'],
      body: init.body,
    });
    this.inFlight += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.inFlight);
    try {
      const mode = this.mode;
      if (mode.kind === 'fail') throw new TypeError('fetch failed: getaddrinfo ENOTFOUND');
      if (mode.kind === 'time-out') return await neverUntil(init.signal);
      // An answer takes a turn of the event loop, as one from the network does.
      await (mode.kind === 'slow'
        ? new Promise((resolve) => setTimeout(resolve, mode.delayMs))
        : new Promise((resolve) => setImmediate(resolve)));
      init.signal?.throwIfAborted();
      const route = this.routes.find((one) => one.matches(url, init.method));
      const answer =
        route === undefined ? { status: 404, body: 'not found' } : nextOf(route.answers);
      return responseOf(answer, init.method);
    } finally {
      this.inFlight -= 1;
    }
  };
}

/** A promise that settles only when the signal is aborted, with its reason. */
function neverUntil(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_, reject) => {
    signal?.addEventListener(
      'abort',
      () => {
        reject(signal.reason as Error);
      },
      { once: true },
    );
  });
}

function nextOf(answers: FakeAnswer[]): FakeAnswer {
  const answer = answers.length > 1 ? answers.shift() : answers[0];
  return answer ?? { status: 500, body: 'no answer' };
}

function responseOf(answer: FakeAnswer, method: string): Response {
  const status = answer.status ?? 200;
  const body =
    answer.body === undefined || method === 'HEAD' || status === 204 || status === 304
      ? null
      : answer.body instanceof Uint8Array
        ? answer.body.slice()
        : typeof answer.body === 'string'
          ? answer.body
          : JSON.stringify(answer.body);
  return new Response(body, { status, headers: { ...(answer.headers ?? {}) } });
}

/** Whether a request goes to the Action API of a host with these parameters. */
export function actionOf(host: string, parameters: Readonly<Record<string, string>>) {
  return (url: URL): boolean =>
    url.host === host &&
    url.pathname === '/w/api.php' &&
    Object.entries(parameters).every(([name, value]) => url.searchParams.get(name) === value);
}

/**
 * A clock that moves only when it is told to wait: what a client waits is
 * kept, in order, and costs a test no time.
 */
export class ManualClock implements SourceClock {
  /** Every wait asked for, in milliseconds, in order. */
  readonly waits: number[] = [];
  private at = 0;

  now(): number {
    return this.at;
  }

  sleep(milliseconds: number): Promise<void> {
    this.waits.push(milliseconds);
    this.at += milliseconds;
    return Promise.resolve();
  }

  /** Moves the clock as a request that takes that long would. */
  pass(milliseconds: number): void {
    this.at += milliseconds;
  }
}

/** The client of the fake, with a clock that waits for nothing. */
export function sourceClientOf(
  fake: FakeSources,
  settings: Partial<Omit<SourceClientSettings, 'userAgent'>> = {},
  clock: SourceClock = new ManualClock(),
): SourceClient {
  return new SourceClient(
    fake.fetch,
    { ...defaultSourceClientSettings, ...settings, userAgent: TEST_USER_AGENT },
    clock,
  );
}
