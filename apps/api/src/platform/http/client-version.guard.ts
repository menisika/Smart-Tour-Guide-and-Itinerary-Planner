import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  CLIENT_VERSION_HEADER,
  compareClientVersions,
  formatClientVersion,
  parseClientVersion,
} from '@promenade/contracts';
import type { Request } from 'express';

import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { ApiError } from './api-error.ts';
import { endpointOf } from './contract.interceptor.ts';

/**
 * Every request of a client to a JSON endpoint states the client's kind and
 * version (ADR-0025, point 4). Below the configured minimum for its kind the
 * answer is the single `client.update-required`, from every endpoint; without
 * the header, `client.version-missing`.
 *
 * It runs before validation on purpose: an old client sends old shapes, and
 * must hear "update", not "invalid".
 *
 * Endpoints marked `clientVersion: 'exempt'` in `contracts` are not checked;
 * pages of the public web are served outside the API's routes and never reach
 * this guard.
 */
@Injectable()
export class ClientVersionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const endpoint = endpointOf(this.reflector, context);
    // A route without an endpoint is refused by the contract interceptor.
    if (endpoint === undefined || endpoint.clientVersion === 'exempt') return true;

    const header = context.switchToHttp().getRequest<Request>().header(CLIENT_VERSION_HEADER);
    if (header === undefined) {
      throw new ApiError(
        'client.version-missing',
        `Every request states the client in the ${CLIENT_VERSION_HEADER} header: <kind>/<major.minor.patch>.`,
      );
    }

    const client = parseClientVersion(header);
    if (client === null) {
      throw new ApiError(
        'client.version-invalid',
        `The ${CLIENT_VERSION_HEADER} header is <kind>/<major.minor.patch>, with kind mobile, web or console.`,
      );
    }

    const minimum = this.config.minimumClientVersion[client.kind];
    if (compareClientVersions(client.version, minimum) < 0) {
      throw new ApiError(
        'client.update-required',
        `${formatClientVersion(client)} is older than ${formatClientVersion({ kind: client.kind, version: minimum })}, the oldest this API serves.`,
      );
    }
    return true;
  }
}
