import type { HttpGet } from '../source-snapshots-store.ts';

/**
 * The network as the tests of Sources see it: it answers what a test serves
 * at an address — the content, or a status — and `404` for anything else,
 * and keeps every request it was sent. A test never reaches a Source.
 */
export class ServedNetwork {
  private readonly served = new Map<string, Uint8Array | number>();
  readonly requests: { readonly address: string; readonly userAgent: string | null }[] = [];

  serve(address: string, content: Uint8Array | string | number): void {
    this.served.set(
      address,
      typeof content === 'string' ? new TextEncoder().encode(content) : content,
    );
  }

  /** The addresses asked for since the last call, in order. */
  take(): string[] {
    return this.requests.splice(0).map((request) => request.address);
  }

  readonly get: HttpGet = (address, init) => {
    this.requests.push({ address, userAgent: init.headers['user-agent'] ?? null });
    const content = this.served.get(address);
    if (content === undefined) return Promise.resolve(new Response('not found', { status: 404 }));
    if (typeof content === 'number') return Promise.resolve(new Response('', { status: content }));
    return Promise.resolve(new Response(content.slice()));
  };
}
