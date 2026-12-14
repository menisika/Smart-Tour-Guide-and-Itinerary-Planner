import type { PageTransport, TransportAnswer } from './transport.ts';

/** How long one request may take, from its start to the last byte read. */
export const REQUEST_TIMEOUT_MS = 20_000;

/** The charset a page declares: in its header, else in a `<meta>` near its start; UTF-8 when none. */
function charsetOf(contentType: string | null, head: Uint8Array): string {
  const declared = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1];
  if (declared !== undefined) return declared;
  const start = new TextDecoder('latin1').decode(head.subarray(0, 4096));
  return /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1] ?? 'utf-8';
}

function decoded(bytes: Uint8Array, contentType: string | null): string {
  const charset = charsetOf(contentType, bytes);
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** The bytes of a body up to a limit; the rest is not read. */
async function bodyUpTo(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = (await reader.read()) as
      | { readonly done: true; readonly value?: undefined }
      | { readonly done: false; readonly value: Uint8Array };
    if (done) break;
    parts.push(value);
    size += value.byteLength;
    if (size >= limit) {
      await reader.cancel();
      break;
    }
  }
  const whole = new Uint8Array(Math.min(size, limit));
  let at = 0;
  for (const part of parts) {
    const room = whole.byteLength - at;
    if (room <= 0) break;
    whole.set(part.subarray(0, room), at);
    at += Math.min(part.byteLength, room);
  }
  return whole;
}

function causeCode(error: unknown): string | null {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === 'string' ? cause.code : null;
}

/**
 * The websites themselves: Node.js's own `fetch`, one GET per call, with the
 * client's name, no cookie and no redirect followed — the reader decides —,
 * bounded in time by an abort signal that only exists while the request
 * runs, and in size by the limit.
 */
export class FetchTransport implements PageTransport {
  async get(
    address: URL,
    request: { readonly userAgent: string; readonly limitBytes: number },
  ): Promise<TransportAnswer> {
    try {
      const response = await fetch(address, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent': request.userAgent,
          accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8,*/*;q=0.1',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const contentType = response.headers.get('content-type');
      const bytes = await bodyUpTo(response, request.limitBytes);
      return {
        kind: 'answer',
        status: response.status,
        location: response.headers.get('location'),
        contentType,
        body: decoded(bytes, contentType),
      };
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'timeout' };
      const code = causeCode(error);
      if (code === 'ENOTFOUND') return { kind: 'no-such-host' };
      if (code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'UND_ERR_HEADERS_TIMEOUT') {
        return { kind: 'timeout' };
      }
      return {
        kind: 'network',
        message: error instanceof Error ? `${error.message} ${code ?? ''}`.trim() : String(error),
      };
    }
  }
}
