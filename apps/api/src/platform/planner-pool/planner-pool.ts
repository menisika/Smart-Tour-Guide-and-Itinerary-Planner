import { Worker } from 'node:worker_threads';

import { Logger } from '@nestjs/common';
import { flattenTravelTimes, type PlannedRoute, type PlanningProblem } from '@promenade/contracts';

import { ApiError } from '../http/index.ts';
import type {
  CheckedAnswer,
  CheckedOptions,
  PlanFailure,
  PlanReply,
  PlanRequest,
  PlanResult,
  ThreadEdit,
  ThreadEdited,
} from './planner.worker.ts';

export type { CheckedAnswer, CheckedOptions, ThreadEdit, ThreadEdited } from './planner.worker.ts';

/** What a request asks of a thread besides its problem. */
type Asked = PlanRequest extends infer Request
  ? Request extends PlanRequest
    ? Omit<Request, 'id' | 'problem' | 'travel'>
    : never
  : never;

/** How many planning runs the instance takes at once; both numbers are configuration. */
export interface PlannerPoolOptions {
  /** Worker threads. Each plans one request at a time, so this is how many plans run at once. */
  readonly size: number;
  /** Requests that may wait for a thread. One more is refused as `server.busy`. */
  readonly queueLength: number;
  /**
   * How long a thread may plan one request. A run still going then is stopped
   * — its thread with it — and the request is refused as `planning.timed-out`.
   */
  readonly timeoutSeconds: number;
}

/** What the pool is doing now. */
export interface PlannerPoolLoad {
  /** Threads alive, busy or not. */
  readonly threads: number;
  /** Requests a thread is planning. */
  readonly running: number;
  /** Requests waiting for a thread. */
  readonly waiting: number;
  /** Threads started since the pool was made; more than `threads` when one was lost and replaced. */
  readonly started: number;
}

/** The file a thread of the pool runs, and how the thread is started. */
export interface WorkerSource {
  readonly url: URL;
  /**
   * The Node.js options of the thread. Left out, the thread takes those of the
   * process.
   */
  readonly execArgv?: readonly string[];
  readonly workerData?: unknown;
}

const fromSources = new URL(import.meta.url).pathname.endsWith('.ts');

/**
 * The thread of the pool: `planner.worker`, beside this file.
 *
 * Built, the pool is `dist/…/planner-pool.js`, the thread is the `.js` beside
 * it, and the planner and the verifier are the `dist` of their packages, as
 * Node.js resolves them. From sources — in tests — the thread is the `.ts`
 * file, which Node.js runs as it is, and it is told the `@promenade/source`
 * condition so that the two packages resolve to their sources too.
 */
export const plannerWorker: WorkerSource = fromSources
  ? {
      url: new URL('./planner.worker.ts', import.meta.url),
      execArgv: ['--conditions=@promenade/source'],
    }
  : { url: new URL('./planner.worker.js', import.meta.url) };

/**
 * Every thread is planning and the queue is full. The request is refused with
 * the stable code `server.busy` (status 503) instead of waiting without bound;
 * the same request can be sent again shortly.
 */
export class PlannerPoolBusyError extends ApiError {
  constructor() {
    super(
      'server.busy',
      'Every planning thread is busy and the queue is full. Send the request again shortly.',
    );
    this.name = 'PlannerPoolBusyError';
  }
}

/**
 * The run took longer than the pool waits for one, and was stopped with its
 * thread. The request is refused with the stable code `planning.timed-out`
 * (status 503): nothing of the run is answered, since what a search finds by
 * a time depends on the machine and a Route never does (`NFR-2`).
 */
export class PlannerTimedOutError extends ApiError {
  constructor(seconds: number) {
    super(
      'planning.timed-out',
      `The plan took longer than ${seconds} s and was stopped. Send the request again.`,
    );
    this.name = 'PlannerTimedOutError';
  }
}

/** The planner or the verifier threw while answering a request. The thread goes on. */
export class PlannerRunError extends Error {
  constructor(readonly failure: PlanFailure) {
    super(`The planning run failed: ${failure.name}: ${failure.message}`);
    this.name = 'PlannerRunError';
    // The log shows where it failed inside the thread, not where the answer was read.
    if (failure.stack !== null) this.stack = `${this.name}: ${this.message}\n${failure.stack}`;
  }
}

/** The thread that was planning a request is gone: it failed to load, crashed or exited. */
export class PlannerThreadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PlannerThreadError';
  }
}

/** The pool was closed — the instance is shutting down — before the request was answered. */
export class PlannerPoolClosedError extends Error {
  constructor() {
    super('The planner pool is closed.');
    this.name = 'PlannerPoolClosedError';
  }
}

interface Job {
  readonly id: number;
  readonly asked: Asked;
  readonly problem: PlanningProblem;
  readonly resolve: (result: PlanResult) => void;
  readonly reject: (error: Error) => void;
  /** The timer of the run's limit, from the moment a thread takes the request. */
  timer: ReturnType<typeof setTimeout> | null;
}

interface Thread {
  readonly worker: Worker;
  /** The request the thread is planning, or `null` while it is free. */
  job: Job | null;
}

