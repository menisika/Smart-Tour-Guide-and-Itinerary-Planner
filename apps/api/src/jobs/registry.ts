import type { INestApplicationContext } from '@nestjs/common';

import { ROLES_API, type RolesApi } from '../modules/identity/index.ts';
import {
  KNOWLEDGE_NARRATION_API,
  KNOWLEDGE_PREPARATION_API,
  type KnowledgeNarrationApi,
  type KnowledgePreparationApi,
} from '../modules/knowledge/index.ts';
import {
  CITY_BUILD_API,
  CITY_FROM_EXTRACT,
  CITY_REFRESH_API,
  DEMO_AREAS_API,
  type DemoAreasApi,
  type CityBuildApi,
  type CityRefreshApi,
  type CityVersionReferrers,
  FRESHNESS_CHECKS_API,
  type FreshnessChecksApi,
  HELD_RUN_RELEASER,
  type HeldRunReleaser,
  type CityFromExtractApi,
  cityMeasureLines,
  KEY_PLACES_API,
  type KeyPlacesApi,
  type PlaceReferrers,
  PLACE_PHOTOS_API,
  type PlacePhotosApi,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
  POPULARITY_API,
  type PopularityApi,
  SEED_API,
  type SeedApi,
} from '../modules/places/index.ts';
import {
  ROUTE_PLACE_REFERENCES,
  ROUTE_RUNS_API,
  ROUTE_VERSION_REFERENCES,
  type RouteRunsApi,
} from '../modules/planning/index.ts';
import { APP_CONFIG, type AppConfig } from '../platform/config/app-config.ts';
import { UnitOfWork } from '../platform/database/index.ts';
import { IDENTITY_PROVIDER, type IdentityProvider } from '../ports/identity-provider/index.ts';
import type { BatchJob } from './batch-job.ts';
import { createCityBuildJob } from './city-build.job.ts';
import { createCityFromExtractJob } from './city-from-extract.job.ts';
import { createCityMeasureJob } from './city-measure.job.ts';
import { createCityRefreshJob } from './city-refresh.job.ts';
import { createDemoAreaJob } from './demo-area.job.ts';
import { environmentReportJob } from './environment-report.job.ts';
import { createFixedCityJob } from './fixed-city.job.ts';
import { createFreshnessCheckJob } from './freshness-check.job.ts';
import { createGrantRolesJob } from './grant-roles.job.ts';
import { createHeldRunReleaseJob } from './held-run-release.job.ts';
import { createPlacesGatherJob } from './places-gather.job.ts';
import { createRouteBenchJob } from './route-bench.job.ts';
import { createRouteRunJob } from './route-run.job.ts';

const cityBuildOf = (app: INestApplicationContext): CityBuildApi =>
  app.get<CityBuildApi>(CITY_BUILD_API, { strict: false });
const photosOf = (app: INestApplicationContext): PlacePhotosApi =>
  app.get<PlacePhotosApi>(PLACE_PHOTOS_API, { strict: false });
const runsOf = (app: INestApplicationContext): RouteRunsApi =>
  app.get<RouteRunsApi>(ROUTE_RUNS_API, { strict: false });
const gatheringOf = (app: INestApplicationContext): PlacesGatheringApi =>
  app.get<PlacesGatheringApi>(PLACES_GATHERING_API, { strict: false });
/** What refers to a Place from outside the places module: the Routes people keep. */
const referrersOf = (app: INestApplicationContext): PlaceReferrers =>
  app.get<PlaceReferrers>(ROUTE_PLACE_REFERENCES, { strict: false });

/** What refers to a version of a city from outside the places module: the Routes people keep. */
const versionReferrersOf = (app: INestApplicationContext): CityVersionReferrers =>
  app.get<CityVersionReferrers>(ROUTE_VERSION_REFERENCES, { strict: false });

