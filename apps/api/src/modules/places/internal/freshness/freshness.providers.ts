import { Inject, Injectable, type OnModuleInit, Optional, type Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database } from '../../../../platform/database/index.ts';
import { SchedulerRegistry } from '../../../../platform/scheduler/index.ts';
import { JOB_LAUNCHER, type JobLauncher } from '../../../../ports/job-launcher/index.ts';
import { FRESHNESS_CHECKS_API, KEY_PLACES_API, type KeyPlacesApi } from '../../places.api.ts';
import { CityVersionRegister } from '../city-version/city-version-register.ts';
import {
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../gathering/places-gathering.service.ts';
import { POPULARITY_API, type PopularityApi } from '../popularity/popularity.api.ts';
import { readSeed } from '../seed/seed-files.ts';
import { WEBSITE_CHECK_START, type WebsiteCheckStart } from '../websites/websites.providers.ts';
import { FreshnessCheckStore } from './freshness-check-store.ts';
import {
  type CheckedCountry,
  FRESHNESS_CHECK_JOB,
  FreshnessChecks,
} from './freshness-checks.service.ts';

/** The table of Freshness Checks. */
export const FRESHNESS_CHECK_STORE = Symbol('FreshnessCheckStore');

/** The job of the daily refresh of the cities: `job city-refresh [<city>]`. */
export const CITY_REFRESH_JOB = 'city-refresh';

/**
 * The countries whose map and Wikidata the checks re-read: the fixed town's
 * invented country where the configuration names its gathering, with the
 * answers its doubles serve. A real country joins with its gathering file
 * (S1.3-12).
 */
function countriesOf(config: AppConfig): readonly CheckedCountry[] {
  const { fixedCityGathering, fixedCitySources } = config.cityData;
  return fixedCityGathering === null
    ? []
    : [{ gatheringFile: fixedCityGathering, recordings: fixedCitySources }];
}

/**
 * What the module dispatches at the hourly tick (ADR-0024, rule 3; ADR-0031,
 * point 15; ADR-0029, point 7), registered when the module starts in the API:
 *
 * - **the table of Freshness Checks**, each row due by its own next run,
 *   launched as the job `freshness-check <check>`, its next run moved one
 *   interval on;
 * - **the daily refresh** of the cities, launched as the job `city-refresh`.
 *
 * In the worker and the jobs, which serve no tick, nothing is registered.
 */
@Injectable()
export class PlacesScheduling implements OnModuleInit {
  constructor(
    @Inject(FRESHNESS_CHECK_STORE) private readonly checks: FreshnessCheckStore,
    @Optional()
    @Inject(SchedulerRegistry)
    private readonly registry: SchedulerRegistry | null = null,
  ) {}

  onModuleInit(): void {
    if (this.registry === null) return;
    this.registry.registerTable({
      tableId: 'places.freshness-check',
      due: async (now) =>
        (await this.checks.due(now)).map((check) => ({
          rowId: check.checkId,
          target: { kind: 'job', name: FRESHNESS_CHECK_JOB, args: [check.checkId] },
        })),
      launched: (checkId, launch, now) => this.checks.launched(checkId, launch.launchId, now),
      launchFailed: (checkId, failure) => this.checks.launchFailed(checkId, failure),
    });
    this.registry.allowLaunch(FRESHNESS_CHECK_JOB);
    this.registry.registerTask({
      taskId: 'places.city-refresh',
      every: 'daily',
      work: { kind: 'job', target: { kind: 'job', name: CITY_REFRESH_JOB, args: [] } },
    });
  }
}

/** What the Freshness Checks add to the places module, for `places.module.ts` to spread. */
export const freshnessProviders: Provider[] = [
  {
    provide: FRESHNESS_CHECK_STORE,
    inject: [Database],
    useFactory: (database: Database) => new FreshnessCheckStore(database),
  },
  {
    provide: FRESHNESS_CHECKS_API,
    inject: [
      FRESHNESS_CHECK_STORE,
      PLACES_GATHERING_API,
      POPULARITY_API,
      KEY_PLACES_API,
      APP_CONFIG,
      CityVersionRegister,
      { token: JOB_LAUNCHER, optional: true },
      { token: WEBSITE_CHECK_START, optional: true },
    ],
    useFactory: (
      store: FreshnessCheckStore,
      gathering: PlacesGatheringApi,
      popularity: PopularityApi,
      keyPlaces: KeyPlacesApi,
      config: AppConfig,
      register: CityVersionRegister,
      launcher: JobLauncher | undefined,
      website: WebsiteCheckStart | undefined,
    ) =>
      new FreshnessChecks({
        store,
        gathering,
        popularity,
        keyPlaces,
        countries: () => countriesOf(config),
        publishedCities: async () =>
          (await register.listCities())
            .filter((city) => city.versionId !== null)
            .map((city) => city.cityId),
        recordedPopularity: async () => {
          const seedDir = config.cityData.fixedCitySeedDir;
          if (seedDir === null) return null;
          const [city] = (await readSeed(seedDir)).cities;
          return city === undefined ? null : { cityId: city.cityId, seedDir };
        },
        launcher: launcher ?? null,
        website: website ?? null,
      }),
  },
  PlacesScheduling,
];

/** What of these the module offers outside it: the checks, which their job runs. */
export const freshnessExports = [FRESHNESS_CHECKS_API];
