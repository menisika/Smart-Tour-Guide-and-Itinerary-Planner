import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { type ErrorCode, type ErrorEnvelope, isErrorCode } from '@promenade/contracts';
import type { Response } from 'express';

import { ApiError } from './api-error.ts';
import { errorStatus } from './error-status.ts';

/** What the framework and Express raise on their own, by status, with a fixed message. */
const frameworkErrors: Readonly<Record<number, { code: ErrorCode; message: string }>> = {
  400: { code: 'request.invalid', message: 'The request could not be read.' },
  401: { code: 'access.unauthenticated', message: 'Who is asking is not known.' },
  403: { code: 'access.refused', message: 'This request is not allowed.' },
  404: { code: 'request.not-found', message: 'No endpoint answers this method and path.' },
  405: { code: 'request.not-found', message: 'No endpoint answers this method and path.' },
  413: { code: 'request.too-large', message: 'The body of the request is too large.' },
};

const UNEXPECTED = {
  code: 'server.unexpected',
  message: 'The server failed to answer this request.',
} as const;

/**
 * Every error answer of the API, whatever raised it, leaves here in the one
 * envelope of `contracts` (ADR-0025, point 5): a stable `code` and a message
 * for developers — never a stack trace or an internal detail.
 *
 * - `ApiError` — what a module means to answer: its code and message, and
 *   for a refusal over a limit when to try again.
 * - What the framework raises itself (no such route, a body that is not JSON,
 *   one that is too large): a code by its status, with a fixed message, since
 *   the framework's own text can echo internals.
 * - Anything else is unexpected: `server.unexpected`, and the full error goes
 *   to the log.
 */
@Catch()
export class ErrorEnvelopeFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { code, message } = this.describe(exception);
    const retryAfterSeconds = retryAfterOf(exception);
    const body: ErrorEnvelope = {
      error: { code, message, ...(retryAfterSeconds === null ? {} : { retryAfterSeconds }) },
    };

    if (response.headersSent) {
      // Too late to answer; the connection is closed rather than left hanging.
      response.end();
      return;
    }
    if (retryAfterSeconds !== null) response.setHeader('Retry-After', String(retryAfterSeconds));
    response.status(errorStatus[code]).json(body);
  }

  private describe(exception: unknown): { code: ErrorCode; message: string } {
    if (exception instanceof ApiError) {
      if (isErrorCode(exception.code)) return { code: exception.code, message: exception.message };
      this.logger.error(
        `An error was raised with a code outside the registry: ${String(exception.code)}`,
      );
      return UNEXPECTED;
    }

    const status = statusOf(exception);
    const known = status === null ? undefined : frameworkErrors[status];
    if (known !== undefined) return known;

    this.logger.error(
      exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
    );
    return UNEXPECTED;
  }
}

/** When a refused request can be sent again: whole seconds, never negative, or `null`. */
function retryAfterOf(exception: unknown): number | null {
  if (!(exception instanceof ApiError) || !isErrorCode(exception.code)) return null;
  const seconds = exception.details.retryAfterSeconds;
  return seconds === undefined ? null : Math.max(0, Math.ceil(seconds));
}

/** The status of a framework exception, or of an Express error such as the body parser's. */
function statusOf(exception: unknown): number | null {
  if (exception instanceof HttpException) return exception.getStatus();

  if (typeof exception === 'object' && exception !== null) {
    const { status, type } = exception as { status?: unknown; type?: unknown };
    // Errors of the body parser carry their status and a `type` of their own.
    if (typeof status === 'number' && typeof type === 'string') return status;
  }
  return null;
}
