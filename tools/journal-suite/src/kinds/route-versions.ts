/**
 * Saved Routes: saving a Route, a new version of it, renaming it and deleting
 * it (`EDT-6`, `EDT-8`; ADR-0017, points 1 and 4), as the three entries of
 * `saved-routes.ts` in `@promenade/contracts` describe them.
 *
 * What the server must hold does not depend on the order in which entries of
 * different devices arrive: the instants of a script only grow, so the later
 * name and the current version are the same in any order; a deleted Route
 * stays deleted; a version is never overwritten. An entry that arrives before
 * what it names is refused and sent again, which the drain of the script
 * waits for.
 */
import {
  currentRouteVersion,
  type JournalEntryDraft,
  ROUTES_JOURNAL_STREAM,
  type RouteEntry,
  routeEntryTypes,
  routeVersionSchema,
  savedRoutesEndpoint,
  savedRoutesSchema,
  routeVersionEndpoint,
} from '@promenade/contracts';

import {
  defineEntryKind,
  type Discrepancy,
  type ScriptContext,
  type ServerReader,
} from '../entry-kind.ts';

interface VersionModel {
  readonly versionId: string;
  readonly parentVersionId: string | null;
  readonly createdAt: number;
  readonly requestId: string;
  readonly optionNumber: number;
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
}

/** Words a name is made of: a person's own text, in either language of the interface. */
const WORDS = ['Walk', 'evening', 'with friends', 'Прогулка', 'вечером', 'втроём', '№', '2', '17'];

function nameOf(context: ScriptContext): string {
  const words = Array.from({ length: context.random.int(1, 4) }, () => context.random.pick(WORDS));
  return words.join(' ');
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
      if (
        body.routeId !== route.routeId ||
        body.parentVersionId !== version.parentVersionId ||
        body.createdAt !== version.createdAt ||
        body.requestId !== version.requestId
      ) {
        found.push({
          kind: 'wrong',
          what: `version ${version.versionId} reads as ${JSON.stringify({ routeId: body.routeId, parentVersionId: body.parentVersionId, createdAt: body.createdAt, requestId: body.requestId })}, not ${JSON.stringify({ routeId: route.routeId, ...version })}`,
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

  initial: () => ({ routes: new Map() }),

  propose(state, context) {
    const routes = [...state.routes.values()];
    if (routes.length === 0 || context.random.chance(30)) return saveAction(context);

    const route = context.random.pick(routes);
    const roll = context.random.int(1, 100);
    if (roll <= 40) {
      const parent = context.random.pick(route.versions);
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
    }
  },

  verify,
});
