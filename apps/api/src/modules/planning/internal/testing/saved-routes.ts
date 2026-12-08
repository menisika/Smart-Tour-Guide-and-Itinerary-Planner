/**
 * Test only: saved Routes over memory — the store, the unit of work and the
 * record of persons. A unit of work keeps a copy of everything and puts it
 * back when its work throws, as a rolled-back transaction leaves the
 * database; the store keeps the promises of `SavedRouteStore` that the
 * statements of that class keep in Postgres.
 */
import { randomUUID } from 'node:crypto';

import type { RouteVersion, RouteVersionSummary } from '@promenade/contracts';

import type { Queryable, Transaction } from '../../../../platform/database/index.ts';
import type { IdentityApi } from '../../../identity/index.ts';
import type { StoredRouteRequest } from '../../planning.api.ts';
import type { RouteRequestStore } from '../route-request.store.ts';
import type { OfferedOption } from '../saved-routes/route-versions.ts';
import type { SavedRouteStore } from '../saved-routes/saved-route.store.ts';

interface MemoryRoute {
  readonly routeId: string;
  readonly pageId: string;
  readonly savedAt: number;
  name: string | null;
  namedAt: number | null;
  deletedAt: number | null;
}

interface MemoryVersion {
  readonly version: RouteVersion;
  readonly optionNumber: number | null;
  readonly summary: RouteVersionSummary;
}

interface MemoryState {
  /** Stored options of Route requests, by `request option`. */
  options: Map<string, OfferedOption>;
  /** Routes, by `person route`. */
  routes: Map<string, MemoryRoute>;
  /** Versions, by `person version`. */
  versions: Map<string, MemoryVersion>;
  /** The collection, as `person route`. */
  collection: Set<string>;
  /** The persons recorded, in the order they were. */
  persons: string[];
  /** Stored Route requests, by identifier: those a copy keeps, and those `offer` names. */
  requests: Map<string, StoredRouteRequest>;
}

const both = (a: string, b: string | number) => `${a} ${String(b)}`;

export class MemorySavedRoutes {
  state: MemoryState = {
    options: new Map(),
    routes: new Map(),
    versions: new Map(),
    collection: new Set(),
    persons: [],
    requests: new Map(),
  };

  /** Statements the store answered inside a unit of work and outside one. */
  readonly reads = { inUnit: 0, outside: 0 };
  private open: Transaction | null = null;
  /** What the store reads through outside a unit of work. */
  readonly database = { query: () => Promise.reject(new Error('Not a database.')) } as Queryable;

  readonly unitOfWork = {
    run: async <Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> => {
      if (this.open !== null) return work(this.open);
      const before = structuredClone(this.state);
      const tx = { afterCommit: () => undefined } as unknown as Transaction;
      this.open = tx;
      try {
        return await work(tx);
      } catch (error) {
        this.state = before;
        throw error;
      } finally {
        this.open = null;
      }
    },
  };

  readonly identity: IdentityApi = {
    ensurePerson: (tx, personId) => {
      this.written(tx);
      if (!this.state.persons.includes(personId)) this.state.persons.push(personId);
      return Promise.resolve();
    },
  };

  /** Stores an option of a Route request, as the planning service stores what it offered. */
  offer(option: OfferedOption, settings: StoredRouteRequest['settings'] | null = null): void {
    this.state.options.set(both(option.requestId, option.offered.optionNumber), option);
    if (settings === null || this.state.requests.has(option.requestId)) return;
    this.state.requests.set(option.requestId, {
      requestId: option.requestId,
      versions: option.versions,
      request: option.request,
      settings,
      startAt: option.offered.route.startAt,
      outcome: 'options',
      routes: [],
      timings: null,
    });
  }

