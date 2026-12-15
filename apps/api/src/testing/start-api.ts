import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

import type { ModuleMetadata } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../app.module.ts';
import { configureApi } from '../configure-api.ts';
import { APP_CONFIG, type AppConfig } from '../platform/config/app-config.ts';
import { DATABASE_POOL } from '../platform/database/pool.ts';

/** The configuration of the API in tests: nothing is reached, every answer is checked. */
export const testConfig: AppConfig = {
  port: 0,
  databaseUrl: 'postgres://unused',
  databaseUrlDirect: 'postgres://unused',
  adapters: { languageModel: 'replay', speechSynthesis: 'replay', speechRecognition: 'replay' },
  languageModelHost: null,
  speech: { synthesiserUrl: null, voices: { ru: 'ru_RU-dmitri-medium', en: 'en_GB-alba-medium' } },
  objectStore: {
    endpoint: 'http://unused.test',
    linkEndpoint: 'http://unused.test',
    region: 'auto',
    accessKeyId: 'unused',
    secretAccessKey: 'unused',
    publicBucket: 'public',
    privateBucket: 'private',
    publicBaseUrl: 'http://unused.test/public',
  },
  minimumClientVersion: { mobile: '0.0.0', web: '0.0.0', console: '0.0.0' },
  // No thread is started until something plans, so the other tests pay nothing.
  plannerPool: { size: 1, queueLength: 4, timeoutSeconds: 60 },
  identity: { firebaseProjectId: 'demo-promenade', firebaseAuthEmulatorHost: null },
  trustedProxyHops: 0,
  rateLimits: {
    cheap: { maxRequests: 1000, windowSeconds: 60 },
    routeRequest: { maxRequests: 1000, windowSeconds: 3600 },
    invitationAnswer: { maxRequests: 1000, windowSeconds: 3600 },
  },
  cityData: {
    mapSource: null,
    mapTool: null,
    streetsSource: null,
    fixedCitySeedDir: null,
    fixedCitySources: null,
    fixedCityGathering: null,
    fixedCityDecisions: null,
    wikidataQueryEndpoint: 'https://query-next.wikidata.org/sparql',
    sourceCacheDir: '/nonexistent',
    duckdbExtensionDir: '/nonexistent',
    sourcesUserAgent: 'Promenade/0.0 (test)',
  },
  serviceEndpoints: false,
  validateResponses: true,
  recordingsDir: '/nonexistent',
  publicWebDir: null,
  previewFontDir: fileURLToPath(
    new URL('../../../../design/assets/fonts/unbounded', import.meta.url),
  ),
  scheduler: { secret: null },
  notifications: {
    smtpUrl: null,
    from: 'Promenade <notifications@promenade.test>',
    alertEmail: null,
    language: 'ru',
  },
  websites: { recordings: null },
};

export interface FakePool {
  query(): Promise<{ rows: unknown[] }>;
  end(): Promise<void>;
}

/** Stands in for a database that answers the health query. */
export function poolWithPostgis(postgisVersion: string | null): FakePool {
  return {
    query: () =>
      Promise.resolve({ rows: [{ postgres_version: '18.1', postgis_version: postgisVersion }] }),
    end: () => Promise.resolve(),
  };
}

export interface RunningApi {
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
}

/**
 * Starts the whole API on a free port, wired as in production except for the
 * database and the configuration. `extra` adds modules — a controller that
 * fails on purpose, for instance.
 */
export async function startApi(
  options: {
    readonly config?: Partial<AppConfig>;
    readonly pool?: FakePool;
    readonly extra?: ModuleMetadata['imports'];
  } = {},
): Promise<RunningApi> {
  const config = { ...testConfig, ...options.config };
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(options.extra ?? [])],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(DATABASE_POOL)
    .useValue(options.pool ?? poolWithPostgis('3.6.1'))
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, config);
  await app.listen(0, '127.0.0.1');

  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, baseUrl: `http://127.0.0.1:${port}` };
}

interface ExpressLayer {
  readonly route?: { readonly path: string; readonly methods: Record<string, boolean> };
}

/** Every route Express knows, as `METHOD /path`. */
export function registeredRoutes(app: NestExpressApplication): readonly string[] {
  const express = app.getHttpAdapter().getInstance() as unknown as {
    router: { stack: ExpressLayer[] };
  };
  return express.router.stack.flatMap((layer) =>
    layer.route === undefined
      ? []
      : Object.keys(layer.route.methods)
          .filter((method) => method !== '_all')
          .map((method) => `${method.toUpperCase()} ${layer.route?.path ?? ''}`),
  );
}
