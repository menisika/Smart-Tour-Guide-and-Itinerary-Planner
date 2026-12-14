import { createHash, timingSafeEqual } from 'node:crypto';

import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  type Endpoint,
  type InternalRole,
  SCHEDULER_HEADER,
} from '@promenade/contracts';
import type { Request } from 'express';

import {
  IDENTITY_PROVIDER,
  type IdentityProvider,
  TokenRefusedError,
} from '../../ports/identity-provider/index.ts';
import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { endpointOf } from '../http/contract.interceptor.ts';
import { ApiError, setPersonOfRequest } from '../http/index.ts';
import { sentTokenOf } from './bearer-token.ts';
import { INTERNAL_ROLES, type InternalRolesReader } from './internal-roles.ts';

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
 * - **`internal`** — needs one of the internal roles the endpoint names
 *   (`ACC-7…9`). The roles are read from the database on every request
 *   (`INTERNAL_ROLES`, which the identity module answers), never from the
 *   token, whose claim only shapes the console. Anyone else — no token, a
 *   person with no role, a person with another role — is refused with
 *   `access.refused`, and the refusal is logged with the endpoint, the
 *   roles it needs, a hash of the person's identifier and the time (`ACC-9`).
 * - **`scheduler`** — needs the scheduler's credential in the header
 *   `x-promenade-scheduler` (ADR-0024, rule 3): the configured secret, which
 *   only the cron container of the local environment holds. A configuration
 *   with no secret refuses every call. S2.0-11 checks the cloud scheduler's
 *   identity token here instead.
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
    @Optional() @Inject(INTERNAL_ROLES) private readonly roles: InternalRolesReader | null = null,
    @Optional()
    @Inject(APP_CONFIG)
    private readonly config: Pick<AppConfig, 'scheduler'> | null = null,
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
      case 'internal': {
        const held =
          personId === null || this.roles === null
            ? new Set<InternalRole>()
            : await this.roles.rolesOf(personId);
        if (endpoint.roles.some((role) => held.has(role))) return true;
        this.logRefusal(endpoint, personId, held);
        throw new ApiError(
          'access.refused',
          `This endpoint needs the internal role ${endpoint.roles.join(' or ')}.`,
        );
      }
      case 'scheduler': {
        if (this.schedulerAccepts(request.header(SCHEDULER_HEADER))) return true;
        this.logger.warn(
          `Refused ${endpoint.operationId} (${endpoint.method} ${endpoint.path}), which needs the credential of the scheduler, at ${new Date().toISOString()}.`,
        );
        throw new ApiError(
          'access.refused',
          `This endpoint needs the credential of the scheduler in the ${SCHEDULER_HEADER} header.`,
        );
      }
    }
  }

  /** Whether the header holds the configured secret, compared in constant time. */
  private schedulerAccepts(sent: string | undefined): boolean {
    const secret = this.config?.scheduler.secret ?? null;
    if (secret === null || sent === undefined) return false;
    return timingSafeEqual(digestOf(sent), digestOf(secret));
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

  private logRefusal(
    endpoint: Endpoint,
    personId: string | null,
    held: ReadonlySet<InternalRole>,
  ): void {
    const who =
      personId === null
        ? 'nobody known'
        : `person #${hashOf(personId)} holding ${held.size === 0 ? 'no internal role' : [...held].join(', ')}`;
    this.logger.warn(
      `Refused ${endpoint.operationId} (${endpoint.method} ${endpoint.path}), which needs the role ${endpoint.roles.join(' or ')}: asked by ${who} at ${new Date().toISOString()}.`,
    );
  }
}

/** A secret as a digest of one length, so that a comparison takes the same time whatever was sent. */
function digestOf(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

/** Logs carry a hash of a person's identifier, never the identifier (ADR-0019, point 8). */
function hashOf(personId: string): string {
  return createHash('sha256').update(personId).digest('hex').slice(0, 16);
}
