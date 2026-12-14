import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  carriedLegLines,
  changeOfEdit,
  CUSTOM_PLACE_KIND,
  CUSTOM_PLACE_PREFIX,
  editedRouteOf,
  editedVersionOf,
  editResultOf,
  isCustomPlace,
  type LocalEdit,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
  type RouteChange,
  type RouteEdit,
  type RouteEditAnswer,
  type RouteEditBase,
  type RouteEdited,
  type RouteEditErrorCode,
  type RouteEditGround,
  type RouteEditRequest,
  type RoutePlace,
  type RouteVersion,
  type RouteVersionEditedV1,
  sameEditResult,
  type WalkingLine,
} from '@promenade/contracts';
import { snapToNode, walkingLineOf } from '@promenade/geo';
import { plannerConfigById } from '@promenade/planner/config';
import { verifyRoute } from '@promenade/verifier';

import { type Queryable, UnitOfWork } from '../../../../platform/database/index.ts';
import { ApiError, type RequestCaller } from '../../../../platform/http/index.ts';
import {
  PlannerPool,
  type ThreadEdit,
  type ThreadEdited,
} from '../../../../platform/planner-pool/index.ts';
import {
  COSTLY_REQUESTS,
  type CostlyRequests,
} from '../../../../platform/rate-limits/costly-requests.ts';
import { PLACE_PHOTOS_API, type PlacePhotosApi } from '../../../places/index.ts';
import { type LoadedCity, LoadedCities } from '../loaded-cities.ts';
import { legLinesOf } from '../offer-routes.ts';
import { editedPhotographed, photosOf, placeIdsOfEdited } from '../photographed.ts';
import { PLANNING_SETTINGS, type PlanningSettings } from '../planning.settings.ts';
import {
  type EndsReach,
  placeOfBreak,
  plansEndsApartAgain,
  pointOfEndpoint,
  type PreparedRequest,
  prepareRequest,
} from '../prepare-request.ts';
import { horizonOf, requestedHours, weeklyShiftSeconds } from '../requested-hours.ts';
import { RouteRequestStore } from '../route-request.store.ts';
import { RouteEditStore } from './route-edit.store.ts';
import {
  completedTravel,
  customCandidate,
  groundOfPrepared,
  nodesOfCandidates,
  routePlaceOf,
  routePlacesOf,
  walkLimitSeconds,
} from './route-ground.ts';

/** What a developer reads with each code; a person sees a text the client chooses by code. */
export const routeEditMessages: Readonly<Record<RouteEditErrorCode, string>> = {
  'planning.route-edit-invalid':
    'The edit does not apply to the version: what it names is not on the Route, or is not a Place a Route may stop at.',
  'planning.route-edit-unknown':
    'The edit the entry adopts was not computed by the server, or was computed on another version than its parent.',
  'planning.route-edit-mismatch':
    'Replayed by the server, the edit gives another Route than the one the entry states.',
};

function invalid(detail: string): ApiError {
  return new ApiError(
    'planning.route-edit-invalid',
    `${routeEditMessages['planning.route-edit-invalid']} ${detail}`,
  );
}

/** What replaying an entry "Route version edited" gave: the new version, or the code it is refused with. */
export type ReplayOutcome =
  | { readonly ok: true; readonly version: RouteVersion }
  | { readonly ok: false; readonly code: RouteEditErrorCode };

/** What the editing of one Route works with on the server: the version and its Places. */
interface Base {
  readonly versionId: string;
  readonly requestId: string;
  readonly request: RouteEditBase['request'];
  readonly versions: RouteEditBase['versions'];
  readonly route: PlannedRoute;
  readonly places: readonly RoutePlace[];
  readonly breaks: RouteEditBase['breaks'];
  readonly travel?: RouteEditGround | undefined;
  /** The walking lines of the version where the server has them; a device keeps its own. */
  readonly legLines: readonly (WalkingLine | null)[] | null;
}

/** Where the points of a ground are in the published version of the city it was planned on. */
interface CityContext {
  readonly city: LoadedCity;
  readonly startNode: number;
  readonly finishNode: number;
  readonly avoidStairs: boolean;
  /** The node each Custom Place of the version was snapped to. */
  readonly customNodes: ReadonlyMap<string, number>;
}

