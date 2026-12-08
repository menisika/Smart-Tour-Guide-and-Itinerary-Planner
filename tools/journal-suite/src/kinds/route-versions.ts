/**
 * Saved Routes: saving a Route, a new version of it, editing a version,
 * renaming it, deleting it (`EDT-1…6`, `EDT-8`; ADR-0017, points 1 and 4) and
 * taking a copy of a shared one (`CAT-1`), as the five entries of
 * `saved-routes.ts` in `@promenade/contracts` describe them.
 *
 * An edit is computed as the device computes it — removing, moving, pinning,
 * unpinning or replacing a Place, by the planner's editing code and the
 * verifier, on the Route the server offered and the edits before it — and its
 * entry states the Route it reached; the server replays it and must hold that
 * Route. The edits the server computes itself are adopted by an identifier
 * the device is given in answer to a request, not in a script: their entries
 * are the integration tests' (`apps/api/integration/route-editing.test.ts`).
 *
 * A copy is a new Route of the person, with one version the server builds
 * from the version a Route Page shows and a request of its own, which offered
 * no option: so a script renames and deletes a copy, and makes no version of
 * it from an option.
 *
 * What the server must hold does not depend on the order in which entries of
 * different devices arrive: the instants of a script only grow, so the later
 * name and the current version are the same in any order; a deleted Route
 * stays deleted; a version is never overwritten. An entry that arrives before
 * what it names is refused and sent again, which the drain of the script
 * waits for.
 */
import { createHash } from 'node:crypto';

import {
  currentRouteVersion,
  type EditResult,
  editResultOf,
  type JournalEntryDraft,
  type LocalEdit,
  ROUTES_JOURNAL_STREAM,
  type RouteEntry,
  routeEntryTypes,
  routeVersionSchema,
  sameEditResult,
  savedRoutesEndpoint,
  savedRoutesSchema,
  routeVersionEndpoint,
  stopRefOf,
} from '@promenade/contracts';
import { applyLocalEdit, similarPlaces } from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

import {
  defineEntryKind,
  type Discrepancy,
  type OfferedGround,
  type ScriptContext,
  type ServerReader,
  type StoredRequest,
} from '../entry-kind.ts';

interface VersionModel {
  readonly versionId: string;
  readonly parentVersionId: string | null;
  readonly createdAt: number;
  readonly requestId: string;
  /** The option it was saved from; `null` for a copy, whose request offered none. */
  readonly optionNumber: number | null;
  /** The Route the version holds and what its edits are computed with, where known. */
  readonly ground: OfferedGround | null;
}

interface RouteModel {
  readonly routeId: string;
  readonly savedAt: number;
  name: string | null;
  renamedAt: number | null;
  deleted: boolean;
  readonly versions: VersionModel[];
}

/** The saved Routes of one person, in the order the script saved them. */
export interface RouteVersionsState {
  readonly routes: Map<string, RouteModel>;
  /**
   * The stored requests the script's actions name, as `propose` is told of
   * them: a saved version starts as the option offered in one. A state given
   * actions without proposals knows none and checks no Route of a version.
   */
  requests: readonly StoredRequest[];
}

/** Words a name is made of: a person's own text, in either language of the interface. */
const WORDS = ['Walk', 'evening', 'with friends', 'Прогулка', 'вечером', 'втроём', '№', '2', '17'];

function nameOf(context: ScriptContext): string {
  const words = Array.from({ length: context.random.int(1, 4) }, () => context.random.pick(WORDS));
  return words.join(' ');
}

/** What an edit of a version comes to, as the device computes it: the new ground, or `null` when it does not apply. */
function edited(ground: OfferedGround, edit: LocalEdit): OfferedGround | null {
  const outcome = applyLocalEdit(ground.problem, ground.route, edit, verifyRoute);
  return outcome.applied ? { route: outcome.route, problem: outcome.problem } : null;
}

