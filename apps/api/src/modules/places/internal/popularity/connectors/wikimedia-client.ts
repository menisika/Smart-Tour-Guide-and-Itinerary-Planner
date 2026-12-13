/**
 * The public interfaces of Wikimedia — Wikidata, the Wikivoyages — and the
 * files published beside them, asked through the client of every Source
 * (`sources/source-client.ts`; ADR-0030, point 6): it names the client, keeps
 * the stated limit of the Source and obeys "retry after".
 *
 * What this adds is Wikimedia's own: a request to the Action API carries
 * `maxlag`, so that it waits when the database replicas lag, and an answer
 * that says "maxlag" is sent again after its `Retry-After`, as a 429 is.
 */
import type { z } from 'zod';

import { type SourceClient, SourceUnavailableError } from '../../sources/source-client.ts';

export interface WikimediaClientSettings {
  /** The lag of the replicas, in seconds, above which the Action API asks to wait. */
  readonly maxlagSeconds: number;
}

export const defaultWikimediaClientSettings: WikimediaClientSettings = { maxlagSeconds: 5 };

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
  constructor(
    readonly sources: SourceClient,
    private readonly settings: WikimediaClientSettings = defaultWikimediaClientSettings,
  ) {}

  /**
   * One request to the Action API of a wiki (`https://<host>/w/api.php`), by
   * GET, with `format=json`, `formatversion=2` and `maxlag`; the answer is
   * checked with `schema`.
   */
  async action<Answer>(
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
    const answer = await this.sources.send(sourceId, url, {
      headers: { Accept: 'application/json' },
      asksToWait: async (one) => isMaxlag(await one.clone().text()),
    });
    const text = await answer.text();
    let parsed: ReturnType<z.ZodType<Answer>['safeParse']>;
    try {
      parsed = schema.safeParse(JSON.parse(text));
    } catch (error) {
      throw new SourceUnavailableError(
        sourceId,
        `${host} answered with something that is not JSON`,
        {
          cause: error,
        },
      );
    }
    if (!parsed.success) {
      throw new SourceUnavailableError(
        sourceId,
        `${host} answered with something this client does not read: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  /** The `Last-Modified` day of a file, `YYYY-MM-DD`, or `null` when the server does not say. */
  async lastModified(sourceId: string, url: string): Promise<string | null> {
    const answer = await this.sources.send(sourceId, url, { method: 'HEAD' });
    await answer.body?.cancel();
    const header = answer.headers.get('last-modified');
    if (header === null) return null;
    const day = new Date(header);
    return Number.isNaN(day.getTime()) ? null : day.toISOString().slice(0, 10);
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
