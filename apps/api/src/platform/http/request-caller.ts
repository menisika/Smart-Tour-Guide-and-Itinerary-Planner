import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Who sent a request, as the API knows it (ADR-0019, point 1; ADR-0028,
 * point 1; S1.1-07).
 *
 * The authentication guard fills the person from a verified token; the
 * limits of requests key on it; a module reads it in its handler:
 *
 * ```ts
 * @Contract(routeRequestEndpoint)
 * request(@Input() input: InputOf<typeof routeRequestEndpoint>, @Caller() caller: RequestCaller) { … }
 * ```
 */
export interface RequestCaller {
  /**
   * The identifier of the person the token names — a Guest or a User, the
   * identifier of the Firebase user — or `null` for a request with no token.
   * It says nothing of whether the server keeps a record of the person: that
   * record appears at the first remembered action (`ensurePerson`).
   */
  readonly personId: string | null;
  /**
   * The network address the request came from, as the connection gave it, or
   * `null` when it is not known. It is held for the length of the request
   * only: nothing writes it to the database or to a log in full. The limits
   * cut it to a coarse prefix before they key on it.
   */
  readonly networkAddress: string | null;
}

const PERSON = Symbol('PersonOfRequest');

type RequestWithPerson = Request & { [PERSON]?: string };

/** Records the person a verified token names. Only the authentication guard calls it. */
export function setPersonOfRequest(request: Request, personId: string): void {
  (request as RequestWithPerson)[PERSON] = personId;
}

/** Who sent the request. Before the authentication guard ran, the person is `null`. */
export function callerOf(request: Request): RequestCaller {
  return {
    personId: (request as RequestWithPerson)[PERSON] ?? null,
    networkAddress: request.ip ?? request.socket.remoteAddress ?? null,
  };
}

/** Who sent the request, for a handler. */
export const Caller = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestCaller =>
    callerOf(context.switchToHttp().getRequest<Request>()),
);
