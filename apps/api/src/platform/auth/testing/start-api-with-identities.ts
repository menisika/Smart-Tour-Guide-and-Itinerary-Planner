import type { AddressInfo } from 'node:net';

import type { ModuleMetadata } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../../../app.module.ts';
import { configureApi } from '../../../configure-api.ts';
import {
  IDENTITY_PROVIDER,
  type IdentityProvider,
} from '../../../ports/identity-provider/index.ts';
import { poolWithPostgis, type RunningApi, testConfig } from '../../../testing/start-api.ts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.ts';
import { DATABASE_POOL } from '../../database/pool.ts';
import { AuthenticationModule } from '../authentication.module.ts';

/**
 * Starts the whole API as `startApi` does, with the given identity provider
 * in place of Firebase — usually an `InMemoryIdentityProvider`, or a
 * `FaultyIdentityProvider` around one.
 *
 * `AuthenticationModule` is named beside `AppModule` on purpose: a module is
 * one module however often it is imported, so the guard is registered once,
 * after the boundary of `AppModule`, whether or not `AppModule` imports it.
 */
export async function startApiWithIdentities(
  identities: IdentityProvider,
  options: {
    readonly config?: Partial<AppConfig>;
    readonly extra?: ModuleMetadata['imports'];
  } = {},
): Promise<RunningApi> {
  const config = { ...testConfig, ...options.config };
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, AuthenticationModule, ...(options.extra ?? [])],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(DATABASE_POOL)
    .useValue(poolWithPostgis('3.6.1'))
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(identities)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, config);
  await app.listen(0, '127.0.0.1');

  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, baseUrl: `http://127.0.0.1:${port}` };
}
