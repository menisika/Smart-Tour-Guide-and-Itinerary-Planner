/**
 * The one client every Source is asked through (S1.3-03; ADR-0030, point 6;
 * ADR-0011, point 11) — the polite client of Wikimedia of S1.1-10, made
 * general:
 *
 * - Every request names the client by the configured `User-Agent`: the
 *   project and the address of its repository, and nothing personal
 *   (`AppConfig.cityData.sourcesUserAgent`). Whatever a caller says of it is
 *   replaced.
 * - Requests go one at a time, never in parallel, and those of one Source
 *   are spaced by the limit the Source states: a request starts no sooner
 *   than a minute divided by that number after the one before. Sources behind
 *   one limit — the interfaces of Wikimedia — share a group, and so a spacing.
 * - An answer of 429 or 503, or a success its caller reads as "wait" — the
 *   `maxlag` of the Action API — is sent again after the `Retry-After` it
 *   gives, a few times at most; then the Source counts as unavailable. A
 *   Source that asks for a longer wait than a run waits is not asked again
 *   before that wait is over — by this request or any other of its limit —
 *   and the request fails at once: {@link SourceAskedToWaitError}.
 * - It counts, per Source, the requests sent, throttled and failed: the
 *   ledger of runs writes them.
 *
 * Its waits and its time limits are timers — the `sleep` of the clock it is
 * given, and the limit on an answer's start — so it is used only by the batch
 * jobs, never on a request to the API (ADR-0024; `docs/development.md`, "The
 * Sources on one connector framework"). Making one starts nothing.
 */

/** A Source could not be read: it answered with an error, too often asked to wait, or was not reached. */
export class SourceUnavailableError extends Error {
  constructor(
    readonly sourceId: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`The Source "${sourceId}" could not be read: ${detail}`, options);
    this.name = 'SourceUnavailableError';
  }
}

/**
 * A Source asked for a wait longer than a run waits: it is not asked again
 * before `until`, and what asked it fails now, so that the run ends and the
 * snapshot in force stays (`NFR-11`).
 */
export class SourceAskedToWaitError extends SourceUnavailableError {
  constructor(
    sourceId: string,
    readonly host: string,
    /** When the Source may be asked again, in the milliseconds of the client's clock. */
    readonly until: number,
    detail: string,
  ) {
    super(sourceId, detail);
    this.name = 'SourceAskedToWaitError';
  }
}

