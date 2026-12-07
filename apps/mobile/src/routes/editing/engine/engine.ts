import {
  carriedLegLines,
  changeOfEdit,
  editedRouteOf,
  editedVersionOf,
  type EntryEdit,
  type InfeasibleReason,
  type LocalEdit,
  localEditOps,
  type Relaxation,
  type RouteEdit,
  type RouteEditAnswer,
  type RouteEditRequest,
  type RoutePlace,
  type RouteVersion,
  type RouteViolation,
} from '@promenade/contracts';
import { applyLocalEdit, similarPlaces } from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

import type { RouteCollection } from '../../collection/collection-type';
import type { Making } from '../../collection/saved-route';

/**
 * How the server answered an edit it computes (`POST /api/routes/edits`):
 * its answer, a refusal by code, or nothing — no network, no server.
 */
export type EditAnswer =
  | { readonly kind: 'ok'; readonly data: RouteEditAnswer }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unreachable' };

/** Sends an edit to the server that computes it. Never throws. */
export type EditTransport = (request: RouteEditRequest) => Promise<EditAnswer>;

/**
 * What an edit came to:
 *
 * - `edited` — a new version, kept and on its way to the server, with what
 *   it breaks, each with its size (`EDT-1`);
 * - `needs-network` — the edit needs the server and there is none: nothing
 *   changed, and the person may try again when online;
 * - `refused` — the edit does not apply to the Route, or the server will not
 *   compute it (`code`, for the text the screen chooses);
 * - `infeasible` — no Route is planned around the pinned Places: why, and
 *   what to relax (`RTE-10`);
 * - `not-kept` — the version could not be written on this device.
 */
export type EditOutcome =
  | {
      readonly kind: 'edited';
      readonly version: RouteVersion;
      readonly violations: readonly RouteViolation[];
    }
  | { readonly kind: 'needs-network' }
  | {
      readonly kind: 'refused';
      /** Why the device refused it (`EditRefusal` of the planner), or the error code of the server. */
      readonly code: string;
    }
  | {
      readonly kind: 'infeasible';
      readonly reason: InfeasibleReason;
      readonly relaxations: readonly Relaxation[];
    }
  | { readonly kind: 'not-kept' };

export interface EditingEngineParts {
  readonly collection: RouteCollection;
  readonly transport: EditTransport;
  readonly making: Making;
}

export interface EditingEngine {
  /** Applies an edit to a version and keeps the version it makes (`EDT-8`). */
  edit(version: RouteVersion, edit: RouteEdit): Promise<EditOutcome>;
  /**
   * The spare Places that may take the place of `placeId` on the Route, most
   * similar first, each keeping the Route feasible (`EDT-4`). Computed on the
   * device from what the version carries; none for a version that carries
   * nothing.
   */
  similar(version: RouteVersion, placeId: string, limit: number): readonly RoutePlace[];
}

const isLocal = (edit: RouteEdit): edit is LocalEdit =>
  (localEditOps as readonly string[]).includes(edit.op);

/**
 * The editing of saved Routes on this device (ADR-0009, point 5, as amended on
 * 6 December 2026). Remove, move, pin and unpin, and replace with a spare
 * Place are computed here by the planner's editing code and checked by the
 * verifier, with no network; a Place from the map, a Custom Place, a rebuild
 * around the pinned Places — and every edit of a version saved before
 * versions carried what edits are computed with — are asked of the server
 * and adopted by the identifier it answers with. Either way the edit makes a
 * new version that names its parent and says what changed, kept in the
 * collection and told to the server: through the journal on a phone,
 * straight on the web.
 */
export function editingEngine({
  collection,
  transport,
  making,
}: EditingEngineParts): EditingEngine {
  async function keep(
    version: RouteVersion,
    entry: EntryEdit,
    violations: readonly RouteViolation[],
  ): Promise<EditOutcome> {
    try {
      await collection.save(version, entry);
    } catch {
      return { kind: 'not-kept' };
    }
    return { kind: 'edited', version, violations };
  }

  const made = () => ({ versionId: making.newId(), createdAt: making.now() });

  async function onDevice(version: RouteVersion, edit: LocalEdit): Promise<EditOutcome> {
    const ground = version.travel;
    if (ground === undefined) return onServer(version, edit);

    const outcome = applyLocalEdit(ground.problem, version.route, edit, verifyRoute);
    if (!outcome.applied) return { kind: 'refused', code: outcome.refusal };
    const edited = editedRouteOf({
      route: outcome.route,
      legLines: carriedLegLines(version.route.stops, version.legLines, outcome.route.stops),
      violations: outcome.violations,
      problem: outcome.problem,
      known: [...version.places, ...ground.spares],
      knownBreaks: version.breaks,
      change: changeOfEdit(edit),
    });
    return keep(editedVersionOf(version, edited, made()), edit, outcome.violations);
  }

  async function onServer(version: RouteVersion, edit: RouteEdit): Promise<EditOutcome> {
    const answer = await transport({
      base: {
        versionId: version.versionId,
        requestId: version.requestId,
        request: version.request,
        versions: version.versions,
        route: version.route,
        places: version.places,
        breaks: version.breaks,
        ...(version.travel === undefined ? {} : { travel: version.travel }),
      },
      edit,
    });
    if (answer.kind === 'unreachable') return { kind: 'needs-network' };
    if (answer.kind === 'refused') return { kind: 'refused', code: answer.code };
    const { data } = answer;
    if (data.outcome === 'infeasible') {
      return { kind: 'infeasible', reason: data.reason, relaxations: data.relaxations };
    }
    const next = editedVersionOf(version, data.edited, made());
    return keep(next, { op: 'adopt', editId: data.editId }, data.edited.violations);
  }

  return {
    edit(version, edit) {
      return isLocal(edit) ? onDevice(version, edit) : onServer(version, edit);
    },
    similar(version, placeId, limit) {
      const ground = version.travel;
      if (ground === undefined) return [];
      const spares = new Map(ground.spares.map((place) => [place.placeId, place]));
      return similarPlaces(ground.problem, version.route, placeId, verifyRoute, limit).flatMap(
        (id) => {
          const place = spares.get(id);
          return place === undefined ? [] : [place];
        },
      );
    },
  };
}
