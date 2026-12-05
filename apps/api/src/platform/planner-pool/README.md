# The planner pool

On the server every planning run executes in a worker thread of this pool (ADR-0003, point 4; ADR-0006, point 10), so that a second of planning does not freeze the other requests of the instance (`NFR-13`). A run is still single-threaded, so the answer is the same bytes as on any other thread (`NFR-2`).

## Using it

`PlannerPoolModule` offers one `PlannerPool` to the whole process. A module injects it and never imports the planner:

```ts
import { PlannerPool } from '../../../platform/planner-pool/index.ts';

constructor(private readonly pool: PlannerPool) {}

const { answer, violations } = await this.pool.plan(problem);
const first = await this.pool.planFirstOptions(problem);
```

- `answer` is what `planRoute` of `@promenade/planner` returns for the problem.
- `violations` is what `verifyRoute` of `@promenade/verifier` found in the planned Route, checked in the same thread right after planning. It is empty for an accepted Route and when the answer holds no Route. What to do with a rejected Route is the caller's decision.
- `planFirstOptions` asks for the first options of a request in one run: `planFirstOptions` of the planner, which plans each of them once, one after another. Its `violations` are a list for each Route of the answer, in its order. Asking `plan` for each number in turn would plan the first option three times (`S1.1-12`).

Only the planning problem of `contracts` crosses into a thread, and only the answer and the violations come back: plain data, copied. The matrix of the problem is the one exception: it is written as one block of memory (`flattenTravelTimes` of `contracts`) and handed over to the thread, not copied — a request of the first city has millions of travel times, and copying them row by row cost more than planning did. Something that is not plain data is refused before it reaches a thread.

## What can go wrong

| `plan` rejects with      | When                                                                               | What a client hears                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `PlannerPoolBusyError`   | every thread is planning and the queue is full                                     | `server.busy`, status 503 — it is an `ApiError`, so the envelope filter answers it as it is |
| `PlannerTimedOutError`   | the run took longer than `timeoutSeconds`; the thread is stopped and replaced      | `planning.timed-out`, status 503 — nothing of the run is answered                           |
| `PlannerRunError`        | the planner or the verifier threw; the thread goes on with the next request        | `server.unexpected`                                                                         |
| `PlannerThreadError`     | the thread could not be loaded, crashed or exited; a new one replaces it on demand | `server.unexpected`                                                                         |
| `PlannerPoolClosedError` | the application is shutting down                                                   | `server.unexpected`                                                                         |

## The numbers

| Option           | Meaning                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------- |
| `size`           | worker threads; each plans one request at a time, so this is how many plans run at once |
| `queueLength`    | requests that may wait for a thread; one more is refused                                |
| `timeoutSeconds` | how long a thread may plan one request, counted from the moment it takes the request    |

All three come from the configuration of the API (`plannerPool`: `PLANNER_POOL_SIZE`, `PLANNER_POOL_QUEUE_LENGTH`, `PLANNER_TIMEOUT_SECONDS`). ADR-0003 sets the first two from a load test, not by assumption.

A run past its limit cannot be told to stop between two steps of the search, so its thread is stopped and another is started for the requests that wait. The request is refused rather than answered with what the search had found by then: that would depend on the speed of the machine, and a Route never does (`NFR-2`).

Threads are started when a request needs one and kept until the application shuts down. The only timer is the limit of a run in progress; nothing runs between requests (ADR-0024). `pool.load()` tells how many threads are alive, how many requests are running and waiting, and how many threads were ever started.

## The thread

`planner.worker.ts` is the file a thread runs. It imports `planRoute`, `planFirstOptions`, `verifyRoute` and `contracts` — nothing of the API — and loads them once, when the thread starts. It writes the matrix of each problem back into its rows before planning.

- **Built**, the pool starts `planner.worker.js` beside it in `dist`, and the two packages resolve to their `dist`, as everywhere at run time.
- **From sources**, in tests, the pool starts the `.ts` file, which Node.js runs as it is, with the `@promenade/source` condition, so the two packages resolve to their sources. The file therefore holds erasable TypeScript only: no decorators, no enums, and `import type` for every type.

## In tests

`testing/stage.ts` gives a pool whose threads can be held on a request — a deliberately long plan, computing without yielding — and told to fail. Behind the stage runs the real thread, so what is planned is planned for real:

```ts
const stage = stagedWorker();
const pool = new PlannerPool({ size: 2, queueLength: 0, timeoutSeconds: 60 }, stage.source);

stage.hold();
const plans = [pool.plan(problem), pool.plan(problem)];
await stage.whenBegun(2); // both threads are busy now
// … what must still work while they are …
stage.release();
```

Release the stage and close the pool when the test ends, also when it fails.
