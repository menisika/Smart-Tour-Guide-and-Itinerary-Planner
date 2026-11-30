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
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
