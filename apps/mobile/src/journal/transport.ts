import type {
  JournalAcknowledgement,
  JournalBatch,
  JournalTransport,
  JournalTransportAnswer,
} from '@promenade/contracts';

/** What the transport needs of the application; `device-journal.ts` hands it the real ones. */
export interface JournalTransportDependencies {
  /** Makes the Guest if the device holds nobody and gives a token (`ensureGuest`, ADR-0019, point 1). */
  readonly ensureGuest: () => Promise<unknown>;
  /** Asks `POST /api/journal` with the client's version and the person's token. */
  readonly send: (
    batch: JournalBatch,
  ) => Promise<
    | { readonly kind: 'ok'; readonly data: JournalAcknowledgement }
    | { readonly kind: 'refused'; readonly code: string; readonly retryAfterSeconds: number | null }
    | { readonly kind: 'unreachable' }
  >;
}

/**
 * The transport of the phone: the Guest is made before the first batch, and
 * nothing the network or the sign-in does is thrown — a Guest that cannot be
 * made is no answer, and the batch waits.
 */
export function createJournalTransport(
  dependencies: JournalTransportDependencies,
): JournalTransport {
  return async (batch): Promise<JournalTransportAnswer> => {
    try {
      await dependencies.ensureGuest();
      const answer = await dependencies.send(batch);
      if (answer.kind === 'ok') return { kind: 'acknowledged', acknowledgement: answer.data };
      return answer;
    } catch {
      return { kind: 'unreachable' };
    }
  };
}