/** The part of `fetch` the client calls: the platform's, or a double in tests. */
export type SourceFetch = (
  url: string,
  init: {
    readonly method: 'GET' | 'HEAD' | 'POST';
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
) => Promise<Response>;

/** The clock the client waits by: the platform's, or one a test moves. */
export interface SourceClock {
  /** Milliseconds, as `Date.now`. */
  now(): number;
  sleep(milliseconds: number): Promise<void>;
}

/** What a Source states it allows (ADR-0030, point 6). */
export interface SourceLimit {
  /** Requests a minute. */
  readonly requestsPerMinute: number;
  /** Sources behind one limit share its spacing; by default a Source is a group of its own. */
  readonly group?: string;
}

export interface SourceClientSettings {
  /** How a request names the client. */
  readonly userAgent: string;
  /** The limit of each Source, by its identifier. */
  readonly limits: Readonly<Record<string, SourceLimit>>;
  /** The limit of a Source the table does not name. */
  readonly defaultLimit: SourceLimit;
  /** How many times one request is sent before the Source counts as unavailable. */
  readonly attempts: number;
  /** The wait when an answer asks to wait and says not how long, in seconds. */
  readonly defaultRetrySeconds: number;
  /**
   * The longest wait a run waits for, in seconds. A Source that asks for a
   * longer one is not asked again before it is over, and the request fails.
   */
  readonly longestRetrySeconds: number;
  /**
   * How long an answer may take to begin — its status and headers — before
   * the request counts as failed, unless its caller says otherwise. The body
   * of a large file then takes as long as it takes.
   */
  readonly timeoutMs: number;
}

/**
 * The limits the Sources state, kept below them (ADR-0011, point 11):
 *
 * - The interfaces of Wikimedia allow 200 requests a minute to a client that
 *   names itself as their policy asks: the connectors of Wikidata, of its
 *   heritage and languages, and of Wikivoyage, the reader of photographs on
 *   Wikimedia Commons — its Action API and its thumbnails — and the reader of
 *   Wikipedia's articles for the Dossiers ask at half that, as one group.
 * - The query service of Wikidata allows about 4 queries a second and 240 a
 *   minute (v2), or 60 seconds of work a minute (v1); a query of a tile takes
 *   two to seven seconds (measured on 13 December 2026, `docs/development.md`),
 *   so it is asked 30 times a minute at most, one query at a time.
 * - Every other Source — a file of the map or of QRank, read once a run —
 *   is asked once a second at most.
 */
export const STATED_SOURCE_LIMITS: Readonly<Record<string, SourceLimit>> = {
  wikidata: { requestsPerMinute: 100, group: 'wikimedia' },
  'wikidata-heritage': { requestsPerMinute: 100, group: 'wikimedia' },
  'wikidata-languages': { requestsPerMinute: 100, group: 'wikimedia' },
  'wikivoyage-listings': { requestsPerMinute: 100, group: 'wikimedia' },
  'wikimedia-commons': { requestsPerMinute: 100, group: 'wikimedia' },
  wikipedia: { requestsPerMinute: 100, group: 'wikimedia' },
  'wikidata-query': { requestsPerMinute: 30 },
};

export const defaultSourceClientSettings: Omit<SourceClientSettings, 'userAgent'> = {
  limits: STATED_SOURCE_LIMITS,
  defaultLimit: { requestsPerMinute: 60 },
  attempts: 5,
  defaultRetrySeconds: 5,
  longestRetrySeconds: 120,
  timeoutMs: 90_000,
};

/** One request to a Source. */
export interface SourceRequest {
  readonly method?: 'GET' | 'HEAD' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /**
   * Whether a success asks to wait all the same — the `maxlag` of the Action
   * API, which answers 200 with an error. Read it from a clone.
   */
  readonly asksToWait?: (answer: Response) => Promise<boolean>;
  /**
   * How long the answer may take to begin, in milliseconds; `null` for no
   * limit. Left out, the client's own.
   */
  readonly timeoutMs?: number | null;
  /** Aborted when the run that asks is out of time. */
  readonly signal?: AbortSignal;
  /**
   * The stated limit the request falls under, when a Source is asked through
   * more than one interface — Wikidata's query service beside its Action
   * API; left out, the Source's own. The request is counted for the Source.
   */
  readonly limit?: string;
}

/** How many requests a Source was sent. */
export interface SourceTally {
  readonly sent: number;
  readonly throttled: number;
  readonly failed: number;
}

export const SOURCE_CLIENT = Symbol('SourceClient');

export const systemSourceClock: SourceClock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

export class SourceClient {
  /** Requests are chained so that one is sent only when the one before has its answer. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly lastStart = new Map<string, number>();
  /** Until when each limit's Sources asked not to be asked again, in the milliseconds of the clock. */
  private readonly waitUntil = new Map<string, number>();
  private readonly tallies = new Map<string, { sent: number; throttled: number; failed: number }>();

  constructor(
    private readonly http: SourceFetch,
    readonly settings: SourceClientSettings,
    private readonly clock: SourceClock = systemSourceClock,
  ) {
    for (const [sourceId, limit] of Object.entries(settings.limits)) checkLimit(sourceId, limit);
    checkLimit('the default', settings.defaultLimit);
  }

  /**
   * Sends one request to a Source, in turn and within its limit, and answers
   * the first answer that does not ask to wait. An answer that is not a
   * success, an error of the network and a time-out make the Source
   * unavailable: {@link SourceUnavailableError}.
   */
  send(sourceId: string, url: string, request: SourceRequest = {}): Promise<Response> {
    return this.inTurn(() => this.attempts(sourceId, url, request));
  }

  /** How many requests a Source was sent since the client was made. */
  tally(sourceId: string): SourceTally {
    const tally = this.tallies.get(sourceId);
    return tally === undefined ? { sent: 0, throttled: 0, failed: 0 } : { ...tally };
  }

  /** The limit a Source is asked within. */
  limitOf(sourceId: string): SourceLimit {
    return this.settings.limits[sourceId] ?? this.settings.defaultLimit;
  }

  private inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    const turn = this.queue.then(work, work);
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private counted(sourceId: string): { sent: number; throttled: number; failed: number } {
    let tally = this.tallies.get(sourceId);
    if (tally === undefined) {
      tally = { sent: 0, throttled: 0, failed: 0 };
      this.tallies.set(sourceId, tally);
    }
    return tally;
  }

  /** The group of the limit a request falls under: whose spacing and whose "retry after" it shares. */
  private groupOf(sourceId: string, request: SourceRequest): string {
    const limitName = request.limit ?? sourceId;
    return this.limitOf(limitName).group ?? limitName;
  }

  private async attempts(sourceId: string, url: string, request: SourceRequest): Promise<Response> {
    const tally = this.counted(sourceId);
    const host = hostOf(url);
    const group = this.groupOf(sourceId, request);
    const until = this.waitUntil.get(group);
    if (until !== undefined && this.clock.now() < until) {
      throw new SourceAskedToWaitError(
        sourceId,
        host,
        until,
        `${host} asked not to be asked again before ${new Date(until).toISOString()}; nothing was sent`,
      );
    }
    for (let attempt = 1; ; attempt += 1) {
      const answer = await this.once(sourceId, url, request);
      const waits =
        answer.status === 429 ||
        answer.status === 503 ||
        (answer.ok && request.asksToWait !== undefined && (await request.asksToWait(answer)));
      if (waits) {
        await answer.body?.cancel();
        tally.throttled += 1;
        const wait = this.waitOf(answer);
        if (wait > this.settings.longestRetrySeconds) {
          // Waiting less than asked would ask again too soon; waiting as long
          // would hold the run for longer than a run waits. The run ends here.
          const resumes = this.clock.now() + wait * 1000;
          this.waitUntil.set(group, resumes);
          tally.failed += 1;
          throw new SourceAskedToWaitError(
            sourceId,
            host,
            resumes,
            `${host} asked to wait ${String(wait)} s, longer than the ${String(this.settings.longestRetrySeconds)} s a run waits; it is not asked again before ${new Date(resumes).toISOString()}`,
          );
        }
        if (attempt >= this.settings.attempts) {
          tally.failed += 1;
          throw new SourceUnavailableError(sourceId, `${host} asked to wait ${attempt} times`);
        }
        await this.clock.sleep(wait * 1000);
        continue;
      }
      if (!answer.ok) {
        await answer.body?.cancel();
        tally.failed += 1;
        throw new SourceUnavailableError(sourceId, `${host} answered ${answer.status}`);
      }
      return answer;
    }
  }

  /** One request, after the spacing its Source's limit asks for. */
  private async once(sourceId: string, url: string, request: SourceRequest): Promise<Response> {
    const group = this.groupOf(sourceId, request);
    const spacing = Math.ceil(60_000 / this.limitOf(request.limit ?? sourceId).requestsPerMinute);
    const last = this.lastStart.get(group);
    if (last !== undefined) {
      const wait = last + spacing - this.clock.now();
      if (wait > 0) await this.clock.sleep(wait);
    }
    this.lastStart.set(group, this.clock.now());

    const tally = this.counted(sourceId);
    tally.sent += 1;
    const timeoutMs = request.timeoutMs === undefined ? this.settings.timeoutMs : request.timeoutMs;
    // The time limit covers the wait for the answer to begin, not its body: a
    // file of hundreds of megabytes is read for as long as it takes.
    const late = new AbortController();
    const timer =
      timeoutMs === null
        ? undefined
        : setTimeout(() => {
            late.abort(
              new DOMException(`no answer within ${String(timeoutMs)} ms`, 'TimeoutError'),
            );
          }, timeoutMs);
    const signals = [late.signal, ...(request.signal === undefined ? [] : [request.signal])];
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      if (name.toLowerCase() !== 'user-agent') headers[name] = value;
    }
    headers['User-Agent'] = this.settings.userAgent;
    try {
      return await this.http(url, {
        method: request.method ?? 'GET',
        headers,
        ...(request.body === undefined ? {} : { body: request.body }),
        signal: AbortSignal.any(signals),
      });
    } catch (error) {
      tally.failed += 1;
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new SourceUnavailableError(
        sourceId,
        timedOut
          ? `${hostOf(url)} did not answer within ${String(timeoutMs)} ms`
          : `${hostOf(url)} could not be reached: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** The wait an answer asks for, in seconds: its `Retry-After`, or the default when it says none. */
  private waitOf(answer: Response): number {
    const header = answer.headers.get('retry-after');
    let seconds = header === null ? Number.NaN : Number(header);
    if (header !== null && !Number.isFinite(seconds)) {
      // An HTTP date instead of a number of seconds.
      const at = Date.parse(header);
      if (!Number.isNaN(at)) seconds = Math.max(0, Math.ceil((at - this.clock.now()) / 1000));
    }
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : this.settings.defaultRetrySeconds;
  }
}

function checkLimit(sourceId: string, limit: SourceLimit): void {
  if (!Number.isFinite(limit.requestsPerMinute) || limit.requestsPerMinute <= 0) {
    throw new Error(
      `The limit of ${sourceId} is ${String(limit.requestsPerMinute)} requests a minute: it must be above zero.`,
    );
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