/**
 * Every batch job the image can run. A new job is added to this list.
 *
 * The jobs the decision records name that do not exist yet: the export and
 * aggregation of product events (ADR-0021); the backup (ADR-0010). The
 * hourly tick of ADR-0024 decides which job is due and launches it through
 * the `JobLauncher` port: the Freshness Checks and the daily refresh today.
 */
export const batchJobs: readonly BatchJob[] = [
  environmentReportJob,
  createCityBuildJob(cityBuildOf),
  createCityFromExtractJob({
    runnerOf: (app) => app.get<CityFromExtractApi>(CITY_FROM_EXTRACT, { strict: false }),
  }),
  createCityMeasureJob((app) => ({
    measureCityLines: async (cityId) =>
      cityMeasureLines(await cityBuildOf(app).measureCity(cityId)),
  })),
  createFixedCityJob({
    filesOf: (app) => {
      const { cityData } = app.get<AppConfig>(APP_CONFIG, { strict: false });
      return {
        seedDir: cityData.fixedCitySeedDir,
        gatheringFile: cityData.fixedCityGathering,
        recordings: cityData.fixedCitySources,
        decisions: cityData.fixedCityDecisions,
      };
    },
    frameOf: (app) => {
      const seed = app.get<SeedApi>(SEED_API, { strict: false });
      const unitOfWork = app.get(UnitOfWork, { strict: false });
      return {
        ensureLoaded: (seedDir) => unitOfWork.run((tx) => seed.ensureFrameLoaded(tx, seedDir)),
      };
    },
    gathererOf: gatheringOf,
    referrersOf,
    popularityOf: (app) => app.get<PopularityApi>(POPULARITY_API, { strict: false }),
    keyPlacesOf: (app) => app.get<KeyPlacesApi>(KEY_PLACES_API, { strict: false }),
    builderOf: cityBuildOf,
    photosOf,
  }),
  createPlacesGatherJob({
    fixedTownOf: (app) => {
      const { cityData } = app.get<AppConfig>(APP_CONFIG, { strict: false });
      return { gatheringFile: cityData.fixedCityGathering, recordings: cityData.fixedCitySources };
    },
    gathererOf: gatheringOf,
    referrersOf,
  }),
  createFreshnessCheckJob({
    runnerOf: (app) => app.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API, { strict: false }),
    referrersOf,
  }),
  createHeldRunReleaseJob({
    releaserOf: (app) => app.get<HeldRunReleaser>(HELD_RUN_RELEASER, { strict: false }),
    referrersOf,
  }),
  createCityRefreshJob({
    refreshOf: (app) => app.get<CityRefreshApi>(CITY_REFRESH_API, { strict: false }),
    referrersOf: versionReferrersOf,
  }),
  createDemoAreaJob({
    partsOf: (app) => {
      const areas = app.get<DemoAreasApi>(DEMO_AREAS_API, { strict: false });
      const photos = photosOf(app);
      const knowledge = app.get<KnowledgePreparationApi>(KNOWLEDGE_PREPARATION_API, {
        strict: false,
      });
      const narration = app.get<KnowledgeNarrationApi>(KNOWLEDGE_NARRATION_API, {
        strict: false,
      });
      return {
        demoArea: (name) => areas.demoArea(name),
        readPhotos: (request) => photos.readPhotos({ ...request, recordings: null }),
        prepareKnowledge: (request) => knowledge.prepare({ ...request, recordings: null }),
        narrate: (request) => narration.narrate(request),
      };
    },
  }),
  createRouteRunJob(runsOf),
  createRouteBenchJob(runsOf),
  createGrantRolesJob((app) => {
    const identities = app.get<IdentityProvider>(IDENTITY_PROVIDER, { strict: false });
    const roles = app.get<RolesApi>(ROLES_API, { strict: false });
    const unitOfWork = app.get(UnitOfWork, { strict: false });
    return {
      personByAddress: (address) => identities.findPersonByAddress(address),
      grant: (personId, granted) =>
        unitOfWork.run((tx) =>
          roles.grantRoles(tx, personId, granted, { kind: 'job', job: 'grant-roles' }),
        ),
    };
  }),
];
