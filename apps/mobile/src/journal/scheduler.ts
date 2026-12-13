import type { JournalSendReport } from '@promenade/contracts';

/** Whether the application is in the foreground, and when that changes. */
export interface ForegroundSignal {
  isForeground(): boolean;
  /** Calls `listener` on every change; returns the way to stop. */
  subscribe(listener: (foreground: boolean) => void): () => void;
}

export interface JournalSchedulerOptions {
  /** One pass of the sender over the device's database. */
  readonly pass: () => Promise<JournalSendReport>;
  readonly foreground: ForegroundSignal;
  readonly setTimer?: (action: () => void, milliseconds: number) => unknown;
  readonly clearTimer?: (timer: unknown) => void;
  /** From 0 up to, not including, 1; spreads the retries of many devices. */
  readonly random?: () => number;
  readonly firstDelayMs?: number;
  readonly longestDelayMs?: number;
}

export interface JournalScheduler {
  /** Something was written, or the person asked: send as soon as no pass is running. */
  nudge(): void;
  stop(): void;
}

/**
 * A pass of the sender followed, when it removed entries an acknowledgement
 * covered, by `then`: what waits for the server to hold what the entries did
 * — the walking lines of the versions they made are read back (ADR-0009,
 * point 5). The report is the pass's own; `then` failing changes nothing of it.
 */
export function thenWhenAcknowledged(
  pass: () => Promise<JournalSendReport>,
  then: () => Promise<unknown>,
): () => Promise<JournalSendReport> {
  return async () => {
    const report = await pass();
    if (report.removed > 0) await then().catch(() => undefined);
    return report;
  };
}

/**
 * The delay before retry number `attempt` (0 for the first): doubling from
 * `first`, never above `longest`, then spread by up to a quarter either way.
 */
export function backoffDelay(
  attempt: number,
  first: number,
  longest: number,
  random: () => number,
): number {
  const base = Math.min(longest, first * 2 ** Math.min(attempt, 30));
  return Math.round(base * (0.75 + random() * 0.5));
}

/**
 * Runs the sender while the application is in the foreground and only then
 * (ADR-0017, point 2). One pass at a time; after a pass that got no answer,
 * the next after a growing delay; after a refusal of the whole batch, after
 * the time the server named, or the same growing delay; when the application
 * goes to the background the waiting stops, and coming back sends at once.
 */
export function startJournalScheduler(options: JournalSchedulerOptions): JournalScheduler {
  const setTimer =
    options.setTimer ??
    ((action, ms) => {
      return setTimeout(action, ms);
    });
  const clearTimer =
    options.clearTimer ??
    ((timer) => {
      clearTimeout(timer as ReturnType<typeof setTimeout>);
    });
  const random = options.random ?? Math.random;
  const first = options.firstDelayMs ?? 2_000;
  const longest = options.longestDelayMs ?? 5 * 60_000;

  let timer: unknown = null;
  let running = false;
  let again = false;
  let attempt = 0;
  const state = { stopped: false };
  const isStopped = () => state.stopped;

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const wait = (milliseconds: number) => {
    cancelTimer();
    timer = setTimer(() => {
      timer = null;
      void run();
    }, milliseconds);
  };

  async function run(): Promise<void> {
    if (state.stopped || running || !options.foreground.isForeground()) return;
    cancelTimer();
    running = true;
    const result: { report: JournalSendReport | null } = { report: null };
    try {
      result.report = await options.pass();
    } catch {
      // A pass that threw — a closed database — is retried like one with no answer.
    } finally {
      running = false;
    }
    if (isStopped() || !options.foreground.isForeground()) return;

    const { report } = result;
    if (report === null || report.outcome === 'unreachable') {
      wait(backoffDelay(attempt++, first, longest, random));
    } else if (report.outcome === 'refused') {
      const named = report.refusal?.retryAfterSeconds ?? null;
      wait(named !== null ? named * 1_000 : backoffDelay(attempt++, first, longest, random));
    } else if (report.outcome === 'held') {
      // A newer server may apply what this one refused: look again, slowly.
      wait(longest);
    } else {
      attempt = 0;
      if (again || report.outcome === 'stopped') {
        again = false;
        void run();
      }
    }
  }

  const unsubscribe = options.foreground.subscribe((foreground) => {
    if (foreground) {
      attempt = 0;
      void run();
    } else {
      cancelTimer();
    }
  });

  return {
    nudge() {
      if (state.stopped) return;
      if (running) {
        again = true;
        return;
      }
      attempt = 0;
      void run();
    },
    stop() {
      state.stopped = true;
      cancelTimer();
      unsubscribe();
    },
  };
}