function assertOptions({ size, queueLength, timeoutSeconds }: PlannerPoolOptions): void {
  if (!Number.isSafeInteger(size) || size < 1) {
    throw new RangeError(`The planner pool needs at least one thread; its size is ${size}.`);
  }
  if (!Number.isSafeInteger(queueLength) || queueLength < 0) {
    throw new RangeError(
      `The queue length of the planner pool is a whole number from 0; it is ${queueLength}.`,
    );
  }
  if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1) {
    throw new RangeError(
      `The planner pool waits a whole number of seconds from 1 for a plan; it is ${timeoutSeconds}.`,
    );
  }
}

const MILLIS_PER_SECOND = 1000;

/**
 * The request a thread is sent: the problem with its matrix as one block,
 * which is handed over to the thread rather than copied.
 */
function requestOf(job: Job): { request: PlanRequest; transfer: ArrayBuffer[] } {
  const { problem } = job;
  const travel = flattenTravelTimes(problem.travel.seconds);
  const request = {
    ...job.asked,
    id: job.id,
    problem: { ...problem, travel: { avoidsStairs: problem.travel.avoidsStairs, seconds: [] } },
    travel,
  } as PlanRequest;
  return { request, transfer: [travel.seconds.buffer as ArrayBuffer] };
}

/**
 * The pool of worker threads every server-side planning run goes through
 * (ADR-0003, point 4; ADR-0006, point 10), so that a second of planning does
 * not freeze the other requests of the instance (`NFR-13`).
 *
 * - A thread loads the planner and the verifier once and plans one request at
 *   a time; a run is single-threaded, so its answer does not depend on the
 *   thread, on the load or on the pool at all (`NFR-2`).
 * - Only the planning problem crosses into a thread, and only the answer and
 *   the verifier's violations come back: plain data, copied — but the matrix
 *   of the problem, which is handed over as one block of memory.
 * - At most `size` requests are planned at once and `queueLength` wait; one
 *   more is refused with `server.busy`.
 * - A run that takes longer than `timeoutSeconds` is stopped with its thread,
 *   and its request is refused with `planning.timed-out`.
 * - Threads are started when a request needs one and kept until the pool is
 *   closed. The only timer is that of a run in progress, and nothing runs
 *   between requests (ADR-0024).
 */
export class PlannerPool {
  private readonly logger = new Logger('PlannerPool');
  private readonly threads = new Set<Thread>();
  private readonly free: Thread[] = [];
  private readonly waiting: Job[] = [];
  private started = 0;
  private lastId = 0;
  private closed = false;

  constructor(
    private readonly options: PlannerPoolOptions,
    private readonly source: WorkerSource = plannerWorker,
  ) {
    assertOptions(options);
  }

  /**
   * Plans the option the problem's number names in a thread of the pool, and
   * checks the planned Route there with the verifier. With `sparesPerStop`
   * above 0 the thread chooses the spare Places of the Route too
   * (`chooseSpares`). Rejects with {@link PlannerPoolBusyError} when every
   * thread is busy and the queue is full, and with
   * {@link PlannerTimedOutError} when the run takes too long.
   */
  async plan(problem: PlanningProblem, sparesPerStop = 0): Promise<CheckedAnswer> {
    const result = await this.submit({ ask: 'option', sparesPerStop }, problem);
    if (result.ask !== 'option') throw new Error('A thread answered another question.');
    return { answer: result.answer, violations: result.violations, spares: result.spares };
  }

  /**
   * Plans the first options of a request in one run of a thread — each of
   * them once, one after another (`planFirstOptions`) — and checks each of
   * their Routes there with the verifier, choosing their spare Places as
   * {@link plan} does. The option number of the problem is not read. Rejects
   * as {@link plan} does.
   */
  async planFirstOptions(problem: PlanningProblem, sparesPerStop = 0): Promise<CheckedOptions> {
    const result = await this.submit({ ask: 'first-options', sparesPerStop }, problem);
    if (result.ask !== 'first-options') throw new Error('A thread answered another question.');
    return { answer: result.answer, violations: result.violations, spares: result.spares };
  }

  /**
   * Applies an edit to a Route of the problem in a thread of the pool, by the
   * editing code of the planner, and checks the Route it gives with the
   * verifier (`EDT-1`). Rejects as {@link plan} does.
   */
  async edit(
    problem: PlanningProblem,
    route: PlannedRoute,
    edit: ThreadEdit,
  ): Promise<ThreadEdited> {
    const result = await this.submit({ ask: 'edit', route, edit }, problem);
    if (result.ask !== 'edit') throw new Error('A thread answered another question.');
    return result.edited;
  }

  /** The spare Places of a Route of the problem (`chooseSpares`). Rejects as {@link plan} does. */
  async spares(
    problem: PlanningProblem,
    route: PlannedRoute,
    sparesPerStop: number,
  ): Promise<readonly string[]> {
    const result = await this.submit({ ask: 'spares', route, sparesPerStop }, problem);
    if (result.ask !== 'spares') throw new Error('A thread answered another question.');
    return result.spares;
  }

