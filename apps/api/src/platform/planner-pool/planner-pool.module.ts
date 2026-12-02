import { Global, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';

import { APP_CONFIG } from '../config/app-config.ts';
import { PlannerPool, type PlannerPoolOptions } from './planner-pool.ts';

/** The part of the configuration of the API the pool reads. */
interface PlannerPoolSettings {
  readonly plannerPool: PlannerPoolOptions;
}

@Injectable()
class PlannerPoolLifecycle implements OnApplicationShutdown {
  constructor(private readonly pool: PlannerPool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.close();
  }
}

/**
 * One planner pool for the whole process, offered as `PlannerPool`: threads
 * are a resource of the instance, so every module plans through the same
 * ones. Its size and queue length come from the configuration, and its
 * threads are stopped when the application shuts down.
 */
@Global()
@Module({
  providers: [
    {
      provide: PlannerPool,
      inject: [APP_CONFIG],
      useFactory: (config: PlannerPoolSettings) => new PlannerPool(config.plannerPool),
    },
    PlannerPoolLifecycle,
  ],
  exports: [PlannerPool],
})
export class PlannerPoolModule {}
