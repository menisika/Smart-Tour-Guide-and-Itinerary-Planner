import { Inject, Injectable, type OnModuleInit, Optional, type Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { SchedulerRegistry } from '../../../../platform/scheduler/index.ts';
import { JOB_LAUNCHER, type JobLauncher } from '../../../../ports/job-launcher/index.ts';
import {
  CHANGE_QUEUE_API,
  HELD_RUN_RELEASE_JOB,
  TERRITORIES_API,
  type TerritoriesApi,
} from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { gatheringFiles } from '../gathering/gathering-files.ts';
import { HeldRunStore } from '../gathering/held-runs.ts';
import {
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../gathering/places-gathering.service.ts';
import { HELD_RUN_RELEASER } from './held-run-releaser.ts';
import { ChangeQueue, type QueueCountry } from './change-queue.ts';

/**
 * The countries whose held runs this environment can apply: the fixed
 * town's invented country where the configuration names its gathering, with
 * the answers its doubles serve. A real country joins with its gathering
 * file (S1.3-12).
 */
function countriesOf(config: AppConfig): readonly QueueCountry[] {
  const { fixedCityGathering, fixedCitySources } = config.cityData;
  return fixedCityGathering === null
    ? []
    : [{ gatheringFile: fixedCityGathering, recordings: fixedCitySources }];
}

/**
 * The job that applies a released run may be launched by whoever operates
 * the API, besides the console's release (`POST /api/scheduler/launches`):
 * a release whose launch failed is launched again. Registered in the API,
 * which serves the scheduler's endpoints; nothing is in a job.
 */
@Injectable()
export class QueueScheduling implements OnModuleInit {
  constructor(
    @Optional()
    @Inject(SchedulerRegistry)
    private readonly registry: SchedulerRegistry | null = null,
  ) {}

  onModuleInit(): void {
    this.registry?.allowLaunch(HELD_RUN_RELEASE_JOB);
  }
}

/** What the queue of Proposed Changes and the held runs add to the places module (S1.3-08). */
export const queueProviders: Provider[] = [
  {
    provide: CHANGE_QUEUE_API,
    inject: [
      Database,
      UnitOfWork,
      PlacesBase,
      TERRITORIES_API,
      PLACES_GATHERING_API,
      APP_CONFIG,
      { token: JOB_LAUNCHER, optional: true },
    ],
    useFactory: (
      database: Database,
      unitOfWork: UnitOfWork,
      base: PlacesBase,
      territories: TerritoriesApi,
      gathering: PlacesGatheringApi,
      config: AppConfig,
      launcher: JobLauncher | undefined,
    ) =>
      new ChangeQueue({
        database,
        unitOfWork,
        base,
        territories,
        holds: new HeldRunStore(database),
        gathering,
        launcher: launcher ?? null,
        countries: () => countriesOf(config),
        lowRisk: () => gatheringFiles.readLowRiskChanges(),
      }),
  },
  { provide: HELD_RUN_RELEASER, useExisting: CHANGE_QUEUE_API },
  QueueScheduling,
];

/** What of these the module offers outside it: the queue, which the console and the release job use. */
export const queueExports = [CHANGE_QUEUE_API, HELD_RUN_RELEASER];