  private submit(asked: Asked, problem: PlanningProblem): Promise<PlanResult> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new PlannerPoolClosedError());
        return;
      }

      this.lastId += 1;
      const job: Job = { id: this.lastId, asked, problem, resolve, reject, timer: null };
      const thread = this.freeThread();

      if (thread !== null) this.give(thread, job);
      else if (this.waiting.length < this.options.queueLength) this.waiting.push(job);
      else reject(new PlannerPoolBusyError());
    });
  }

  load(): PlannerPoolLoad {
    return {
      threads: this.threads.size,
      running: this.threads.size - this.free.length,
      waiting: this.waiting.length,
      started: this.started,
    };
  }

  /** Stops every thread. Requests not answered yet are rejected; later ones are too. */
  async close(): Promise<void> {
    this.closed = true;
    const closing = new PlannerPoolClosedError();

    for (const job of this.waiting.splice(0)) job.reject(closing);

    const threads = [...this.threads];
    this.threads.clear();
    this.free.length = 0;

    await Promise.all(
      threads.map((thread) => {
        if (thread.job !== null) this.end(thread.job).reject(closing);
        thread.job = null;
        return thread.worker.terminate();
      }),
    );
  }

  /** A thread with nothing to do — a new one while the pool is not full — or `null`. */
  private freeThread(): Thread | null {
    const thread = this.free.pop();
    if (thread !== undefined) return thread;
    return this.threads.size < this.options.size ? this.start() : null;
  }

  private start(): Thread {
    const { url, execArgv, workerData } = this.source;
    const worker = new Worker(url, {
      name: 'planner',
      workerData,
      ...(execArgv === undefined ? {} : { execArgv: [...execArgv] }),
    });
    // The server keeps the process alive, not an idle thread.
    worker.unref();

    const thread: Thread = { worker, job: null };
    this.threads.add(thread);
    this.started += 1;

    worker.on('message', (reply: PlanReply) => {
      this.settle(thread, reply);
    });
    worker.on('error', (error) => {
      this.lose(thread, new PlannerThreadError('A planning thread failed.', { cause: error }));
    });
    worker.on('exit', (code) => {
      this.lose(thread, new PlannerThreadError(`A planning thread exited with code ${code}.`));
    });

    return thread;
  }

  private give(thread: Thread, job: Job): void {
    thread.job = job;
    try {
      const { request, transfer } = requestOf(job);
      thread.worker.postMessage(request, transfer);
    } catch (error) {
      // What was handed over is not plain data and cannot be copied to a thread.
      thread.job = null;
      job.reject(error instanceof Error ? error : new Error(String(error)));
      this.release(thread);
      return;
    }

    const { timeoutSeconds } = this.options;
    job.timer = setTimeout(() => {
      this.timeOut(thread, job);
    }, timeoutSeconds * MILLIS_PER_SECOND);
    // The server keeps the process alive, not a run's limit.
    job.timer.unref();
  }

  /** The job is answered or given up: its limit no longer runs. */
  private end(job: Job): Job {
    if (job.timer !== null) clearTimeout(job.timer);
    job.timer = null;
    return job;
  }

  private settle(thread: Thread, reply: PlanReply): void {
    const job = thread.job;
    // Only the request the thread holds is answered; anything else is not ours.
    if (job?.id !== reply.id) return;

    thread.job = null;
    this.end(job);
    if (reply.ok) job.resolve(reply.result);
    else job.reject(new PlannerRunError(reply.failure));
    this.release(thread);
  }

  /**
   * The run went on past the limit. A thread cannot be told to stop between
   * two steps of a search, so it is stopped and another takes its place for
   * the requests that wait.
   */
  private timeOut(thread: Thread, job: Job): void {
    if (thread.job !== job || !this.threads.delete(thread)) return;

    thread.job = null;
    job.timer = null;
    const { timeoutSeconds } = this.options;
    this.logger.warn(`A plan took longer than ${timeoutSeconds} s; its thread was stopped.`);
    job.reject(new PlannerTimedOutError(timeoutSeconds));
    void thread.worker.terminate();
    this.refill();
  }

  /** The thread is free again: it takes the request that waited longest, or rests. */
  private release(thread: Thread): void {
    const next = this.waiting.shift();
    if (next === undefined) this.free.push(thread);
    else this.give(thread, next);
  }

  /** The thread is gone. Its request fails; those that wait get threads in its place. */
  private lose(thread: Thread, error: PlannerThreadError): void {
    // A thread that failed also exits, and one the pool stopped is not lost.
    if (!this.threads.delete(thread)) return;

    const resting = this.free.indexOf(thread);
    if (resting !== -1) this.free.splice(resting, 1);

    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
    this.logger.error(`${error.message}${cause}`);

    if (thread.job !== null) this.end(thread.job).reject(error);
    thread.job = null;
    this.refill();
  }

  /** Threads in place of those lost, for the requests that wait. */
  private refill(): void {
    while (this.threads.size < this.options.size) {
      const next = this.waiting.shift();
      if (next === undefined) break;
      this.give(this.start(), next);
    }
  }
}