/**
 * Editing a saved Route on the server (`EDT-1…5`, `EDT-8`; ADR-0009, point 5,
 * as amended on 6 December 2026).
 *
 * - `POST /api/routes/edits` computes the edits that need the data of the
 *   city — a Place from the map, a Custom Place, a rebuild around the pinned
 *   Places — and any edit of a version that carries nothing to compute with,
 *   whose ground it fills in first. What it computed is kept under an
 *   identifier and becomes a version only when an entry adopts it.
 * - {@link replay} applies an entry "Route version edited": it replays an
 *   edit of the device with the same code the device ran, in a thread of the
 *   planner pool, and refuses the entry when it reaches another Route; or it
 *   makes a version of an edit it computed, adopted by identifier.
 */
@Injectable()
export class RouteEditingService {
  constructor(
    private readonly cities: LoadedCities,
    private readonly pool: PlannerPool,
    private readonly requests: RouteRequestStore,
    private readonly edits: RouteEditStore,
    private readonly unitOfWork: UnitOfWork,
    @Inject(COSTLY_REQUESTS) private readonly costly: CostlyRequests,
    @Inject(PLANNING_SETTINGS) private readonly settings: PlanningSettings,
    @Inject(PLACE_PHOTOS_API) private readonly photos: Pick<PlacePhotosApi, 'photosOf'>,
  ) {}

  /**
   * Computes an edit for `POST /api/routes/edits`. It is counted against the
   * Route requests of the caller (ADR-0028), in the unit of work that keeps
   * it: an edit that is refused, or a rebuild with no Route, keeps nothing.
   */
  async edit(request: RouteEditRequest, caller: RequestCaller): Promise<RouteEditAnswer> {
    await this.costly.check('route-request', caller);
    const base: Base = { ...request.base, legLines: null };
    const computed = await this.compute(base, request.edit);
    if (computed.outcome === 'infeasible') return computed;

    const editId = randomUUID();
    await this.unitOfWork.run(async (tx) => {
      await this.costly.count(tx, 'route-request', caller);
      await this.edits.insert(tx, {
        editId,
        baseVersionId: base.versionId,
        baseRoute: base.route,
        edit: request.edit,
        edited: computed.edited,
      });
    });
    return { outcome: 'edited', editId, edited: computed.edited };
  }

