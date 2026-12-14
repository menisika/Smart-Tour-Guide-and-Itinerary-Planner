import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  RouteRequest,
  RouteRequestAnswer,
  RouteRequestTimings,
  RouteResponse,
} from '@promenade/contracts';
import { currentPlannerConfig } from '@promenade/planner/config';

import { UnitOfWork } from '../../../platform/database/index.ts';
import { ApiError, type RequestCaller } from '../../../platform/http/index.ts';
import { PlannerPool } from '../../../platform/planner-pool/index.ts';
import {
  COSTLY_REQUESTS,
  type CostlyRequests,
} from '../../../platform/rate-limits/costly-requests.ts';
import { PLACE_PHOTOS_API, type PlacePhotosApi } from '../../places/index.ts';
import type { PlanningApi, StoredRouteRequest } from '../planning.api.ts';
import { LoadedCities } from './loaded-cities.ts';
import {
  breaksOfAnswer,
  type Planner,
  type PlannedRequest,
  placesOfAnswer,
  planRequest,
} from './offer-routes.ts';
import { answerPhotographed, photographedAll, photosOf, sparePlaceIds } from './photographed.ts';
import {
  PLANNING_CLOCK,
  PLANNING_SETTINGS,
  type PlanningClock,
  type PlanningSettings,
} from './planning.settings.ts';
import {
  type CandidateReach,
  type EndsReach,
  plansEndsApartAgain,
  type PreparedRequest,
  prepareRequest,
} from './prepare-request.ts';
import { RouteRequestStore } from './route-request.store.ts';

/** A request planned over the version of the city that was still the published one afterwards. */
interface PlannedOnPublished {
  readonly prepared: PreparedRequest;
  readonly planned: PlannedRequest;
  /** When the published version was read again and the Places checked against it. */
  readonly checkedAt: number;
  readonly timings: RouteRequestTimings;
}

/** Milliseconds since `since`, whole. */
const millisSince = (since: number): number => Math.round(performance.now() - since);

@Injectable()
export class PlanningService implements PlanningApi {
  private readonly logger = new Logger('Planning');

  constructor(
    private readonly cities: LoadedCities,
    private readonly pool: PlannerPool,
    private readonly store: RouteRequestStore,
    private readonly unitOfWork: UnitOfWork,
    @Inject(COSTLY_REQUESTS) private readonly costly: CostlyRequests,
    @Inject(PLANNING_SETTINGS) private readonly settings: PlanningSettings,
    @Inject(PLANNING_CLOCK) private readonly clock: PlanningClock,
    @Inject(PLACE_PHOTOS_API) private readonly photos: Pick<PlacePhotosApi, 'photosOf'>,
  ) {}

  /**
   * 1. A caller already at the limit is refused before anything is planned.
   * 2. The request is planned outside any transaction — planning runs for up
   *    to seconds, in threads of the pool (ADR-0003, point 4) — and every
   *    Route is checked there by the verifier (`RTE-6`).
   * 3. One short unit of work counts the request and stores it with the
   *    Routes offered, so a request that is refused or fails stores nothing
   *    and counts nothing (ADR-0028, point 3).
   *
   * "Now" is read once, from the server's clock, and stored: the same option
   * is planned again from the stored request and that instant (`RTE-8`).
   */
  async requestRoutes(request: RouteRequest, caller: RequestCaller): Promise<RouteResponse> {
    await this.costly.check('route-request', caller);
    return this.answer(request, caller);
  }

  requestRoutesForJob(request: RouteRequest): Promise<RouteResponse> {
    return this.answer(request, null);
  }

  /** Plans, stores and answers; `caller` is counted against its limit, a job (`null`) is not. */
  private async answer(
    request: RouteRequest,
    caller: RequestCaller | null,
  ): Promise<RouteResponse> {
    const requestId = randomUUID();
    const startAt = request.when.kind === 'now' ? this.clock() : request.when.startAt;
    const { prepared, planned, checkedAt, timings } = await this.planOnPublished(request, startAt);
    const { versions } = prepared.problem;
    // Every Place the answer names, and every spare one, with its photograph (S1.11-01).
    const named = placesOfAnswer(prepared, planned.answer);
    const photos = await photosOf(this.photos, [
      ...named.map((place) => place.placeId),
      ...sparePlaceIds(planned.answer),
    ]);
    const answer = answerPhotographed(planned.answer, photos);

    if (planned.rejected.length > 0) {
      // An incident: the planner returned a Route that may not be shown. Codes only.
      this.logger.error(
        JSON.stringify({
          incident: 'planned-route-not-offered',
          requestId,
          cityId: versions.cityVersion.cityId,
          cityVersionId: versions.cityVersion.versionId,
          plannerConfigId: versions.plannerConfigId,
          options: planned.rejected,
        }),
      );
    }

    const stored: StoredRouteRequest = {
      requestId,
      versions,
      request,
      settings: this.settings,
      startAt,
      outcome: answer.outcome,
      routes:
        answer.outcome === 'options'
          ? answer.routes.map((offered) => {
              // What the answer shows of this option alone, so that a saved version holds it.
              const alone: RouteRequestAnswer = { outcome: 'options', routes: [offered] };
              return {
                optionNumber: offered.route.optionNumber,
                route: offered.route,
                legLines: offered.legLines,
                checkedAt,
                places: photographedAll(placesOfAnswer(prepared, alone), photos),
                breaks: breaksOfAnswer(alone),
                travel: offered.travel ?? null,
              };
            })
          : [],
      timings,
    };
    await this.unitOfWork.run(async (tx) => {
      if (caller !== null) await this.costly.count(tx, 'route-request', caller);
      await this.store.insert(tx, stored);
    });

    return {
      requestId,
      versions,
      startAt,
      checkedAt,
      answer,
      places: photographedAll(named, photos),
      breaks: breaksOfAnswer(answer),
    };
  }

