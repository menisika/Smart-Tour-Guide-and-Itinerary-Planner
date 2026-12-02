import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { routeRequestErrorCode, routeRequestSchema } from '@promenade/contracts';
import type { Request } from 'express';

import { ApiError } from '../../../platform/http/index.ts';

/**
 * Answers a Route request with the planning code its schema names, where it
 * names one (`routeRequestErrorCode`): today a Travel Mode that is not
 * offered yet, `planning.travel-mode-not-offered` (`NFR-37`).
 *
 * The boundary validates every body against its endpoint's schema and
 * answers what it refuses with the general `request.invalid`, which is right
 * for a body of the wrong shape and says nothing to a client that asked for
 * a bicycle. A guard of the route runs after the guards of the whole API —
 * the client's version is checked first — and before that validation, so the
 * named code is answered here; a body the schema refuses for any other
 * reason is let through to the boundary, which answers it as it answers
 * every endpoint.
 */
@Injectable()
export class RouteRequestCodeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const body: unknown = context.switchToHttp().getRequest<Request>().body;
    const parsed = routeRequestSchema.safeParse(body);
    if (parsed.success) return true;

    const code = routeRequestErrorCode(parsed.error);
    if (code !== 'planning.invalid-request') {
      throw new ApiError(code, 'The request asks for a Travel Mode that is not offered yet.');
    }
    return true;
  }
}
