import type { PositionFix } from '@promenade/triggers';

/** A silence between two fixes longer than the limit: what the device check reads first. */
export interface FixGap {
  readonly fromMs: number;
  readonly toMs: number;
  readonly seconds: number;
}

/** What one minute of fixes was like, with no position: how many came, and how sure they were. */
export interface FixMinute {
  readonly startMs: number;
  readonly fixes: number;
  readonly bestAccuracyMeters: number;
  readonly worstAccuracyMeters: number;
}

export interface FixReading {
  /** The silence the fix ended, when it was longer than the limit. */
  readonly gap: FixGap | null;
  /** The minute the fix closed, summed up. */
  readonly minute: FixMinute | null;
}

const MINUTE_MS = 60_000;

/**
 * Watches the stream of fixes for the log of the device check: the gaps
 * between them (`OUT-3` needs them without gaps), and a line a minute of how
 * many came and how sure they were. Nothing it gives holds a position.
 */
export function createFixWatch(options: { readonly gapMs: number }) {
  let lastMs: number | null = null;
  let current: { startMs: number; fixes: number; best: number; worst: number } | null = null;

  return {
    observe(fix: PositionFix): FixReading {
      const gap =
        lastMs !== null && fix.timestampMs - lastMs > options.gapMs
          ? {
              fromMs: lastMs,
              toMs: fix.timestampMs,
              seconds: Math.round((fix.timestampMs - lastMs) / 1000),
            }
          : null;
      if (lastMs === null || fix.timestampMs > lastMs) lastMs = fix.timestampMs;

      const startMs = Math.floor(fix.timestampMs / MINUTE_MS) * MINUTE_MS;
      let minute: FixMinute | null = null;
      if (current !== null && current.startMs !== startMs) {
        minute = {
          startMs: current.startMs,
          fixes: current.fixes,
          bestAccuracyMeters: Math.round(current.best),
          worstAccuracyMeters: Math.round(current.worst),
        };
        current = null;
      }
      current ??= { startMs, fixes: 0, best: fix.accuracyMeters, worst: fix.accuracyMeters };
      current.fixes += 1;
      current.best = Math.min(current.best, fix.accuracyMeters);
      current.worst = Math.max(current.worst, fix.accuracyMeters);

      return { gap, minute };
    },
  };
}
