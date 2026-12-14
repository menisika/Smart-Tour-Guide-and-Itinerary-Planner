import {
  type IdentityProvider,
  IdentityProviderError,
  IdentityProviderTimeoutError,
  type LinkOutcome,
  type PermanentCredential,
  type VerifiedToken,
} from '../identity-provider.port.ts';

export const identityProviderOperations = [
  'verifyToken',
  'createCustomToken',
  'link',
  'deleteUser',
  'setInternalRoles',
  'findPersonByAddress',
] as const;
export type IdentityProviderOperation = (typeof identityProviderOperations)[number];

/** What the double does to an operation instead of, or before, passing it on. */
export type Fault =
  /** Reject with an `IdentityProviderError`, as when the provider is down or refuses. */
  | { readonly kind: 'fail'; readonly error?: Error }
  /** Reject with an `IdentityProviderTimeoutError` after `afterMs`: the provider never answered. */
  | { readonly kind: 'time-out'; readonly afterMs?: number }
  /** Answer correctly, `delayMs` late. */
  | { readonly kind: 'slow'; readonly delayMs: number };

interface Planted {
  readonly fault: Fault;
  /** How many more calls it applies to; `Infinity` until cleared. */
  remaining: number;
}

/**
 * A fault-injecting double of the `IdentityProvider` (ADR-0027): it wraps
 * another provider — usually `InMemoryIdentityProvider` — and can be told to
 * fail, to time out or to answer slowly, for one call or until told otherwise.
 *
 * ```ts
 * const identities = new FaultyIdentityProvider(new InMemoryIdentityProvider());
 * identities.inject('verifyToken', { kind: 'fail' });   // the next verification fails
 * identities.injectAll({ kind: 'time-out', afterMs: 30_000 }); // the provider is gone
 * identities.clear();
 * ```
 *
 * It is a plain double for now; the shared harness of `S1.3-02` takes it over.
 * Delays use `setTimeout`, so a test can drive them with fake timers.
 */
export class FaultyIdentityProvider implements IdentityProvider {
  private readonly planted = new Map<IdentityProviderOperation, Planted[]>();
  /** Every operation attempted, in order, whether or not it was let through. */
  readonly calls: IdentityProviderOperation[] = [];

  constructor(private readonly inner: IdentityProvider) {}

  /** Applies `fault` to the next `times` calls of `operation` (once by default). */
  inject(operation: IdentityProviderOperation, fault: Fault, times = 1): void {
    const queue = this.planted.get(operation) ?? [];
    queue.push({ fault, remaining: times });
    this.planted.set(operation, queue);
  }

  /** Applies `fault` to every operation until `clear`: the provider as a whole is down or slow. */
  injectAll(fault: Fault): void {
    for (const operation of identityProviderOperations) this.inject(operation, fault, Infinity);
  }

  clear(): void {
    this.planted.clear();
  }

  verifyToken(token: string): Promise<VerifiedToken> {
    return this.through('verifyToken', () => this.inner.verifyToken(token));
  }

  createCustomToken(personId: string): Promise<string> {
    return this.through('createCustomToken', () => this.inner.createCustomToken(personId));
  }

  link(personId: string, credential: PermanentCredential): Promise<LinkOutcome> {
    return this.through('link', () => this.inner.link(personId, credential));
  }

  deleteUser(personId: string): Promise<void> {
    return this.through('deleteUser', () => this.inner.deleteUser(personId));
  }

  setInternalRoles(personId: string, roles: readonly string[]): Promise<void> {
    return this.through('setInternalRoles', () => this.inner.setInternalRoles(personId, roles));
  }

  findPersonByAddress(address: string): Promise<string | null> {
    return this.through('findPersonByAddress', () => this.inner.findPersonByAddress(address));
  }

  private async through<Answer>(
    operation: IdentityProviderOperation,
    pass: () => Promise<Answer>,
  ): Promise<Answer> {
    this.calls.push(operation);

    const fault = this.next(operation);
    if (fault === undefined) return pass();

    switch (fault.kind) {
      case 'fail':
        throw new IdentityProviderError(
          operation,
          fault.error ?? new Error('injected failure: the provider is unavailable'),
        );
      case 'time-out':
        await wait(fault.afterMs ?? 0);
        throw new IdentityProviderTimeoutError(operation);
      case 'slow':
        await wait(fault.delayMs);
        return pass();
    }
  }

  private next(operation: IdentityProviderOperation): Fault | undefined {
    const queue = this.planted.get(operation);
    const planted = queue?.[0];
    if (queue === undefined || planted === undefined) return undefined;

    planted.remaining -= 1;
    if (planted.remaining <= 0) queue.shift();
    return planted.fault;
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
