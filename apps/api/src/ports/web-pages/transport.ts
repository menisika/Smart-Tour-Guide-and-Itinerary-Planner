/**
 * What a polite reader asks of the network: one GET of one address, its
 * answer decoded as text and cut at a size, and how it failed. Beneath the
 * port two transports answer it — the websites themselves and pages recorded
 * as files — so that the rules of reading (`polite-reader.ts`) are the same
 * for both and are tested once.
 */
export type TransportAnswer =
  | {
      readonly kind: 'answer';
      readonly status: number;
      /** Where a redirect points; `null` for any other answer. */
      readonly location: string | null;
      readonly contentType: string | null;
      readonly body: string;
    }
  | { readonly kind: 'no-such-host' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'network'; readonly message: string };

export interface PageTransport {
  get(
    address: URL,
    request: { readonly userAgent: string; readonly limitBytes: number },
  ): Promise<TransportAnswer>;
}
