import {
  type WebPageReading,
  type WebPages,
  WebPagesError,
  WebPagesTimeoutError,
} from '../web-pages.port.ts';

/** What the double does to a reading instead of, or before, passing it on. */
export type WebPagesFault =
  /** Reject with a `WebPagesError`: the reading could not be made at all. */
  | { readonly kind: 'fail' }
  /** Reject with a `WebPagesTimeoutError` after `afterMs`. */
  | { readonly kind: 'time-out'; readonly afterMs?: number }
  /** Pass the reading on, `delayMs` late. */
  | { readonly kind: 'slow'; readonly delayMs: number };

/**
 * A fault-injecting double of the `WebPages` port (ADR-0027, point 6;
 * `NFR-11`): it wraps another reader — the recorded pages, usually — and can
 * be told to fail, to time out or to answer slowly, for the next readings or
 * until cleared. Every address it is asked is kept.
 */
export class FaultyWebPages implements WebPages {
  private readonly planted: { fault: WebPagesFault; remaining: number }[] = [];
  readonly asked: string[] = [];

  constructor(private readonly inner: WebPages) {}

  /** Applies `fault` to the next `times` readings (once by default). */
  inject(fault: WebPagesFault, times = 1): void {
    this.planted.push({ fault, remaining: times });
  }

  clear(): void {
    this.planted.length = 0;
  }

  async read(address: string): Promise<WebPageReading> {
    this.asked.push(address);
    const planted = this.planted[0];
    if (planted === undefined) return this.inner.read(address);
    planted.remaining -= 1;
    if (planted.remaining <= 0) this.planted.shift();
    const { fault } = planted;
    switch (fault.kind) {
      case 'fail':
        throw new WebPagesError(`The reading of ${address} could not be made.`);
      case 'time-out':
        await wait(fault.afterMs ?? 0);
        throw new WebPagesTimeoutError(`The reading of ${address} did not answer in time.`);
      case 'slow':
        await wait(fault.delayMs);
        return this.inner.read(address);
    }
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