/** An edit of a version a person could make on the device, or `null` when the one drawn does not apply. */
function editAction(
  route: RouteModel,
  parent: VersionModel,
  ground: OfferedGround,
  context: ScriptContext,
): RouteEntry | null {
  const { stops } = ground.route;
  if (stops.length === 0) return null;
  const stop = context.random.pick(stops);
  const ref = stopRefOf(stop);
  const edits: LocalEdit[] = [
    { op: 'remove', stop: ref },
    { op: 'move', stop: ref, toIndex: context.random.int(0, stops.length - 1) },
  ];
  if (stop.type === 'place') {
    edits.push(
      ground.problem.pinnedPlaceIds.includes(stop.placeId)
        ? { op: 'unpin', placeId: stop.placeId }
        : { op: 'pin', placeId: stop.placeId },
    );
    const [similar] = similarPlaces(ground.problem, ground.route, stop.placeId, verifyRoute, 3);
    if (similar !== undefined) {
      edits.push({ op: 'replace', placeId: stop.placeId, withPlaceId: similar });
    }
  }
  const edit = context.random.pick(edits);
  const next = edited(ground, edit);
  if (next === null) return null;
  return {
    type: 'route.version-edited',
    version: 1,
    payload: {
      routeId: route.routeId,
      versionId: context.random.uuid(),
      parentVersionId: parent.versionId,
      createdAt: context.now,
      edit,
      result: editResultOf(next.route),
    },
  };
}

/** The option of a stored request as offered, where it carries what its edits are computed with. */
function groundOf(
  requests: readonly StoredRequest[],
  requestId: string,
  optionNumber: number,
): OfferedGround | null {
  const request = requests.find((item) => item.requestId === requestId);
  return request?.grounds?.[optionNumber] ?? null;
}

function saveAction(context: ScriptContext): RouteEntry {
  const request = context.random.pick(context.requests);
  return {
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId: context.random.uuid(),
      versionId: context.random.uuid(),
      parentVersionId: null,
      createdAt: context.now,
      requestId: request.requestId,
      optionNumber: context.random.int(0, request.options - 1),
    },
  };
}

/**
 * An identifier of the script's own that no other run of the suite takes:
 * `seeded`, drawn from the script's seed, made unique to `page`. A copy's
 * request is a stored Route request, whose identifier is unique across all
 * persons, unlike a Route's or a version's; a second run against the same
 * database draws the same seeds, and only the page it shared is new.
 */
function uniqueTo(page: string, seeded: string): string {
  const hex = createHash('sha256').update(`${page} ${seeded}`).digest('hex');
  // The form of a version 4 UUID, which the schema of an identifier takes.
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A copy of a shared Route, taken from its page, or `null` when no page is shared. */
function copyAction(context: ScriptContext): RouteEntry | null {
  const shared = context.requests.flatMap((request) =>
    request.shared === undefined ? [] : [request.shared],
  );
  if (shared.length === 0) return null;
  const page = context.random.pick(shared);
  return {
    type: 'route.copied',
    version: 1,
    payload: {
      routeId: context.random.uuid(),
      versionId: context.random.uuid(),
      requestId: uniqueTo(page.pageId, context.random.uuid()),
      createdAt: context.now,
      pageId: page.pageId,
      sourceVersionId: page.versionId,
    },
  };
}

/** Writes the path of an endpoint with its parameters. */
function pathOf(template: string, parameters: Readonly<Record<string, string>>): string {
  return template.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = parameters[name];
    if (value === undefined) throw new Error(`No value for :${name} in ${template}.`);
    return encodeURIComponent(value);
  });
}

