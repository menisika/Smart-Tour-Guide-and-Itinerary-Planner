import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { IdentityProviderModule } from '../../ports/identity-provider/index.ts';
import { AuthenticationGuard } from './authentication.guard.ts';

/**
 * Puts the authentication guard on every route of the API.
 *
 * Importing the module is the registration: it adds the guard to the guards
 * of the application itself, so nothing else lists it as an `APP_GUARD`.
 *
 * **Import it after `HttpBoundaryModule`.** Guards of the application run in
 * the order their modules are imported, and the client's version is checked
 * first: an old client hears "update", whatever token it sends. Whatever keys
 * on the person of a request — the limits of requests — is imported after
 * this module.
 */
@Module({
  imports: [IdentityProviderModule],
  providers: [AuthenticationGuard, { provide: APP_GUARD, useExisting: AuthenticationGuard }],
  exports: [AuthenticationGuard],
})
export class AuthenticationModule {}
