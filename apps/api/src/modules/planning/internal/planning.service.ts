import { Inject, Injectable } from '@nestjs/common';
import type { PlanningProblem, RouteViolation } from '@promenade/contracts';

import { PlannerPool } from '../../../platform/planner-pool/index.ts';
import { PLACES_API, type PlacesApi } from '../../places/index.ts';
import type { PlanningApi, PlanningOutcome } from '../planning.api.ts';

/** The planner produced a Route that the verifier does not accept (`RTE-6`). */
export class RouteRejectedError extends Error {
  constructor(readonly violations: readonly RouteViolation[]) {
    super(
      `The verifier rejected the planned Route: ${violations.map((violation) => violation.code).join(', ')}`,
    );
    this.name = 'RouteRejectedError';
  }
}

@Injectable()
export class PlanningService implements PlanningApi {
  constructor(
    @Inject(PLACES_API) private readonly places: PlacesApi,
    private readonly pool: PlannerPool,
  ) {}

  /**
   * Plans in a thread of the pool, never in the request's own (ADR-0003,
   * point 4): a second of planning does not freeze everyone connected to the
   * instance. The verifier runs in the same thread, right after the planner.
   */
  async plan(cityId: string, problem: PlanningProblem): Promise<PlanningOutcome> {
    const cityVersion = await this.places.publishedCityVersion(cityId);
    if (cityVersion === null) return { kind: 'city-not-published', cityId };

    // Every plan is checked by code that shares nothing with the planner.
    const { answer, violations } = await this.pool.plan(problem);
    if (violations.length > 0) throw new RouteRejectedError(violations);

    return { kind: 'planned', cityVersion, answer };
  }
}
