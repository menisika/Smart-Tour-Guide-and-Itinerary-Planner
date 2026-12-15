import {
  type EmailMessage,
  type Notifier,
  NotifierError,
  NotifierTimeoutError,
} from '../notifier.port.ts';

/** What the double does to a sending instead of, or before, passing it on. */
export type NotifierFault =
  /** Reject with a `NotifierError`, as when the server is down or refuses the message. */
  | { readonly kind: 'fail' }
  /** Reject with a `NotifierTimeoutError` after `afterMs`: the server never answered. */
  | { readonly kind: 'time-out'; readonly afterMs?: number }
  /** Pass the message on, `delayMs` late. */
  | { readonly kind: 'slow'; readonly delayMs: number };

/**
 * A fault-injecting double of the `Notifier` (ADR-0027, point 6; `NFR-11`):
 * it wraps another notifier — usually a {@link RecordingNotifier} — and can
 * be told to fail, to time out or to answer slowly, for the next sendings or
 * until cleared.
 *
 * ```ts
 * const notifier = new FaultyNotifier(new RecordingNotifier());
 * notifier.inject({ kind: 'fail' });                  // the next sending fails
 * notifier.inject({ kind: 'slow', delayMs: 200 }, Infinity);
 * notifier.clear();
 * ```
 */
export class FaultyNotifier implements Notifier {
  private readonly planted: { fault: NotifierFault; remaining: number }[] = [];
  /** Every message handed to the double, let through or not. */
  readonly calls: EmailMessage[] = [];

  constructor(private readonly inner: Notifier) {}

  /** Applies `fault` to the next `times` sendings (once by default). */
  inject(fault: NotifierFault, times = 1): void {
    this.planted.push({ fault, remaining: times });
  }

  clear(): void {
    this.planted.length = 0;
  }

  async sendEmail(message: EmailMessage): Promise<void> {
    this.calls.push(message);
    const planted = this.planted[0];
    if (planted === undefined) return this.inner.sendEmail(message);
    planted.remaining -= 1;
    if (planted.remaining <= 0) this.planted.shift();
    const { fault } = planted;
    switch (fault.kind) {
      case 'fail':
        throw new NotifierError('The e-mail channel refused the message.');
      case 'time-out':
        await wait(fault.afterMs ?? 0);
        throw new NotifierTimeoutError('The e-mail channel did not answer in time.');
      case 'slow':
        await wait(fault.delayMs);
        return this.inner.sendEmail(message);
    }
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
