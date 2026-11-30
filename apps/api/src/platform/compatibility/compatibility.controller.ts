import { Controller, Inject } from '@nestjs/common';
import { compatibilityEndpoint, type CompatibilityReport } from '@promenade/contracts';

import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { Contract } from '../http/index.ts';

/** `GET /api/compatibility`: the oldest version of each client the API serves (ADR-0025, point 4). */
@Controller()
export class CompatibilityController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Contract(compatibilityEndpoint)
  report(): CompatibilityReport {
    return { minimumClientVersion: { ...this.config.minimumClientVersion } };
  }
}
