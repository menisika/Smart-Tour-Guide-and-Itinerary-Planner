import type { RequestLimit } from '../config/app-config.ts';

/** Whether a request passes, and — when it does not — in how many whole seconds one will. */
export interface Taken {
  readonly allowed: boolean;
  /** `0` when the request passes. */
  readonly retryAfterSeconds: number;
}

export interface TokenBucketsOptions {
  /** How many keys are held at most; beyond it the one used longest ago is forgotten. */
  readonly maxBuckets?: number;
  /** How often, at most, the keys that are full again are dropped. */
  readonly sweepEveryMs?: number;
}

interface Bucket {
  /** The limit the level was counted under. */
  readonly maxRequests: number;
  readonly windowMs: number;
  /**
   * What is in the bucket, in units of which one request costs `windowMs` and
   * `maxRequests` come back every millisecond — whole numbers throughout, so
   * a bucket is full again after exactly one window.
   */
  readonly level: number;
  readonly atMs: number;
  /** When the bucket is full again if nothing more is taken. */
  readonly fullAtMs: number;
}

/**
 * The limiter of the cheap endpoints (ADR-0028, point 2): a token bucket per
 * key, in the memory of the process. A bucket holds `maxRequests` tokens and
 * gets them back evenly over `windowSeconds`, so a caller may send a burst of
 * `maxRequests` and then one request every `windowSeconds / maxRequests`.
 *
 * - **No timer.** A bucket is brought up to date when it is asked, from the
 *   time the caller passes; nothing here keeps a process alive that should
 *   scale to zero.
 * - **Bounded.** A key whose bucket is full again says nothing a new bucket
 *   would not, so it is dropped — at most once per `sweepEveryMs`, on a
 *   request. However many keys a flood invents, at most `maxBuckets` are held.
 * - **Per process.** With one instance the limit is exact; with more it is
 *   approximate, which ADR-0028 accepts for cheap work.
 */
export class TokenBuckets {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxBuckets: number;
  private readonly sweepEveryMs: number;
  private sweptAtMs: number | null = null;

  constructor(options: TokenBucketsOptions = {}) {
    this.maxBuckets = options.maxBuckets ?? 100_000;
    this.sweepEveryMs = options.sweepEveryMs ?? 60_000;
  }

  /** How many keys are held now. */
  get size(): number {
    return this.buckets.size;
  }

  /** Takes one token of the key's bucket, if it has one. */
  take(key: string, limit: RequestLimit, nowMs: number): Taken {
    const windowMs = limit.windowSeconds * 1000;
    const capacity = limit.maxRequests * windowMs;
    const known = this.buckets.get(key);

    let level = capacity;
    let atMs = nowMs;
    // A bucket counted under another limit starts again, full, under the new one.
    if (known?.maxRequests === limit.maxRequests && known.windowMs === windowMs) {
      // A clock that stepped back gives nothing.
      atMs = Math.max(known.atMs, nowMs);
      level = Math.min(capacity, known.level + (atMs - known.atMs) * limit.maxRequests);
    }

    const allowed = level >= windowMs;
    if (allowed) level -= windowMs;

    // Written last, so the map stays ordered from the key used longest ago.
    this.buckets.delete(key);
    this.buckets.set(key, {
      maxRequests: limit.maxRequests,
      windowMs,
      level,
      atMs,
      fullAtMs: atMs + Math.ceil((capacity - level) / limit.maxRequests),
    });
    this.sweep(nowMs);

    return {
      allowed,
      retryAfterSeconds: allowed
        ? 0
        : Math.max(1, Math.ceil((windowMs - level) / limit.maxRequests / 1000)),
    };
  }

  private sweep(nowMs: number): void {
    this.sweptAtMs ??= nowMs;
    if (nowMs - this.sweptAtMs >= this.sweepEveryMs) {
      this.sweptAtMs = nowMs;
      for (const [key, bucket] of this.buckets) {
        if (bucket.fullAtMs <= nowMs) this.buckets.delete(key);
      }
    }

    while (this.buckets.size > this.maxBuckets) {
      const oldest = this.buckets.keys().next();
      if (oldest.done === true) break;
      this.buckets.delete(oldest.value);
    }
  }
}
