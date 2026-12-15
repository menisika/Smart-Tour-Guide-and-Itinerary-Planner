import {
  type LanguageModel,
  type LanguageModelRequest,
  type LanguageModelResponse,
  LanguageModelUnavailableError,
} from '../language-model.port.ts';

/** What the double does to a call instead of, or before, passing it on. */
export type LanguageModelFault =
  /** Reject as when no model answers: no key, a host down, a daily limit spent. */
  | { readonly kind: 'fail'; readonly retryAfterSeconds?: number }
  /** Reject after `afterMs`, as when the host never answered. */
  | { readonly kind: 'time-out'; readonly afterMs?: number }
  /** Pass the call on, `delayMs` late. */
  | { readonly kind: 'slow'; readonly delayMs: number };

/**
 * A fault-injecting double of the `LanguageModel` port (ADR-0027, point 6;
 * `NFR-11`): it wraps another model — the replay adapter, or a function a
 * test writes — and can be told to fail, to time out or to answer slowly,
 * for the next calls or until cleared. What depends on a model waits and
 * resumes (ADR-0004, point 12).
 */
export class FaultyLanguageModel implements LanguageModel {
  private readonly planted: { fault: LanguageModelFault; remaining: number }[] = [];
  /** Every request handed to the double, let through or not. */
  readonly calls: LanguageModelRequest[] = [];

  constructor(private readonly inner: LanguageModel) {}

  /** Applies `fault` to the next `times` calls (once by default). */
  inject(fault: LanguageModelFault, times = 1): void {
    this.planted.push({ fault, remaining: times });
  }

  clear(): void {
    this.planted.length = 0;
  }

  async complete(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    this.calls.push(request);
    const planted = this.planted[0];
    if (planted === undefined) return this.inner.complete(request);
    planted.remaining -= 1;
    if (planted.remaining <= 0) this.planted.shift();
    const { fault } = planted;
    switch (fault.kind) {
      case 'fail':
        throw new LanguageModelUnavailableError(
          'the double was told to fail',
          fault.retryAfterSeconds ?? null,
        );
      case 'time-out':
        await wait(fault.afterMs ?? 0);
        throw new LanguageModelUnavailableError('the double did not answer in time');
      case 'slow':
        await wait(fault.delayMs);
        return this.inner.complete(request);
    }
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
