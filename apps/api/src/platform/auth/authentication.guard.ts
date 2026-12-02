import { createHash } from 'node:crypto';

import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTHORIZATION_HEADER, AUTHORIZATION_SCHEME, type Endpoint } from '@promenade/contracts';
import type { Request } from 'express';

import {
  IDENTITY_PROVIDER,
  type IdentityProvider,
  TokenRefusedError,
} from '../../ports/identity-provider/index.ts';
import { endpointOf } from '../http/contract.interceptor.ts';
import { ApiError, setPersonOfRequest } from '../http/index.ts';
import { sentTokenOf } from './bearer-token.ts';

/**
 * Who is asking, on every route of the API (ADR-0019; ADR-0028, point 5). The
 * rule is the one `endpointAccesses` of `contracts` states:
 *
 * - **A token that is sent is verified, whatever the endpoint.** A valid one
 *   names the person of the request, which the limits key on and a handler
 *   reads with `@Caller()`. A forged, expired or unreadable one is answered
 *   with `access.unauthenticated` — on a public endpoint too: a device that
 *   believes it is signed in must hear that it is not.
 * - **`public`** — served with or without a token. A request without one
 *   never reaches the identity provider, so opening pages and reading public
 *   data cost it nothing and work while it is down.
 * - **`person`** — needs a valid token; without one, `access.unauthenticated`.
 * - **`internal`** — needs an internal role (`ACC-7…9`). Roles come with
 *   `S1.3-01`; until then nobody has one, so everyone is refused with
 *   `access.refused`, and the refusal is logged (`ACC-9`).
 *
 * The guard verifies and nothing more: it writes no record of the person.
 * That record appears at the first action the server must remember
 * (`ensurePerson` of the identity module).
 *
 * A provider that cannot be asked is not a refusal of the token: the request
 * fails as unexpected, and the device keeps its identity.
 *
 * Neither the token nor the person's identifier is ever logged or answered.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  private readonly logger = new Logger('Access');

  constructor(
    private readonly reflector: Reflector,
    @Inject(IDENTITY_PROVIDER) private readonly identities: IdentityProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const endpoint = endpointOf(this.reflector, context);
    // A route without an endpoint is refused by the contract interceptor.
    if (endpoint === undefined) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const personId = await this.personOf(request);
    if (personId !== null) setPersonOfRequest(request, personId);

    switch (endpoint.access) {
      case 'public':
        return true;
      case 'person':
        if (personId === null) {
          throw new ApiError(
            'access.unauthenticated',
            `This endpoint needs a person: send a token in the ${AUTHORIZATION_HEADER} header, as ${AUTHORIZATION_SCHEME} <token>.`,
          );
        }
        return true;
      case 'internal':
        this.logRefusal(endpoint, personId);
        throw new ApiError('access.refused', 'This endpoint needs an internal role.');
    }
  }

  /** The person a sent token names, or `null` for a request without a token. */
  private async personOf(request: Request): Promise<string | null> {
    const sent = sentTokenOf(request.header(AUTHORIZATION_HEADER));
    if (sent.kind === 'absent') return null;
    if (sent.kind === 'unreadable') {
      throw new ApiError(
        'access.unauthenticated',
        `The ${AUTHORIZATION_HEADER} header is ${AUTHORIZATION_SCHEME} <token>.`,
      );
    }

    try {
      return (await this.identities.verifyToken(sent.token)).personId;
    } catch (error) {
      if (!(error instanceof TokenRefusedError)) throw error;
      throw new ApiError(
        'access.unauthenticated',
        error.reason === 'expired'
          ? 'The token has expired: send a fresh one.'
          : 'The token is not valid.',
      );
    }
  }

  private logRefusal(endpoint: Endpoint, personId: string | null): void {
    this.logger.warn(
      `Refused ${endpoint.operationId} (${endpoint.method} ${endpoint.path}), which needs an internal role: asked by ${
        personId === null ? 'nobody known' : `person #${hashOf(personId)}`
      }.`,
    );
  }
}

/** Logs carry a hash of a person's identifier, never the identifier (ADR-0019, point 8). */
function hashOf(personId: string): string {
  return createHash('sha256').update(personId).digest('hex').slice(0, 16);
}
