import type { INestApplicationContext } from '@nestjs/common';

import {
  CITY_BUILD_API,
  CITY_FROM_EXTRACT,
  type CityBuildApi,
  type CityFromExtractApi,
  cityMeasureLines,
  FIXED_TOWN_SOURCES,
  type FixedTownSourcesApi,
  POPULARITY_API,
  type PopularityApi,
  SEED_API,
  type SeedApi,
} from '../modules/places/index.ts';
import { ROUTE_RUNS_API, type RouteRunsApi } from '../modules/planning/index.ts';
import { APP_CONFIG, type AppConfig } from '../platform/config/app-config.ts';
import { UnitOfWork } from '../platform/database/index.ts';
import type { BatchJob } from './batch-job.ts';
import { createCityBuildJob } from './city-build.job.ts';
import { createCityFromExtractJob } from './city-from-extract.job.ts';
import { createCityMeasureJob } from './city-measure.job.ts';
import { environmentReportJob } from './environment-report.job.ts';
import { createFixedCityJob } from './fixed-city.job.ts';
import { createRouteBenchJob } from './route-bench.job.ts';
import { createRouteRunJob } from './route-run.job.ts';

const cityBuildOf = (app: INestApplicationContext): CityBuildApi =>
  app.get<CityBuildApi>(CITY_BUILD_API, { strict: false });
const runsOf = (app: INestApplicationContext): RouteRunsApi =>
  app.get<RouteRunsApi>(ROUTE_RUNS_API, { strict: false });

/**
 * Every batch job the image can run. A new job is added to this list.
 *
 * The jobs the decision records name that do not exist yet: the base of
 * Places — gather and match (ADR-0030); the Freshness Checks (ADR-0031); the
 * export and aggregation of product events (ADR-0021); the backup (ADR-0010).
 * The hourly trigger of ADR-0024 decides which of them is due and starts it.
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
    seedDirOf: (app) => app.get<AppConfig>(APP_CONFIG, { strict: false }).cityData.fixedCitySeedDir,
    seedOf: (app) => {
      const seed = app.get<SeedApi>(SEED_API, { strict: false });
      const unitOfWork = app.get(UnitOfWork, { strict: false });
      return {
        ensureLoaded: (seedDir) => unitOfWork.run((tx) => seed.ensureSeedLoaded(tx, seedDir)),
      };
    },
    popularityOf: (app) => app.get<PopularityApi>(POPULARITY_API, { strict: false }),
    sourcesOf: (app) => {
      const { fixedCityFile, fixedCitySources } = app.get<AppConfig>(APP_CONFIG, {
        strict: false,
      }).cityData;
      return fixedCityFile === null || fixedCitySources === null
        ? null
        : app.get<FixedTownSourcesApi>(FIXED_TOWN_SOURCES, { strict: false });
    },
    builderOf: cityBuildOf,
  }),
  createRouteRunJob(runsOf),
  createRouteBenchJob(runsOf),
];
