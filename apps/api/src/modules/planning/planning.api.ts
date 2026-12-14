import type {
  PlannedRoute,
  RouteEditGround,
  PlanningVersions,
  RoutePlace,
  RouteRequest,
  RouteRequestAnswer,
  RouteRequestTimings,
  RouteResponse,
  WalkingLine,
} from '@promenade/contracts';

import type { RequestCaller } from '../../platform/http/index.ts';
import type { PlanningSettings } from './internal/planning.settings.ts';

/**
 * The public interface of the planning module.
 *
 * The module turns a Route request into verified Route options over the
 * published version of a city (`RTE-1`, `RTE-6…8`, `RTE-19`; ADR-0006) and
 * stores each request with the Routes it offered, in the Postgres schema
 * `planning` (specification §3.4). It serves `POST /api/routes/requests`
 * itself; another module reaches the same through {@link PlanningApi}.
 */
export const PLANNING_API = Symbol('PlanningApi');

/**
 * What a Route Page shows (`EDT-7`), for the public web rendered inside the
 * API's process: the same as `GET /api/route-pages/:pageId`, read without a
 * request over the network (`RoutePageReader` of `contracts`).
 */
export const ROUTE_PAGES_API = Symbol('RoutePagesApi');

/**
 * Which Places a saved Route version, a copy or a Route Page refers to
 * (S1.3-04; ADR-0030, point 2): what the gathering of the base asks before it
 * changes what or where a Place is. It answers as `PlaceReferrers` of the
 * places module asks.
 */
export const ROUTE_PLACE_REFERENCES = Symbol('RoutePlaceReferences');

/**
 * Which versions of a city a saved Route version, a copy, an edit kept for a
 * device or the stored request of a Route Page refers to (S1.3-07): what the
 * retention of versions keeps. It answers as `CityVersionReferrers` of the
 * places module asks.
 */
export const ROUTE_VERSION_REFERENCES = Symbol('RouteVersionReferences');

/** A Route as it was offered and stored. */
export interface StoredOfferedRoute {
  readonly optionNumber: number;
  /** The Route as the planner returned it and the verifier accepted it. */
  readonly route: PlannedRoute;
  /** The walking line of each leg, in the order of the legs (`RTE-19`). */
  readonly legLines: readonly WalkingLine[];
  /**
   * When the status and the hours of its Places were re-checked, in whole
   * seconds since the Unix epoch (`RTE-12`).
   */
  readonly checkedAt: number;
  /**
   * The Places the Route names — the Place of every stop and the Place every
   * Break is taken at — as the answer showed them, in ascending order of
   * identifier; `null` for a Route offered before they were kept. A saved
   * version of the Route holds them.
   */
  readonly places: readonly RoutePlace[] | null;
  /** Where each Break of the Route is taken, in ascending order of `breakId`; `null` as for `places`. */
  readonly breaks: RouteResponse['breaks'] | null;
  /**
   * What the edits of the Route are computed with (ADR-0009, point 5, as
   * amended): its problem reduced to its stops and spare Places, with the
   * travel times among them. `null` for a Route offered before it was kept.
   */
  readonly travel: RouteEditGround | null;
}

/**
 * A Route request as it was answered and stored: everything its Routes are a
 * function of (ADR-0006, point 2), and the Routes. With it and the files of
 * the version it names, the same option is planned again (`RTE-8`, `NFR-2`).
 *
 * It does not say who asked: a Route asked for is not yet a Route kept.
 */
export interface StoredRouteRequest {
  readonly requestId: string;
  /** The version of the city, the versions of the scores, the planner configuration. */
  readonly versions: PlanningVersions;
  /** The request as the endpoint validated it. */
  readonly request: RouteRequest;
  /**
   * The numbers the request was turned into a planning problem with. They are
   * in no request and in no planner configuration, and a Route changes with
   * them, so the record names them.
   */
  readonly settings: PlanningSettings;
  /** When the Party leaves the start: the instant of the request, or the clock read for "now". */
  readonly startAt: number;
  readonly outcome: RouteRequestAnswer['outcome'];
  /** The Routes offered, in ascending order of option number; empty unless the outcome is `options`. */
  readonly routes: readonly StoredOfferedRoute[];
  /** How long the planning took, by part; `null` for a request stored before timings were kept. */
  readonly timings: RouteRequestTimings | null;
}

export interface PlanningApi {
  /**
   * Answers a Route request: the first options for option number 0, one
   * further option for another number, or the statement that nothing fits.
   * Every Route answered was planned in a thread of the planner pool and
   * accepted by the verifier (`RTE-6`).
   *
   * The request is counted against the limit of Route requests of the caller,
   * in the unit of work that stores it (ADR-0028, point 3): a request that is
   * refused or fails stores nothing and counts nothing. It is no remembered
   * action, and creates no record of a person (ADR-0019, point 1).
   *
   * Rejects with an `ApiError`: a planning code for a request that cannot be
   * planned, `request.too-many` over the limit, `server.busy` when every
   * planning thread is taken.
   */
  requestRoutes(request: RouteRequest, caller: RequestCaller): Promise<RouteResponse>;

  /**
   * Answers a Route request for a job of the server itself — a named run of
   * requests (S1.1-10) — exactly as `requestRoutes` does and stored the same
   * way, but counted against no limit: the limits are on callers over the
   * network (ADR-0028), and a job is none.
   */
  requestRoutesForJob(request: RouteRequest): Promise<RouteResponse>;

  /** A stored Route request with the Routes it offered, or `null` when there is none. */
  storedRouteRequest(requestId: string): Promise<StoredRouteRequest | null>;
}