  readonly store: Pick<SavedRouteStore, keyof SavedRouteStore> = {
    offeredOption: (on, requestId, optionNumber) => {
      this.read(on);
      return Promise.resolve(this.state.options.get(both(requestId, optionNumber)) ?? null);
    },
    route: (on, personId, routeId) => {
      this.read(on);
      const route = this.state.routes.get(both(personId, routeId));
      return Promise.resolve(
        route === undefined
          ? null
          : { routeId, savedAt: route.savedAt, deletedAt: route.deletedAt },
      );
    },
    lineage: (on, personId, versionId) => {
      this.read(on);
      const kept = this.state.versions.get(both(personId, versionId));
      return Promise.resolve(
        kept === undefined ? null : { routeId: kept.version.routeId, versionId },
      );
    },
    createRoute: (tx, personId, routeId, savedAt) => {
      this.written(tx);
      const key = both(personId, routeId);
      if (this.state.routes.has(key)) return Promise.resolve(false);
      this.state.routes.set(key, {
        routeId,
        pageId: randomUUID(),
        savedAt,
        name: null,
        namedAt: null,
        deletedAt: null,
      });
      this.state.collection.add(key);
      return Promise.resolve(true);
    },
    insertVersion: (tx, personId, version, optionNumber, summary) => {
      this.written(tx);
      if (!this.state.routes.has(both(personId, version.routeId))) {
        throw new Error('A version names a Route the person does not have: the key refuses it.');
      }
      const key = both(personId, version.versionId);
      if (!this.state.versions.has(key)) {
        this.state.versions.set(key, { version: structuredClone(version), optionNumber, summary });
      }
      return Promise.resolve();
    },
    rename: (tx, personId, routeId, name, renamedAt) => {
      this.written(tx);
      const route = this.state.routes.get(both(personId, routeId));
      if (route !== undefined && (route.namedAt === null || route.namedAt <= renamedAt)) {
        route.name = name;
        route.namedAt = renamedAt;
      }
      return Promise.resolve();
    },
    remove: (tx, personId, routeId, deletedAt) => {
      this.written(tx);
      const route = this.state.routes.get(both(personId, routeId));
      if (route?.deletedAt === null) route.deletedAt = deletedAt;
      this.state.collection.delete(both(personId, routeId));
      return Promise.resolve();
    },
    collection: (on, personId, routeId) => {
      this.read(on);
      const routes = [...this.state.routes]
        .filter(([key]) => this.state.collection.has(key) && key.startsWith(`${personId} `))
        .map(([, route]) => route)
        .filter((route) => (routeId ?? null) === null || route.routeId === routeId);
      const kept = new Set(routes.map((route) => route.routeId));
      const versions = [...this.state.versions]
        .filter(([key, { version }]) => key.startsWith(`${personId} `) && kept.has(version.routeId))
        .map(([, { version, summary }]) => ({
          routeId: version.routeId,
          versionId: version.versionId,
          parentVersionId: version.parentVersionId,
          createdAt: version.createdAt,
          summary,
        }));
      return Promise.resolve({
        routes: routes.map(({ routeId: id, name, savedAt }) => ({ routeId: id, name, savedAt })),
        versions,
      });
    },
    version: (on, personId, routeId, versionId) => {
      this.read(on);
      const kept = this.state.versions.get(both(personId, versionId));
      return Promise.resolve(
        kept?.version.routeId === routeId ? structuredClone(kept.version) : null,
      );
    },
    pageOf: (on, personId, routeId) => {
      this.read(on);
      const route = this.state.routes.get(both(personId, routeId));
      return Promise.resolve(route?.deletedAt !== null ? null : route.pageId);
    },
    routeOfPage: (on, pageId) => {
      this.read(on);
      for (const [key, route] of this.state.routes) {
        if (route.pageId !== pageId) continue;
        const personId = key.slice(0, key.length - route.routeId.length - 1);
        const { routeId, name, deletedAt } = route;
        return Promise.resolve({ pageId, personId, routeId, name, deletedAt });
      }
      return Promise.resolve(null);
    },
    lineages: (on, personId, routeId) => {
      this.read(on);
      return Promise.resolve(
        [...this.state.versions]
          .filter(
            ([key, { version }]) => key.startsWith(`${personId} `) && version.routeId === routeId,
          )
          .map(([, { version }]) => ({
            versionId: version.versionId,
            parentVersionId: version.parentVersionId,
            createdAt: version.createdAt,
          })),
      );
    },
  };

  /** The stored Route requests, as far as saved Routes use them. */
  readonly requests: Pick<RouteRequestStore, 'exists' | 'read' | 'insert'> = {
    exists: (on, requestId) => {
      this.read(on);
      return Promise.resolve(this.state.requests.has(requestId));
    },
    read: (requestId) => {
      this.reads.outside += 1;
      return Promise.resolve(structuredClone(this.state.requests.get(requestId) ?? null));
    },
    insert: (tx, stored) => {
      this.written(tx);
      if (this.state.requests.has(stored.requestId)) {
        throw new Error('A request of this identifier is stored: the key refuses it.');
      }
      this.state.requests.set(stored.requestId, structuredClone(stored));
      return Promise.resolve();
    },
  };

  /** The name a Route of the person bears, and whether it is deleted. */
  routeOf(personId: string, routeId: string): MemoryRoute | undefined {
    return this.state.routes.get(both(personId, routeId));
  }

  private read(on: Queryable): void {
    if (on === this.open) this.reads.inUnit += 1;
    else if (on === this.database) this.reads.outside += 1;
    else throw new Error('Read through something that is neither the database nor the open unit.');
  }

  private written(tx: Transaction): void {
    if (tx !== this.open) throw new Error('Written outside the unit of work.');
  }
}
