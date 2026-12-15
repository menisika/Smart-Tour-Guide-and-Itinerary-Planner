import { z } from 'zod';

import { placesErrorCodes } from './city-version.ts';
import { consoleErrorCodes } from './console.ts';
import { journalErrorCodes } from './journal.ts';
import { knowledgeErrorCodes } from './knowledge.ts';
import { partyErrorCodes } from './party.ts';
import { planningErrorCodes } from './planning.ts';
import { routeEditErrorCodes } from './planning-editing.ts';
import { routePageErrorCodes } from './route-pages.ts';
import { routeRunErrorCodes } from './route-runs.ts';
import { savedRouteErrorCodes } from './saved-routes.ts';
import { schedulerErrorCodes } from './scheduler.ts';

/**
 * The one envelope every error answer of the API uses (ADR-0025, point 5).
 *
 * `code` is stable and is what clients switch on; the text shown to a person
 * is chosen on the client by code and language. `message` is for developers
 * and never carries a stack trace or an internal detail.
 *
 * `code` is an open string here on purpose: a client keeps parsing the
 * envelope when a newer server answers with a code it does not know yet, and
 * shows its general message. The closed list of codes the server may emit is
 * {@link errorCodes}.
 */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
    /**
     * With `request.too-many` only: in how many whole seconds the same request
     * can be sent again (ADR-0028). The `Retry-After` header of the answer
     * says the same.
     */
    retryAfterSeconds: z.int().min(0).optional(),
  }),
});

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

// ── The registry of error codes ─────────────────────────────────────────────

/**
 * Codes that belong to no single area: the request as a whole, the client's
 * version, access, and the server itself. Each area of the API keeps its own
 * codes beside what they describe — the planning codes live in
 * `planning.ts` — and adds its list to {@link errorCodes} below.
 */
export const platformErrorCodes = [
  /** The request does not match the schema of its route, or is not JSON. */
  'request.invalid',
  /** No route answers this method and path. */
  'request.not-found',
  /** The body is larger than the API accepts. */
  'request.too-large',
  /**
   * More requests than the limit allows from one person or, where no person
   * is known yet, from one coarse network address (ADR-0028). The envelope
   * says when to try again: `retryAfterSeconds`.
   */
  'request.too-many',
  /** A client's request to a JSON endpoint carries no version header. */
  'client.version-missing',
  /** The version header is there but cannot be read. */
  'client.version-invalid',
  /** The client is older than the oldest the API still serves: the one "update required" answer. */
  'client.update-required',
  /** Who is asking is not known. */
  'access.unauthenticated',
  /** Who is asking is known and may not do this. */
  'access.refused',
  /** Anything the server did not foresee. The detail is in its log, never in the answer. */
  'server.unexpected',
  /**
   * The server has as much work as it takes at once — every planning thread
   * busy and its queue full — and refuses more rather than queue without
   * bound. The same request can be sent again shortly.
   */
  'server.busy',
] as const;

/**
 * Every code the API may answer with: a closed list, grown by each package
 * that adds an endpoint (`S1.0-03`). A test of the API checks that every code it
 * emits is here, and the API maps each one to an HTTP status
 * (`apps/api/src/platform/http/error-status.ts`), so a new code does not
 * compile until it has one.
 */
export const errorCodes = [
  ...platformErrorCodes,
  ...planningErrorCodes,
  ...placesErrorCodes,
  ...routeRunErrorCodes,
  ...savedRouteErrorCodes,
  ...routeEditErrorCodes,
  ...routePageErrorCodes,
  ...partyErrorCodes,
  ...knowledgeErrorCodes,
  ...journalErrorCodes,
  ...consoleErrorCodes,
  ...schedulerErrorCodes,
] as const;

export const errorCodeSchema = z.enum(errorCodes);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export function isErrorCode(code: string): code is ErrorCode {
  return (errorCodes as readonly string[]).includes(code);
}
