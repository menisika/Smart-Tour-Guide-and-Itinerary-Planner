import type { Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database } from '../../../../platform/database/index.ts';
import { SOURCES_API } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import type { FreshnessCheckStore } from '../freshness/freshness-check-store.ts';
import { FRESHNESS_CHECK_STORE } from '../freshness/freshness.providers.ts';
import { gatheringFiles, type ReadGathering } from '../gathering/gathering-files.ts';
import { SqlGatheringStore } from '../gathering/sql-gathering-store.ts';
import { POPULARITY_SOURCES, type PopularitySource } from '../popularity/popularity-source.ts';
import { SourcesTabReads } from './sources-tab-reads.ts';
import { SourcesTab } from './sources-tab.service.ts';

/**
 * The gathering files of the countries the configuration names — the fixed
 * town's invented country in the local environment; a real country joins
 * with its gathering (S1.3-12) — read once, when the tab first asks.
 */
function countriesOf(config: AppConfig): () => Promise<readonly ReadGathering[]> {
  let read: Promise<readonly ReadGathering[]> | null = null;
  return () => {
    const path = config.cityData.fixedCityGathering;
    read ??= path === null ? Promise.resolve([]) : gatheringFiles.read(path).then((one) => [one]);
    return read;
  };
}

/** What the Sources tab adds to the places module (S1.3-08), for `places.module.ts` to spread. */
export const sourcesTabProviders: Provider[] = [
  {
    provide: SOURCES_API,
    inject: [Database, PlacesBase, APP_CONFIG, POPULARITY_SOURCES, FRESHNESS_CHECK_STORE],
    useFactory: (
      database: Database,
      base: PlacesBase,
      config: AppConfig,
      popularity: readonly PopularitySource[],
      checks: FreshnessCheckStore,
    ) =>
      new SourcesTab({
        reads: new SourcesTabReads(database),
        base,
        store: new SqlGatheringStore(database),
        checks,
        countries: countriesOf(config),
        popularityLicences: new Map(
          popularity.map((source) => [source.sourceId, source.licenceName]),
        ),
      }),
  },
];

/** What of these the module offers outside it: the tab, which the console reads. */
export const sourcesTabExports = [SOURCES_API];
