/**
 * A polite client of the public interfaces of Wikimedia — Wikidata, the
 * Wikivoyages — and of the files published beside them (ADR-0030, point 6).
 *
 * - Every request names the client by the configured `User-Agent`: a name and
 *   nothing personal (`AppConfig.cityData.sourcesUserAgent`).
 * - Requests go one at a time, never in parallel.
 * - A request to the Action API carries `maxlag`, so that it waits when the
 *   database replicas lag. An answer that says "maxlag", a 429 or a 503 is
 *   repeated after the `Retry-After` the answer gives, a few times at most;
 *   then the Source counts as unavailable.
 *
 * It holds no timer of its own: the wait is the `sleep` it is given, and it
 * runs in a batch job only (ADR-0024).
 */
import type { z } from 'zod';

import { SourceUnavailableError } from '../popularity-source.ts';

/** What the client needs of an answer: the part of the Fetch API it reads. */
export interface HttpAnswer {
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/** The part of `fetch` the client calls. */
export type HttpFetch = (
  url: string,
  init: { readonly method: 'GET' | 'HEAD'; readonly headers: Readonly<Record<string, string>> },
) => Promise<HttpAnswer>;

export interface WikimediaClientSettings {
  /** How a request names the client. */
  readonly userAgent: string;
  /** How many times one request is sent before the Source counts as unavailable. */
  readonly attempts: number;
  /** The lag of the replicas, in seconds, above which the Action API asks to wait. */
  readonly maxlagSeconds: number;
  /** The wait when an answer asks to wait and says not how long, in seconds. */
  readonly defaultRetrySeconds: number;
  /** The longest wait the client accepts, in seconds; a longer `Retry-After` is cut to it. */
  readonly longestRetrySeconds: number;
}

export const defaultWikimediaClientSettings: Omit<WikimediaClientSettings, 'userAgent'> = {
  attempts: 5,
  maxlagSeconds: 5,
  defaultRetrySeconds: 5,
  longestRetrySeconds: 120,
};

export const WIKIMEDIA_CLIENT = Symbol('WikimediaClient');

/** How many items or titles one request of the Action API may name. */
export const ACTION_BATCH = 50;

/** Splits a list into batches of `size`, in order. */
export function batchesOf<Item>(items: readonly Item[], size = ACTION_BATCH): Item[][] {
  const batches: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size));
  }
  return batches;
}

export class WikimediaClient {
  /** Requests are chained so that one is sent only when the one before has its answer. */
  private queue: Promise<unknown> = Promise.resolve();
  /** How many requests were sent, waits included: for a run's report and for tests. */
  sent = 0;

  constructor(
    private readonly http: HttpFetch,
    private readonly settings: WikimediaClientSettings,
    private readonly sleep: (milliseconds: number) => Promise<void>,
  ) {}

  /**
   * One request to the Action API of a wiki (`https://<host>/w/api.php`), by
   * GET, with `format=json`, `formatversion=2` and `maxlag`; the answer is
   * checked with `schema`.
   */
  action<Answer>(
    sourceId: string,
    host: string,
    parameters: Readonly<Record<string, string>>,
    schema: z.ZodType<Answer>,
  ): Promise<Answer> {
    const query = new URLSearchParams({
      ...parameters,
      format: 'json',
      formatversion: '2',
      maxlag: String(this.settings.maxlagSeconds),
    });
    const url = `https://${host}/w/api.php?${query.toString()}`;
    return this.inTurn(async () => {
      const text = await this.send(sourceId, url, 'GET', (answer, body) => {
        if (answer.status === 429 || answer.status === 503) return true;
        return answer.status === 200 && isMaxlag(body);
      });
      const parsed = schema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        throw new SourceUnavailableError(
          sourceId,
          `${host} answered with something this client does not read: ${parsed.error.message}`,
        );
      }
      return parsed.data;
    });
  }

  /** The `Last-Modified` day of a file, `YYYY-MM-DD`, or `null` when the server does not say. */
  lastModified(sourceId: string, url: string): Promise<string | null> {
    return this.inTurn(async () => {
      const answer = await this.attempt(
        sourceId,
        url,
        'HEAD',
        (one) => one.status === 429 || one.status === 503,
      );
      const header = answer.headers.get('last-modified');
      if (header === null) return null;
      const day = new Date(header);
      return Number.isNaN(day.getTime()) ? null : day.toISOString().slice(0, 10);
    });
  }

  private inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    const turn = this.queue.then(work, work);
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private async send(
    sourceId: string,
    url: string,
    method: 'GET' | 'HEAD',
    asksToWait: (answer: HttpAnswer, body: string) => boolean,
  ): Promise<string> {
    for (let attempt = 1; ; attempt += 1) {
      const answer = await this.request(sourceId, url, method);
      const body = await answer.text();
      if (asksToWait(answer, body)) {
        if (attempt >= this.settings.attempts) {
          throw new SourceUnavailableError(
            sourceId,
            `${new URL(url).host} asked to wait ${attempt} times`,
          );
        }
        await this.sleep(this.waitOf(answer) * 1000);
        continue;
      }
      if (answer.status < 200 || answer.status > 299) {
        throw new SourceUnavailableError(
          sourceId,
          `${new URL(url).host} answered ${answer.status}`,
        );
      }
      return body;
    }
  }

  private async attempt(
    sourceId: string,
    url: string,
    method: 'GET' | 'HEAD',
    asksToWait: (answer: HttpAnswer) => boolean,
  ): Promise<HttpAnswer> {
    for (let attempt = 1; ; attempt += 1) {
      const answer = await this.request(sourceId, url, method);
      if (!asksToWait(answer)) {
        if (answer.status < 200 || answer.status > 299) {
          throw new SourceUnavailableError(
            sourceId,
            `${new URL(url).host} answered ${answer.status}`,
          );
        }
        return answer;
      }
      if (attempt >= this.settings.attempts) {
        throw new SourceUnavailableError(
          sourceId,
          `${new URL(url).host} asked to wait ${attempt} times`,
        );
      }
      await this.sleep(this.waitOf(answer) * 1000);
    }
  }

  private async request(
    sourceId: string,
    url: string,
    method: 'GET' | 'HEAD',
  ): Promise<HttpAnswer> {
    this.sent += 1;
    try {
      return await this.http(url, {
        method,
        headers: { 'User-Agent': this.settings.userAgent, Accept: 'application/json' },
      });
    } catch (error) {
      throw new SourceUnavailableError(
        sourceId,
        `${new URL(url).host} could not be reached: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  /** The wait an answer asks for, in seconds: its `Retry-After`, within the limits. */
  private waitOf(answer: HttpAnswer): number {
    const header = answer.headers.get('retry-after');
    const seconds = header === null ? Number.NaN : Number(header);
    const wait =
      Number.isFinite(seconds) && seconds >= 0 ? seconds : this.settings.defaultRetrySeconds;
    return Math.min(wait, this.settings.longestRetrySeconds);
  }
}

/** Whether an answer of the Action API is the error "the replicas lag too much". */
function isMaxlag(body: string): boolean {
  if (!body.includes('maxlag')) return false;
  try {
    const parsed = JSON.parse(body) as { error?: { code?: unknown } };
    return parsed.error?.code === 'maxlag';
  } catch {
    return false;
  }
}