  /**
   * Applies an entry "Route version edited" to its parent, read on `on`:
   *
   * - an edit of the device is applied again by the same code, over what the
   *   parent carries — filled in first for a version saved without it — and
   *   `planning.route-edit-mismatch` refuses an entry whose Route differs;
   *   `planning.route-edit-invalid` one whose edit does not apply;
   * - an adopted edit must have been computed on the parent and give the
   *   Route the entry states; otherwise `planning.route-edit-unknown`, or the
   *   mismatch.
   */
  async replay(
    on: Queryable,
    parent: RouteVersion,
    payload: RouteVersionEditedV1,
  ): Promise<ReplayOutcome> {
    const made = { versionId: payload.versionId, createdAt: payload.createdAt };

    if (payload.edit.op === 'adopt') {
      const stored = await this.edits.read(on, payload.edit.editId);
      if (
        stored?.baseVersionId !== parent.versionId ||
        !sameEditResult(editResultOf(stored.baseRoute), editResultOf(parent.route))
      ) {
        return { ok: false, code: 'planning.route-edit-unknown' };
      }
      if (!sameEditResult(editResultOf(stored.edited.route), payload.result)) {
        return { ok: false, code: 'planning.route-edit-mismatch' };
      }
      return { ok: true, version: editedVersionOf(parent, stored.edited, made) };
    }

    let computed: Computed;
    try {
      computed = await this.compute({ ...parent, legLines: parent.legLines }, payload.edit);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'planning.route-edit-invalid') {
        return { ok: false, code: 'planning.route-edit-invalid' };
      }
      throw error;
    }
    if (computed.outcome !== 'edited') return { ok: false, code: 'planning.route-edit-invalid' };
    if (!sameEditResult(editResultOf(computed.edited.route), payload.result)) {
      return { ok: false, code: 'planning.route-edit-mismatch' };
    }
    return { ok: true, version: editedVersionOf(parent, computed.edited, made) };
  }

  // ── Computing an edit ─────────────────────────────────────────────────────

  /** An edit computed, its Places and spare Places with their photographs (S1.11-01). */
  private async compute(base: Base, edit: RouteEdit): Promise<Computed> {
    const computed = await this.computeOn(base, edit);
    if (computed.outcome !== 'edited') return computed;
    const photos = await photosOf(this.photos, placeIdsOfEdited(computed.edited));
    return { ...computed, edited: editedPhotographed(computed.edited, photos) };
  }

  private async computeOn(base: Base, edit: RouteEdit): Promise<Computed> {
    switch (edit.op) {
      case 'remove':
      case 'move':
      case 'pin':
      case 'unpin':
      case 'replace':
        return this.local(base, edit);
      case 'add':
        return this.add(base, edit.placeId, edit.atIndex);
      case 'custom':
        return this.custom(base, edit);
      case 'rebuild':
        return this.rebuild(base);
    }
  }

  /** An edit the device can compute: here for a version with no ground, and for the journal. */
  private async local(base: Base, edit: LocalEdit): Promise<Computed> {
    const ground = base.travel ?? (await this.fillGround(base));
    return this.applied(base, ground, edit, changeOfEdit(edit), []);
  }

  /** A Place of the city, chosen on the map, at `atIndex` of the stops (`EDT-1`, `EDT-2`). */
  private async add(base: Base, placeId: string, atIndex: number): Promise<Computed> {
    const ground = base.travel ?? (await this.fillGround(base));
    const change: RouteChange = { change: 'added', placeId, atIndex };
    const insert: ThreadEdit = { op: 'insert', stop: { type: 'place', placeId }, atIndex };
    const known = ground.problem.candidates.some(
      (candidate) => candidate.type === 'place' && candidate.placeId === placeId,
    );
    if (known) return this.applied(base, ground, insert, change, []);

    const context = await this.contextOf(base, ground);
    const index = context.city.placeIndex.get(placeId);
    const place = index === undefined ? undefined : context.city.places[index];
    if (index === undefined || place === undefined) {
      throw new ApiError(
        'planning.unknown-place',
        'The Place is not in the version of the city the Route was planned on.',
      );
    }
    if (place.role !== 'stop' || place.breakOnly || isCustomPlace(placeId)) {
      throw invalid('The Place is of a kind that is no stop of a Route.');
    }
    const { problem } = ground;
    const shift = weeklyShiftSeconds(horizonOf(context.city.manifest), {
      startAt: problem.startAt,
      endAt: problem.startAt + problem.timeBudgetSeconds,
    });
    const candidate: PlaceCandidate = {
      type: 'place',
      placeId: place.placeId,
      kind: place.kindId,
      ...(place.categoryId === null ? {} : { category: place.categoryId }),
      experience: place.experience,
      status: place.status,
      visitSeconds: place.visitSeconds,
      hours: requestedHours(place, shift),
      flags: place.flags,
      themeScores: place.themeScores.map(({ themeId, score }) => ({ themeId, value: score })),
      popularity: place.popularity,
      ...(place.unknownPopularity ? { unknownPopularity: true } : {}),
      manual: place.manual,
      excludedByDefault: place.excludedByDefault,
    };
    const node = context.city.matrix.placeNode[index] ?? 0;
    const extended = this.extended(context, ground, candidate, node);
    return this.applied(base, extended, insert, change, [routePlaceOf(place)]);
  }

  /** A Custom Place (`EDT-5`): a point, a name and a visit time, no Access Rules, no Story. */
  private async custom(base: Base, edit: Extract<RouteEdit, { op: 'custom' }>): Promise<Computed> {
    const ground = base.travel ?? (await this.fillGround(base));
    const context = await this.contextOf(base, ground);
    const snapped = snapToNode(
      context.city.graph,
      context.city.nodes,
      edit.point,
      this.settings.snapLimitMeters,
    );
    if (snapped === null) {
      throw new ApiError(
        'planning.outside-any-city',
        `The point is farther than ${this.settings.snapLimitMeters} m from every street of the city.`,
      );
    }
    const placeId = `${CUSTOM_PLACE_PREFIX}${randomUUID()}`;
    const candidate = customCandidate(placeId, edit.visitSeconds);
    const place: RoutePlace = {
      placeId,
      kindId: CUSTOM_PLACE_KIND,
      role: 'stop',
      experience: 'outside',
      status: 'open',
      location: edit.point,
      names: [{ locale: edit.locale, name: edit.name }],
    };
    const extended = this.extended(context, ground, candidate, snapped.node);
    const insert: ThreadEdit = {
      op: 'insert',
      stop: { type: 'place', placeId },
      atIndex: edit.atIndex,
    };
    const change: RouteChange = { change: 'custom-added', placeId, atIndex: edit.atIndex };
    // Both its legs are drawn from the node its point was snapped to, as its times are searched for.
    const withIt: CityContext = {
      ...context,
      customNodes: new Map([...context.customNodes, [placeId, snapped.node]]),
    };
    return this.applied(base, extended, insert, change, [place], withIt);
  }

  /**
   * The Route planned again with every pinned Place mandatory (`EDT-3`): a
   * fresh plan of the stored request for the option of the Route, with the
   * pins of the version — a pinned Custom Place stays a candidate of its own.
   *
   * A rebuild plans on the published version of the city, whichever version
   * the Route was planned on, and moves the Route onto it (S1.3-07): what it
   * plans with is what the city is now. A pinned Place the published version
   * no longer holds — closed for good, hidden, merged or split — is not
   * dropped: it stays a stop, a candidate of its own as the version of the
   * Route had it, at the node of the published streets its point snaps to,
   * and the Route names it as a violation (`EDT-1`), the stop of a Place
   * closed for good.
   */
  private async rebuild(base: Base): Promise<Computed> {
    const ground = base.travel ?? (await this.fillGround(base));
    const stored = await this.requests.read(base.requestId);
    if (stored === null) throw invalid('The stored Route request of the version is not known.');
    const city = await this.cities.published(base.request.cityId, base.request.travelMode);
    if (city === null) throw invalid('The city of the Route has no published version.');
    const config = plannerConfigById(base.versions.plannerConfigId);
    if (config === undefined) throw invalid('The planner configuration of the version is gone.');

    const { problem } = ground;
    const pins = problem.pinnedPlaceIds;
    const customNodes = this.customNodesOf(city, base, ground);
    const keptCustomPlaces = pins.flatMap((placeId) => {
      if (!isCustomPlace(placeId)) return [];
      const candidate = problem.candidates.find(
        (item): item is PlaceCandidate => item.type === 'place' && item.placeId === placeId,
      );
      const node = customNodes.get(placeId);
      return candidate === undefined || node === undefined
        ? []
        : [{ candidate, node, pinned: true }];
    });
    const withdrawn = this.withdrawnPins(city, base, ground);
    const request = {
      ...stored.request,
      pinnedPlaceIds: pins.filter(
        (placeId) =>
          !isCustomPlace(placeId) && !withdrawn.some((one) => one.candidate.placeId === placeId),
      ),
      optionNumber: base.route.optionNumber,
    };
    const prepare = (ends: EndsReach): PreparedRequest =>
      prepareRequest({
        request,
        startAt: problem.startAt,
        city,
        settings: stored.settings,
        config,
        ends,
        customPlaces: [...keptCustomPlaces, ...withdrawn],
      });

    const sparesPerStop = this.settings.sparesPerStop ?? 0;
    let prepared = prepare('walking-cut-off');
    let checked = await this.pool.plan(prepared.problem, sparesPerStop);
    if (
      checked.answer.outcome === 'infeasible' &&
      plansEndsApartAgain(prepared, checked.answer.reason)
    ) {
      prepared = prepare('time-budget');
      checked = await this.pool.plan(prepared.problem, sparesPerStop);
    }
    const { answer } = checked;
    if (answer.outcome === 'infeasible') {
      return {
        outcome: 'infeasible',
        reason: answer.reason,
        relaxations: [...answer.relaxations],
      };
    }
    if (answer.outcome !== 'route') {
      return { outcome: 'infeasible', reason: 'nothing-fits', relaxations: [] };
    }
    if (checked.violations.length > 0) {
      throw new Error('The verifier refused a Route the planner rebuilt around the pins.');
    }

    // A Place the published version no longer holds is a stop of a Place closed for good:
    // the next edits are computed with it so, and the verifier names it.
    const closedForGood = new Set(withdrawn.map((one) => one.candidate.placeId));
    const rebuilt = groundOfPrepared(prepared, answer.route, checked.spares);
    const rebuiltProblem: PlanningProblem = {
      ...rebuilt.problem,
      candidates: rebuilt.problem.candidates.map((candidate) =>
        candidate.type === 'place' && closedForGood.has(candidate.placeId)
          ? { ...candidate, status: 'permanently-closed' }
          : candidate,
      ),
    };
    const violations = closedForGood.size === 0 ? [] : verifyRoute(rebuiltProblem, answer.route);
    const route: PlannedRoute =
      violations.length === 0 ? answer.route : { ...answer.route, origin: 'edited' };
    const customPlaces = [...base.places, ...ground.spares].filter((place) =>
      isCustomPlace(place.placeId),
    );
    const formerPlaces = [...base.places, ...ground.spares].filter((place) =>
      closedForGood.has(place.placeId),
    );
    const cityPlaceIds = rebuiltProblem.candidates.flatMap((candidate) => {
      if (candidate.type === 'place')
        return closedForGood.has(candidate.placeId) ? [] : [candidate.placeId];
      const placeId = candidate.placeId ?? placeOfBreak(candidate.breakId);
      return placeId === null ? [] : [placeId];
    });
    const known = [...routePlacesOf(city, cityPlaceIds), ...customPlaces, ...formerPlaces];
    const legLines = legLinesOf(prepared, answer.route);
    return {
      outcome: 'edited',
      edited: {
        ...editedRouteOf({
          route,
          legLines: legLines ?? route.legs.map(() => null),
          violations,
          problem: rebuiltProblem,
          known,
          change: { change: 'rebuilt' },
        }),
        // The Route is on the published version from now on: its next edits are computed there.
        versions: rebuiltProblem.versions,
      },
    };
  }

  /**
   * The pinned Places of a version that the published version of the city no
   * longer holds, each a candidate as the version of the Route had it, at
   * the node of the published streets its point snaps to. One whose point is
   * off the streets cannot be walked to, and is left out.
   */
  private withdrawnPins(
    city: LoadedCity,
    base: Base,
    ground: RouteEditGround,
  ): { candidate: PlaceCandidate; node: number; pinned: boolean }[] {
    const { problem } = ground;
    return problem.pinnedPlaceIds.flatMap((placeId) => {
      if (isCustomPlace(placeId) || city.placeIndex.has(placeId)) return [];
      const candidate = problem.candidates.find(
        (item): item is PlaceCandidate => item.type === 'place' && item.placeId === placeId,
      );
      const place = [...base.places, ...ground.spares].find((one) => one.placeId === placeId);
      if (candidate === undefined || place === undefined) return [];
      const snapped = snapToNode(
        city.graph,
        city.nodes,
        place.location,
        this.settings.snapLimitMeters,
      );
      return snapped === null ? [] : [{ candidate, node: snapped.node, pinned: true }];
    });
  }

  // ── What every edit is assembled from ─────────────────────────────────────

  /** Applies an edit in a thread of the pool and assembles the Route it gives. */
  private async applied(
    base: Base,
    ground: RouteEditGround,
    edit: ThreadEdit,
    change: RouteChange,
    added: readonly RoutePlace[],
    known: CityContext | null = null,
  ): Promise<Computed> {
    const done: ThreadEdited = await this.pool.edit(ground.problem, base.route, edit);
    if (!done.applied) throw invalid(`The edit was refused: ${done.refusal}.`);

    const problem: PlanningProblem = { ...ground.problem, pinnedPlaceIds: done.pinnedPlaceIds };
    const carried =
      base.legLines === null
        ? done.route.legs.map(() => null)
        : carriedLegLines(base.route.stops, base.legLines, done.route.stops);
    const context = known ?? (await this.contextOf(base, ground, added).catch(() => null));
    const legLines = context === null ? carried : this.drawn(context, problem, done.route, carried);
    return {
      outcome: 'edited',
      edited: editedRouteOf({
        route: done.route,
        legLines,
        violations: done.violations,
        problem,
        known: [...base.places, ...ground.spares, ...added],
        knownBreaks: base.breaks,
        change,
      }),
    };
  }

  /**
   * The walking line of every leg that has none, drawn over the graph of the
   * city as the line of an offered Route is (`RTE-19`); `null` where no walk
   * of the whole budget joins its two ends.
   */
  private drawn(
    context: CityContext,
    problem: PlanningProblem,
    route: PlannedRoute,
    carried: readonly (WalkingLine | null)[],
  ): (WalkingLine | null)[] {
    const { city } = context;
    const candidateNodes = nodesOfCandidates(city, problem, context.customNodes);
    const nodeOfStop = new Map<string, number | null>();
    problem.candidates.forEach((candidate, index) => {
      const key =
        candidate.type === 'place' ? `place:${candidate.placeId}` : `break:${candidate.breakId}`;
      nodeOfStop.set(key, candidateNodes[index] ?? null);
    });
    const nodes = [
      context.startNode,
      ...route.stops.map((stop) =>
        nodeOfStop.get(stop.type === 'place' ? `place:${stop.placeId}` : `break:${stop.breakId}`),
      ),
      context.finishNode,
    ];
    const farthestSeconds = walkLimitSeconds(problem);
    return carried.map((line, leg) => {
      if (line !== null) return line;
      const [from, to] = [nodes[leg], nodes[leg + 1]];
      if (from === undefined || to === undefined || from === null || to === null) return null;
      if (from === to) return walkingLineOf(city.nodes, [from]);
      const path = city.routing.paths.path({
        travelMode: route.travelMode,
        avoidStairs: context.avoidStairs,
        from: { type: 'node', node: from },
        to: { type: 'node', node: to },
        farthestSeconds,
      });
      return path.outcome === 'path' ? walkingLineOf(city.nodes, path.nodes) : null;
    });
  }

  /**
   * The ground with one candidate more, at the end of its candidates, and the
   * travel times between it and every point of the ground searched for.
   */
  private extended(
    context: CityContext,
    ground: RouteEditGround,
    candidate: PlaceCandidate,
    node: number,
  ): RouteEditGround {
    const { problem } = ground;
    const nodes = [
      context.startNode,
      context.finishNode,
      ...nodesOfCandidates(context.city, problem, context.customNodes),
      node,
    ];
    const size = nodes.length;
    const seconds = Array.from({ length: size }, (_, from) =>
      Array.from({ length: size }, (__, to) => {
        if (from === to) return 0;
        if (from < size - 1 && to < size - 1) return problem.travel.seconds[from]?.[to] ?? null;
        return null;
      }),
    );
    const withCandidate: PlanningProblem = {
      ...problem,
      candidates: [...problem.candidates, candidate],
      travel: { avoidsStairs: problem.travel.avoidsStairs, seconds },
    };
    return {
      problem: {
        ...withCandidate,
        travel: completedTravel(context.city, withCandidate, nodes, context.avoidStairs),
      },
      spares: ground.spares,
    };
  }

  // ── The city and the ground of a version ──────────────────────────────────

  /**
   * The version of the city the Route was planned on — the published one, or
   * an earlier one that is kept because a saved Route, a copy or an edit
   * refers to it (S1.3-07): so a Route saved or copied before a refresh stays
   * editable, its ground and its nodes those of its own version.
   */
  private async cityOf(base: Base): Promise<LoadedCity> {
    const { cityId, versionId } = base.versions.cityVersion;
    const city = await this.cities.version(cityId, versionId, base.request.travelMode);
    if (city === null) {
      throw invalid('The version of the city the Route was planned on is not kept any more.');
    }
    return city;
  }

  /**
   * The node each Custom Place the edit knows of stands at — those of the
   * version, its spare ones and `more` — snapped as its point was when it
   * was added, so that its times and both its legs are of that node.
   */
  private customNodesOf(
    city: LoadedCity,
    base: Base,
    ground: RouteEditGround,
    more: readonly RoutePlace[] = [],
  ): Map<string, number> {
    const nodes = new Map<string, number>();
    for (const place of [...base.places, ...ground.spares, ...more]) {
      if (!isCustomPlace(place.placeId) || nodes.has(place.placeId)) continue;
      const snapped = snapToNode(
        city.graph,
        city.nodes,
        place.location,
        this.settings.snapLimitMeters,
      );
      if (snapped !== null) nodes.set(place.placeId, snapped.node);
    }
    return nodes;
  }

  /**
   * The Custom Places a version stops at, as candidates of a problem prepared
   * again: each with the visit its stop takes, at the node its point snaps
   * to, pinned where `pins` names it. One whose point is off the streets is
   * left out, and the stop that names it is then missing from the problem.
   */
  private customStopsOf(
    city: LoadedCity,
    base: Base,
    pins: ReadonlySet<string>,
  ): { candidate: PlaceCandidate; node: number; pinned: boolean }[] {
    return base.route.stops.flatMap((stop) => {
      if (stop.type !== 'place' || !isCustomPlace(stop.placeId)) return [];
      const place = base.places.find((one) => one.placeId === stop.placeId);
      const snapped =
        place === undefined
          ? null
          : snapToNode(city.graph, city.nodes, place.location, this.settings.snapLimitMeters);
      if (snapped === null) return [];
      return [
        {
          candidate: customCandidate(stop.placeId, stop.departAt - stop.visitStartAt),
          node: snapped.node,
          pinned: pins.has(stop.placeId),
        },
      ];
    });
  }

  private async contextOf(
    base: Base,
    ground: RouteEditGround,
    more: readonly RoutePlace[] = [],
  ): Promise<CityContext> {
    const city = await this.cityOf(base);
    const snap = (endpoint: RouteEditBase['request']['start']): number => {
      const snapped = snapToNode(
        city.graph,
        city.nodes,
        pointOfEndpoint(endpoint),
        this.settings.snapLimitMeters,
      );
      if (snapped === null)
        throw invalid('The start or the finish is off the streets of the city.');
      return snapped.node;
    };
    return {
      city,
      startNode: snap(base.request.start),
      finishNode: snap(base.request.finish),
      avoidStairs: ground.problem.party.members.some((member) =>
        member.dealbreakers.includes('no-stairs'),
      ),
      customNodes: this.customNodesOf(city, base, ground, more),
    };
  }

  /**
   * What a version that carries no ground is edited with — one saved before
   * versions carried it (S1.2-01), and a copy taken from a Route Page
   * (`CAT-1`): the problem of its option, prepared again from the stored
   * request on the version of the city it was planned on, with each Custom
   * Place of its stops a candidate of its own at the node its point snaps to,
   * pinned as the version pins it; reduced to its stops and the spare Places
   * chosen for it, its travel times made complete.
   */
  private async fillGround(base: Base): Promise<RouteEditGround> {
    const stored = await this.requests.read(base.requestId);
    if (stored === null) throw invalid('The stored Route request of the version is not known.');
    const city = await this.cityOf(base);
    const config = plannerConfigById(stored.versions.plannerConfigId);
    if (config === undefined) throw invalid('The planner configuration of the version is gone.');

    const pins = new Set(stored.request.pinnedPlaceIds);
    const prepared = prepareRequest({
      request: {
        ...stored.request,
        optionNumber: base.route.optionNumber,
        // A Custom Place is no Place of the city: it comes in as a candidate of its own.
        pinnedPlaceIds: stored.request.pinnedPlaceIds.filter((placeId) => !isCustomPlace(placeId)),
      },
      startAt: stored.startAt,
      city,
      settings: stored.settings,
      config,
      ends: 'time-budget',
      customPlaces: this.customStopsOf(city, base, pins),
    });
    const missing = base.route.stops.some((stop) => {
      const id = stop.type === 'place' ? stop.placeId : stop.breakId;
      return !prepared.nodeOfCandidate.has(id);
    });
    if (missing) throw invalid('A stop of the Route is not in the version of the city.');

    const spares = await this.pool.spares(
      prepared.problem,
      base.route,
      this.settings.sparesPerStop ?? 0,
    );
    return groundOfPrepared(prepared, base.route, spares);
  }
}

/** An edit computed: the Route it gives, or — for a rebuild — why there is none. */
type Computed =
  | { readonly outcome: 'edited'; readonly edited: RouteEdited }
  | Extract<RouteEditAnswer, { outcome: 'infeasible' }>;
