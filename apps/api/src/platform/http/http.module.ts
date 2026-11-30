import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import { ClientVersionGuard } from './client-version.guard.ts';
import { ContractInterceptor } from './contract.interceptor.ts';
import { ErrorEnvelopeFilter } from './error-envelope.filter.ts';

/**
 * The boundary of the API (ADR-0025), for every route: the client's version,
 * then the request against its endpoint's schemas, and every error in the one
 * envelope.
 */
@Module({
  providers: [
    { provide: APP_FILTER, useClass: ErrorEnvelopeFilter },
    { provide: APP_GUARD, useClass: ClientVersionGuard },
    { provide: APP_INTERCEPTOR, useClass: ContractInterceptor },
  ],
})
export class HttpBoundaryModule {}