  /** How many spare Places a Route carries for each of its Places (ADR-0009, point 5, as amended). */
  private sparesPerStop(): number {
    return this.settings.sparesPerStop ?? 0;
  }

  storedRouteRequest(requestId: string): Promise<StoredRouteRequest | null> {
    return this.store.read(requestId);
  }

  /**
   * Plans over the Places a Route of the request could hold; a request with
   * no Route is planned once more over a wider set, for its reason and its
   * ways out (`CandidateReach`).
   *
   * Plans on the published version of the city and, when the Routes are
   * built, reads which version is published again (`RTE-12`): where another
   * one was published meanwhile, the Routes of the old one are dropped and
   * the request is planned on the new one. The Places of every Route answered
   * were checked against the version that is the published one at
   * `checkedAt` (`planOption`).
   */
  private async planOnPublished(
    request: RouteRequest,
    startAt: number,
  ): Promise<PlannedOnPublished> {
    const began = performance.now();
    let prepareMillis = 0;
    let planMillis = 0;

    for (let round = 0; round < this.settings.plansPerRequest; round += 1) {
      const city = await this.cities.published(request.cityId, request.travelMode);
      if (city === null) {
        throw new ApiError(
          'planning.city-not-published',
          'The city is not known or has no published version of its data for this Travel Mode.',
        );
      }

      const prepare = (
        reach: CandidateReach,
        ends: EndsReach = 'walking-cut-off',
      ): PreparedRequest => {
        const since = performance.now();
        try {
          return prepareRequest({
            request,
            startAt,
            city,
            settings: this.settings,
            config: currentPlannerConfig,
            reach,
            ends,
          });
        } finally {
          prepareMillis += millisSince(since);
        }
      };
      const timed = async <T>(run: () => Promise<T>): Promise<T> => {
        const since = performance.now();
        try {
          return await run();
        } finally {
          planMillis += millisSince(since);
        }
      };
      const planner: Planner = {
        plan: (problem) => timed(() => this.pool.plan(problem, this.sparesPerStop())),
        planFirstOptions: (problem) =>
          timed(() => this.pool.planFirstOptions(problem, this.sparesPerStop())),
      };

      let prepared = prepare('time-budget');
      let planned = await planRequest(prepared, planner);
      if (
        planned.answer.outcome === 'infeasible' &&
        planned.rejected.length === 0 &&
        plansEndsApartAgain(prepared, planned.answer.reason)
      ) {
        // The start and the finish lie farther apart than the walking cut-off, and few
        // Places or none lie within it of both: the walks from the start and to the
        // finish go as far as the budget. Asked only where nothing fit, so that a Route
        // found within the cut-off stays as it was.
        const across = prepare('time-budget', 'time-budget');
        const plannedAcross = await planRequest(across, planner);
        if (plannedAcross.answer.outcome !== 'infeasible') {
          prepared = across;
          planned = plannedAcross;
        }
      }
      if (
        planned.answer.outcome === 'infeasible' &&
        planned.rejected.length === 0 &&
        prepared.widerReachAddsPlaces
      ) {
        // No Route fits — that much is exact. Why, and what to relax, is asked of the
        // Places the time budget does not reach as well: "add 20 minutes" lies there.
        // Where the walking cut-off adds no Place, it would be the same problem again.
        const wider = prepare('walking-cut-off');
        const explained = await planRequest(wider, planner);
        if (explained.answer.outcome === 'infeasible') {
          prepared = wider;
          planned = explained;
        }
      }

      const publishedNow = await this.cities.publishedVersionId(request.cityId);
      if (publishedNow === city.manifest.versionId) {
        return {
          prepared,
          planned,
          checkedAt: this.clock(),
          timings: { prepareMillis, planMillis, totalMillis: millisSince(began) },
        };
      }
    }

    throw new ApiError(
      'server.busy',
      'The data of the city was published anew while the request was being planned, more than once. Send the request again shortly.',
    );
  }
}