async function verify(state: RouteVersionsState, server: ServerReader): Promise<Discrepancy[]> {
  const found: Discrepancy[] = [];
  const collection = await server.get(savedRoutesEndpoint.path);
  const parsed = savedRoutesSchema.safeParse(collection.body);
  if (collection.status !== 200 || !parsed.success) {
    return [
      {
        kind: 'wrong',
        what: `GET ${savedRoutesEndpoint.path} answered ${collection.status}: ${JSON.stringify(collection.body).slice(0, 300)}`,
      },
    ];
  }
  const listed = parsed.data.routes;

  const times = new Map<string, number>();
  for (const route of listed) times.set(route.routeId, (times.get(route.routeId) ?? 0) + 1);
  for (const [routeId, count] of times) {
    if (count > 1) {
      found.push({
        kind: 'duplicated',
        what: `Route ${routeId} is in the collection ${count} times`,
      });
    }
    if (!state.routes.has(routeId)) {
      found.push({
        kind: 'wrong',
        what: `Route ${routeId}, which the script never saved, is in the collection`,
      });
    }
  }

  for (const route of state.routes.values()) {
    const shown = listed.find((item) => item.routeId === route.routeId);
    if (route.deleted) {
      if (shown !== undefined) {
        found.push({
          kind: 'lost',
          what: `the deletion of Route ${route.routeId}: it is still in the collection`,
        });
      }
    } else if (shown === undefined) {
      found.push({
        kind: 'lost',
        what: `Route ${route.routeId}, saved and never deleted, is not in the collection`,
      });
    } else {
      if (shown.name !== route.name) {
        found.push({
          kind: 'lost',
          what: `the last rename of Route ${route.routeId}: its name is ${JSON.stringify(shown.name)}, not ${JSON.stringify(route.name)}`,
        });
      }
      if (shown.savedAt !== route.savedAt) {
        found.push({
          kind: 'wrong',
          what: `Route ${route.routeId} was saved at ${route.savedAt}, and the collection says ${shown.savedAt}`,
        });
      }
      const current = currentRouteVersion(route.versions);
      if (current !== null && shown.currentVersion.versionId !== current.versionId) {
        found.push({
          kind: 'wrong',
          what: `Route ${route.routeId} opens as version ${shown.currentVersion.versionId}, and its current version is ${current.versionId}`,
        });
      }
    }

    for (const version of route.versions) {
      const path = pathOf(routeVersionEndpoint.path, {
        routeId: route.routeId,
        versionId: version.versionId,
      });
      const answer = await server.get(path);
      if (answer.status === 404) {
        found.push({
          kind: 'lost',
          what: `version ${version.versionId} of Route ${route.routeId} cannot be read`,
        });
        continue;
      }
      const read = routeVersionSchema.safeParse(answer.body);
      if (answer.status !== 200 || !read.success) {
        found.push({
          kind: 'wrong',
          what: `GET ${path} answered ${answer.status}: ${JSON.stringify(answer.body).slice(0, 300)}`,
        });
        continue;
      }
      const body = read.data;
      // The Route the version holds: the option as offered, or what the edit reached.
      const expected: EditResult | null =
        version.ground === null ? null : editResultOf(version.ground.route);
      if (expected !== null && !sameEditResult(editResultOf(body.route), expected)) {
        found.push({
          kind: 'wrong',
          what: `version ${version.versionId} holds the Route ${JSON.stringify(editResultOf(body.route))}, not ${JSON.stringify(expected)}`,
        });
      }
      // The "edited by hand" mark: an edit that changes the stops sets it, a pin keeps it as it was.
      if (version.ground !== null && body.route.origin !== version.ground.route.origin) {
        found.push({
          kind: 'wrong',
          what: `version ${version.versionId} has the origin ${body.route.origin}, not ${version.ground.route.origin}`,
        });
      }
      if (
        body.routeId !== route.routeId ||
        body.parentVersionId !== version.parentVersionId ||
        body.createdAt !== version.createdAt ||
        body.requestId !== version.requestId
      ) {
        found.push({
          kind: 'wrong',
          what: `version ${version.versionId} reads as ${JSON.stringify({ routeId: body.routeId, parentVersionId: body.parentVersionId, createdAt: body.createdAt, requestId: body.requestId })}, not ${JSON.stringify({ routeId: route.routeId, versionId: version.versionId, parentVersionId: version.parentVersionId, createdAt: version.createdAt, requestId: version.requestId })}`,
        });
      }
    }
  }

  const expectedOrder = [...state.routes.values()]
    .filter((route) => !route.deleted)
    .sort((left, right) => right.savedAt - left.savedAt)
    .map((route) => route.routeId);
  const shownOrder = listed.map((route) => route.routeId);
  if (found.length === 0 && JSON.stringify(expectedOrder) !== JSON.stringify(shownOrder)) {
    found.push({
      kind: 'wrong',
      what: `the collection is not the Route saved last first: ${shownOrder.join(', ')}`,
    });
  }
  return found;
}

