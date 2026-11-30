import { Controller, Res } from '@nestjs/common';
import {
  healthEndpoint,
  type HealthReport,
  livenessEndpoint,
  type LivenessReport,
} from '@promenade/contracts';
import type { Response } from 'express';

import { Contract } from '../http/index.ts';
import { HealthService } from './health.service.ts';

/**
 * Two endpoints, on purpose.
 *
 * `GET /health` queries the database, so it must not be called on a timer in
 * the cloud: a periodic query keeps the database awake and uses up its free
 * compute hours (ADR-0024, rule 1). Probes use `GET /health/live`, which
 * touches nothing.
 *
 * Both are exempt from the client's version: platforms and people call them,
 * not clients. A health report with status 503 is a report, not an error, so
 * it is not in the error envelope.
 *
 * The path is not `/healthz`: Cloud Run reserves some paths that end in `z`.
 */
@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Contract(healthEndpoint)
  async report(@Res({ passthrough: true }) response: Response): Promise<HealthReport> {
    const report = await this.health.check();
    if (report.status !== 'ok') response.status(503);
    return report;
  }

  @Contract(livenessEndpoint)
  live(): LivenessReport {
    return { status: 'ok' };
  }
}
