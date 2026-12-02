import type { ErrorCode } from '@promenade/contracts';

/**
 * The one way a module answers with an error (ADR-0025, point 5): a code of
 * the registry in `contracts` and a message for developers. The exception
 * filter turns it into the error envelope with the status the code maps to.
 *
 * The message is read by developers only: no personal data, no stack, no
 * detail of the database. People see a text the client chooses by code.
 */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** What the envelope carries besides the code and the message. */
    readonly details: ApiErrorDetails = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiErrorDetails {
  /**
   * In how many whole seconds the same request can be sent again; the answer
   * says it in the envelope and in the `Retry-After` header (ADR-0028).
   */
  readonly retryAfterSeconds?: number;
}