export const routeVersionsKind = defineEntryKind<RouteVersionsState, RouteEntry>({
  name: 'saved Routes',
  entryTypes: routeEntryTypes,
  weight: 1,

  initial: () => ({ routes: new Map(), requests: [] }),

  propose(state, context) {
    state.requests = context.requests;
    const routes = [...state.routes.values()];
    if (context.random.chance(8)) {
      const copy = copyAction(context);
      if (copy !== null) return copy;
    }
    if (routes.length === 0 || context.random.chance(30)) return saveAction(context);

    const route = context.random.pick(routes);
    const roll = context.random.int(1, 100);
    const parent = context.random.pick(route.versions);
    if (roll <= 40 && parent.optionNumber !== null) {
      if (parent.ground !== null && context.random.chance(60)) {
        const edit = editAction(route, parent, parent.ground, context);
        if (edit !== null) return edit;
      }
      return {
        type: 'route.version-created',
        version: 1,
        payload: {
          routeId: route.routeId,
          versionId: context.random.uuid(),
          parentVersionId: parent.versionId,
          createdAt: context.now,
          // A version made from another one keeps the request of its parent.
          requestId: parent.requestId,
          optionNumber: parent.optionNumber,
        },
      };
    }
    if (roll <= 85) {
      return {
        type: 'route.renamed',
        version: 1,
        payload: {
          routeId: route.routeId,
          name: context.random.chance(15) ? null : nameOf(context),
          renamedAt: context.now,
        },
      };
    }
    return {
      type: 'route.deleted',
      version: 1,
      payload: { routeId: route.routeId, deletedAt: context.now },
    };
  },

  draft(action): JournalEntryDraft {
    return {
      stream: ROUTES_JOURNAL_STREAM,
      outingId: null,
      type: action.type,
      version: action.version,
      payload: action.payload,
    };
  },

  apply(state, action) {
    switch (action.type) {
      case 'route.version-created': {
        const { payload } = action;
        const version: VersionModel = {
          versionId: payload.versionId,
          parentVersionId: payload.parentVersionId,
          createdAt: payload.createdAt,
          requestId: payload.requestId,
          optionNumber: payload.optionNumber,
          ground: groundOf(state.requests, payload.requestId, payload.optionNumber),
        };
        const route = state.routes.get(payload.routeId);
        if (route === undefined) {
          state.routes.set(payload.routeId, {
            routeId: payload.routeId,
            savedAt: payload.createdAt,
            name: null,
            renamedAt: null,
            deleted: false,
            versions: [version],
          });
        } else {
          route.versions.push(version);
        }
        return;
      }
      case 'route.version-edited': {
        const { payload } = action;
        const route = state.routes.get(payload.routeId);
        const parent = route?.versions.find(
          (version) => version.versionId === payload.parentVersionId,
        );
        if (route === undefined || parent?.ground == null || payload.edit.op === 'adopt') {
          throw new Error('A script edits a version it cannot compute an edit of.');
        }
        const ground = edited(parent.ground, payload.edit);
        if (ground === null) throw new Error('A script makes an edit that does not apply.');
        route.versions.push({
          versionId: payload.versionId,
          parentVersionId: parent.versionId,
          createdAt: payload.createdAt,
          // A version made from another one keeps the request of its parent.
          requestId: parent.requestId,
          optionNumber: parent.optionNumber,
          ground,
        });
        return;
      }
      case 'route.renamed': {
        const route = state.routes.get(action.payload.routeId);
        if (route === undefined) throw new Error('A script renames a Route it never saved.');
        if (route.renamedAt === null || action.payload.renamedAt >= route.renamedAt) {
          route.name = action.payload.name;
          route.renamedAt = action.payload.renamedAt;
        }
        return;
      }
      case 'route.deleted': {
        const route = state.routes.get(action.payload.routeId);
        if (route === undefined) throw new Error('A script deletes a Route it never saved.');
        route.deleted = true;
        return;
      }
      case 'route.copied': {
        const { payload } = action;
        if (state.routes.has(payload.routeId)) return;
        state.routes.set(payload.routeId, {
          routeId: payload.routeId,
          savedAt: payload.createdAt,
          name: null,
          renamedAt: null,
          deleted: false,
          versions: [
            {
              versionId: payload.versionId,
              parentVersionId: null,
              createdAt: payload.createdAt,
              requestId: payload.requestId,
              optionNumber: null,
              ground: null,
            },
          ],
        });
        return;
      }
    }
  },

  verify,
});
