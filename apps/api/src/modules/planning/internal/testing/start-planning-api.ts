/**
 * Test only: the planning module behind the real boundary of the API — the
 * client's version, the validation against `contracts`, the error envelope —
 * and the real planner pool, with nothing running beside the test: the places
 * module answers through a double of its interface, and the database and the
 * count of costly requests are stand-ins.
 */
import type { AddressInfo } from 'node:net';

import { Global, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { configureApi } from '../../../../configure-api.ts';
import { APP_CONFIG } from '../../../../platform/config/app-config.ts';
import { ConfigModule } from '../../../../platform/config/config.module.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { DomainEventsModule } from '../../../../platform/events/index.ts';
import { HttpBoundaryModule } from '../../../../platform/http/http.module.ts';
import { PlannerPool, PlannerPoolModule } from '../../../../platform/planner-pool/index.ts';
import { COSTLY_REQUESTS } from '../../../../platform/rate-limits/costly-requests.ts';
import { testConfig } from '../../../../testing/start-api.ts';
import { PLACE_PHOTOS_API, PLACES_API } from '../../../places/index.ts';
import { PlanningModule } from '../../index.ts';
import { PLANNING_CLOCK } from '../planning.settings.ts';
import { RouteRequestStore } from '../route-request.store.ts';
import { CostlyRequestsDouble, StoredRequestsDouble } from './requests.ts';
import { PlacesDouble, TUESDAY_MORNING } from './town.ts';
import { photosDouble } from './photos.ts';

export interface RunningPlanningApi {
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
  readonly places: PlacesDouble;
  readonly costly: CostlyRequestsDouble;
  readonly requests: StoredRequestsDouble;
  readonly pool: PlannerPool;
}

export async function startPlanningApi(
  options: { readonly pool?: Pick<PlannerPool, 'plan' | 'planFirstOptions'> } = {},
): Promise<RunningPlanningApi> {
  const places = new PlacesDouble();
  const costly = new CostlyRequestsDouble();
  const requests = new StoredRequestsDouble();
  const noDatabase = { query: () => Promise.reject(new Error('No database in this test.')) };

  /** What the platform offers to every module, as stand-ins. */
  @Global()
  @Module({
    providers: [
      { provide: UnitOfWork, useValue: requests.unitOfWork },
      { provide: Database, useValue: noDatabase },
      { provide: COSTLY_REQUESTS, useValue: costly },
    ],
    exports: [UnitOfWork, Database, COSTLY_REQUESTS],
  })
  class PlatformDoubles {}

  let building = Test.createTestingModule({
    imports: [
      ConfigModule,
      DomainEventsModule,
      HttpBoundaryModule,
      PlannerPoolModule,
      PlatformDoubles,
      PlanningModule,
    ],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(testConfig)
    .overrideProvider(PLACES_API)
    .useValue(places)
    .overrideProvider(PLACE_PHOTOS_API)
    .useValue(photosDouble())
    .overrideProvider(RouteRequestStore)
    .useValue(requests.store)
    .overrideProvider(PLANNING_CLOCK)
    .useValue(() => TUESDAY_MORNING);
  if (options.pool !== undefined) {
    building = building.overrideProvider(PlannerPool).useValue(options.pool);
  }
  const moduleRef = await building.compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, testConfig);
  await app.listen(0, '127.0.0.1');

  const { port } = app.getHttpServer().address() as AddressInfo;
  return {
    app,
    baseUrl: `http://127.0.0.1:${port}`,
    places,
    costly,
    requests,
    pool: moduleRef.get(PlannerPool),
  };
}
