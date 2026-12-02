import { Module } from '@nestjs/common';

import { IDENTITY_API } from '../identity.api.ts';
import { IdentityService } from './identity.service.ts';

/**
 * Offers the module to the others through `IDENTITY_API` only; the table of
 * persons stays inside.
 *
 * The token of a request is verified at the boundary, by the guard of
 * `platform/auth` behind the `IdentityProvider` port: this module keeps what
 * the server remembers of a person, and nothing of it is needed to answer a
 * request that remembers nothing.
 */
@Module({
  providers: [IdentityService, { provide: IDENTITY_API, useExisting: IdentityService }],
  exports: [IDENTITY_API],
})
export class IdentityModule {}
