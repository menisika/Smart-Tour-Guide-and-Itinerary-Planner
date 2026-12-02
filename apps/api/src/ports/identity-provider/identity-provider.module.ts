import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../platform/config/app-config.ts';
import { FirebaseIdentityProvider } from './firebase-identity-provider.adapter.ts';
import { IDENTITY_PROVIDER } from './identity-provider.port.ts';

/**
 * Binds the `IdentityProvider` port to its Firebase adapter. There is one
 * adapter for every environment: Firebase Authentication and its emulator
 * differ in configuration only (ADR-0019).
 *
 * Creating the adapter loads and opens nothing: that happens at the first
 * token to verify.
 */
@Global()
@Module({
  providers: [
    {
      provide: IDENTITY_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new FirebaseIdentityProvider({
          projectId: config.identity.firebaseProjectId,
          emulatorHost: config.identity.firebaseAuthEmulatorHost,
        }),
    },
  ],
  exports: [IDENTITY_PROVIDER],
})
export class IdentityProviderModule {}
