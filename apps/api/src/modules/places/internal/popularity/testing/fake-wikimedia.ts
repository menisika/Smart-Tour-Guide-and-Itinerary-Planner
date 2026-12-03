import {
  defaultWikimediaClientSettings,
  type HttpAnswer,
  type HttpFetch,
  WikimediaClient,
} from '../connectors/wikimedia-client.ts';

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
}

/**
 * The interfaces of Wikimedia as a double of `fetch`: a route answers the
 * requests it matches with its answers in turn, the last one again and again.
 * A request no route matches is answered 404. It counts how many requests
 * are in flight at once, so that a test sees that they go one at a time.
 */
export class FakeWikimedia {
  readonly requests: FakeRequest[] = [];
  /** The largest number of requests that were waiting for their answer at once. */
  mostAtOnce = 0;
  private inFlight = 0;
  private readonly routes: {
    matches: (url: URL, method: string) => boolean;
    answers: FakeAnswer[];
  }[] = [];

  /** Answers the requests `matches` accepts, the answers in turn. */
  on(matches: (url: URL, method: string) => boolean, ...answers: FakeAnswer[]): this {
    this.routes.push({ matches, answers: [...answers] });
    return this;
  }

  /** The requests whose parameter `name` has `value`. */
  sentWith(name: string, value: string): FakeRequest[] {
    return this.requests.filter((one) => one.url.searchParams.get(name) === value);
  }

  readonly fetch: HttpFetch = async (address, init) => {
    const url = new URL(address);
    this.requests.push({ url, method: init.method, userAgent: init.headers['User-Agent'] });
    this.inFlight += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.inFlight);
    try {
      // An answer takes a turn of the event loop, as one from the network does.
      await new Promise((resolve) => setImmediate(resolve));
      const route = this.routes.find((one) => one.matches(url, init.method));
      const answer =
        route === undefined ? { status: 404, body: 'not found' } : nextOf(route.answers);
      return answerOf(answer);
    } finally {
      this.inFlight -= 1;
    }
  };
}

function nextOf(answers: FakeAnswer[]): FakeAnswer {
  const answer = answers.length > 1 ? answers.shift() : answers[0];
  return answer ?? { status: 500, body: 'no answer' };
}

function answerOf(answer: FakeAnswer): HttpAnswer {
  const headers = new Map(
    Object.entries(answer.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const body =
    answer.body === undefined
      ? ''
      : typeof answer.body === 'string'
        ? answer.body
        : JSON.stringify(answer.body);
  return {
    status: answer.status ?? 200,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: () => Promise.resolve(body),
  };
}

/** Whether a request goes to the Action API of a host with these parameters. */
export function actionOf(host: string, parameters: Readonly<Record<string, string>>) {
  return (url: URL): boolean =>
    url.host === host &&
    url.pathname === '/w/api.php' &&
    Object.entries(parameters).every(([name, value]) => url.searchParams.get(name) === value);
}

/** A client of the fake that waits for nothing. */
export function clientOfFake(fake: FakeWikimedia): WikimediaClient {
  return new WikimediaClient(
    fake.fetch,
    { ...defaultWikimediaClientSettings, userAgent: TEST_USER_AGENT },
    () => Promise.resolve(),
  );
}
