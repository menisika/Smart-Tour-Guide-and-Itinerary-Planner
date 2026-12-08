import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  copiedVersionOf,
  type RouteActionAnswer,
  type RouteCopiedV1,
  type RouteDeletedV1,
  type RouteEntryType,
  routeEntryTypes,
  type RouteRenamedV1,
  type RouteEditErrorCode,
  type RouteRequestAnswer,
  type RouteVersion,
  type RouteVersionCreatedV1,
  type RouteVersionEditedV1,
  type SavedRoute,
  type SavedRouteErrorCode,
  type SavedRoutes,
} from '@promenade/contracts';

import {
  Database,
  type Queryable,
  type Transaction,
  UnitOfWork,
} from '../../../../platform/database/index.ts';
import { ApiError } from '../../../../platform/http/index.ts';
import { IDENTITY_API, type IdentityApi } from '../../../identity/index.ts';
import { JOURNAL_API, type JournalApi, type JournalEntryOf } from '../../../journal/index.ts';
import { RouteEditingService, routeEditMessages } from '../editing/route-editing.service.ts';
import { LoadedCities } from '../loaded-cities.ts';
import { breaksOfAnswer, placesOfAnswer } from '../offer-routes.ts';
import { PLANNING_SETTINGS, type PlanningSettings } from '../planning.settings.ts';
import { RouteRequestStore } from '../route-request.store.ts';
import { RoutePagesService } from '../route-pages/route-pages.service.ts';
import { collectionOf, type OfferedOption, summaryOf, versionOfOption } from './route-versions.ts';
import { SavedRouteStore } from './saved-route.store.ts';

/** An entry about saved Routes, at any version the server accepts. */
export type SavedRouteEntry = JournalEntryOf<RouteEntryType>;

/** A code an entry about saved Routes is refused with. */
type RefusalCode = SavedRouteErrorCode | RouteEditErrorCode;

/** What applying an entry about saved Routes did: applied it, or refused it before writing anything. */
export type SavedRouteOutcome =
  { readonly applied: true } | { readonly applied: false; readonly code: RefusalCode };

const APPLIED: SavedRouteOutcome = { applied: true };
const refused = (code: RefusalCode): SavedRouteOutcome => ({ applied: false, code });

/** What a developer reads with each code; a person sees a text the client chooses by code. */
const messages: Readonly<Record<RefusalCode, string>> = {
  ...routeEditMessages,
  'planning.route-unknown': 'No Route of this person has this identifier.',
  'planning.route-version-unknown':
    'No version of this Route of this person has this identifier: the one asked for, or the parent the action names.',
  'planning.route-request-unknown':
    'The stored Route request the option is named by does not exist, or offered no option of that number.',
  'planning.route-copy-invalid':
    'The copy names a Route Page or a version of it that does not exist, or identifiers already taken.',
};

/**
 * Saved Routes (`EDT-6`, `EDT-8`; ADR-0017, point 4): the Routes of a person,
 * Guest or User, each with every version it ever had, and the personal
 * collection.
 *
 * Five entries change them — "Route version created", "Route version
 * edited", "Route renamed", "Route deleted" and "Route copied" — and they
 * arrive by two ways, applied by the one method
 * {@link apply}: through the journal of a phone, whose intake hands each over
 * once, and straight from the web build, which has no journal (the owner's
 * decision of 4 December 2026) and may send the same action twice. So each is
 * idempotent by itself:
 *
 * - a version is kept once by its identifier, and the same identifier again
 *   changes nothing; versions are never changed or removed, so two devices
 *   that diverge from one version leave both, and the current one is chosen
 *   by `currentRouteVersion` of `contracts`, as on the device;
 * - the name with the latest `renamedAt` stands, in whatever order renames
 *   arrive;
 * - a Route deleted stays deleted: it leaves the collection, keeps its
 *   versions, and no later version or rename brings it back;
 * - a copy (`CAT-1`) is a new Route of the person whose first version the
 *   server builds from the version of the page it names, kept once by its
 *   identifier like any other version.
 */
@Injectable()
export class SavedRoutesService implements OnModuleInit {
  constructor(
    private readonly store: SavedRouteStore,
    private readonly database: Database,
    private readonly unitOfWork: UnitOfWork,
    private readonly cities: LoadedCities,
    private readonly editing: RouteEditingService,
    private readonly requests: RouteRequestStore,
    private readonly pages: RoutePagesService,
    @Inject(PLANNING_SETTINGS) private readonly settings: PlanningSettings,
    @Inject(IDENTITY_API) private readonly identity: IdentityApi,
    @Inject(JOURNAL_API) private readonly journal: JournalApi,
  ) {}

  /** The entries about saved Routes are this module's: the journal hands them here. */
  onModuleInit(): void {
    for (const type of routeEntryTypes) {
      this.journal.registerHandler(type, (tx, entry, context) =>
        this.apply(tx, context.personId, entry),
      );
    }
  }

  /**
   * Applies one entry about saved Routes of the person in `tx`. A refusal is
   * decided before anything is written:
   *
   * - `planning.route-request-unknown` — a version names an option the server
   *   never offered;
   * - `planning.route-unknown` — a version with a parent, a rename or a
   *   delete names a Route the person does not have;
   * - `planning.route-version-unknown` — the parent a version names is no
   *   version of that Route of the person;
   * - `planning.route-edit-invalid`, `planning.route-edit-unknown`,
   *   `planning.route-edit-mismatch` — an edit that does not apply to its
   *   parent, adopts what the server did not compute on it, or gives another
   *   Route than the entry states (`RouteEditingService.replay`);
   * - `planning.route-copy-invalid` — a copy names a page or a version of it
   *   that does not exist, or a Route or a request identifier already taken.
   */
  apply(tx: Transaction, personId: string, entry: SavedRouteEntry): Promise<SavedRouteOutcome> {
    switch (entry.type) {
      case 'route.version-created':
        return this.createVersion(tx, personId, entry.payload);
      case 'route.version-edited':
        return this.editVersion(tx, personId, entry.payload);
      case 'route.renamed':
        return this.rename(tx, personId, entry.payload);
      case 'route.deleted':
        return this.remove(tx, personId, entry.payload);
      case 'route.copied':
        return this.copy(tx, personId, entry.payload);
    }
  }

  /**
   * A Route action of the web build (`POST /api/routes/actions`): the entry
   * applied as the journal applies it, in a unit of work of its own that also
   * makes the record of the person (ADR-0019, point 1), answered with the
   * Route as the collection now holds it. A refusal is answered with its
   * code and keeps nothing, the record of the person included.
   */
  applyAction(personId: string, entry: SavedRouteEntry): Promise<RouteActionAnswer> {
    return this.unitOfWork.run(async (tx) => {
      const outcome = await this.apply(tx, personId, entry);
      if (!outcome.applied) throw new ApiError(outcome.code, messages[outcome.code]);

      await this.identity.ensurePerson(tx, personId);
      return { route: await this.savedRoute(tx, personId, entry.payload.routeId) };
    });
  }

  /** The person's collection, the Route saved last first. */
  async collection(personId: string): Promise<SavedRoutes> {
    const { routes, versions } = await this.store.collection(this.database, personId);
    return { routes: collectionOf(routes, versions) };
  }

  /** A version of a Route of the person, deleted or not; `planning.route-version-unknown` otherwise. */
  async version(personId: string, routeId: string, versionId: string): Promise<RouteVersion> {
    const version = await this.store.version(this.database, personId, routeId, versionId);
    if (version === null) {
      throw new ApiError(
        'planning.route-version-unknown',
        messages['planning.route-version-unknown'],
      );
    }
    return version;
  }

  private async createVersion(
    tx: Transaction,
    personId: string,
    created: RouteVersionCreatedV1,
  ): Promise<SavedRouteOutcome> {
    // The same version again changes nothing, whatever else the action says.
    if ((await this.store.lineage(tx, personId, created.versionId)) !== null) return APPLIED;

    const option = await this.store.offeredOption(tx, created.requestId, created.optionNumber);
    if (option === null) return refused('planning.route-request-unknown');

    const route = await this.store.route(tx, personId, created.routeId);
    if (created.parentVersionId !== null) {
      if (route === null) return refused('planning.route-unknown');
      const parent = await this.store.lineage(tx, personId, created.parentVersionId);
      if (parent?.routeId !== created.routeId) return refused('planning.route-version-unknown');
    }

    const version = versionOfOption(created, option, await this.placesFound(option));
    // A first version saves a new Route. One for a Route the person already has — a
    // second device that saved it under the same identifier — is kept beside the others.
    if (route === null) {
      await this.store.createRoute(tx, personId, created.routeId, created.createdAt);
    }
    await this.store.insertVersion(tx, personId, version, created.optionNumber, summaryOf(version));
    return APPLIED;
  }

  /**
   * A version made by an edit (`EDT-1…5`, `EDT-8`): the edit replayed on its
   * parent by the shared editing code, or the edit the server computed,
   * adopted by identifier. The same version again changes nothing.
   */
  private async editVersion(
    tx: Transaction,
    personId: string,
    edited: RouteVersionEditedV1,
  ): Promise<SavedRouteOutcome> {
    if ((await this.store.lineage(tx, personId, edited.versionId)) !== null) return APPLIED;

    if ((await this.store.route(tx, personId, edited.routeId)) === null) {
      return refused('planning.route-unknown');
    }
    const parent = await this.store.version(tx, personId, edited.routeId, edited.parentVersionId);
    if (parent === null) return refused('planning.route-version-unknown');

    const replayed = await this.editing.replay(tx, parent, edited);
    if (!replayed.ok) return refused(replayed.code);
    await this.store.insertVersion(
      tx,
      personId,
      replayed.version,
      null,
      summaryOf(replayed.version),
    );
    return APPLIED;
  }

  private async rename(
    tx: Transaction,
    personId: string,
    renamed: RouteRenamedV1,
  ): Promise<SavedRouteOutcome> {
    if ((await this.store.route(tx, personId, renamed.routeId)) === null) {
      return refused('planning.route-unknown');
    }
    await this.store.rename(tx, personId, renamed.routeId, renamed.name, renamed.renamedAt);
    return APPLIED;
  }

  private async remove(
    tx: Transaction,
    personId: string,
    deleted: RouteDeletedV1,
  ): Promise<SavedRouteOutcome> {
    if ((await this.store.route(tx, personId, deleted.routeId)) === null) {
      return refused('planning.route-unknown');
    }
    await this.store.remove(tx, personId, deleted.routeId, deleted.deletedAt);
    return APPLIED;
  }

  /**
   * A copy of a shared Route (`CAT-1`): a new Route of the person, saved with
   * one version — `copiedVersionOf` the version the page showed, the same the
   * device built from the page. The version of another person carries a
   * request that is theirs, so the copy is kept with a request of its own: a
   * Party of one with no Profile of anyone, from the Route's first point to
   * its last, stored under the identifier the device chose with the data
   * versions and the settings of the original. Nothing links the two Routes
   * afterwards: an edit or a deletion of one leaves the other as it was.
   */
  private async copy(
    tx: Transaction,
    personId: string,
    copied: RouteCopiedV1,
  ): Promise<SavedRouteOutcome> {
    if ((await this.store.lineage(tx, personId, copied.versionId)) !== null) return APPLIED;

    const source = await this.pages.sharedVersion(tx, copied.pageId, copied.sourceVersionId);
    const version = source === null ? null : copiedVersionOf(source.shared, copied);
    if (source === null || version === null) return refused('planning.route-copy-invalid');
    if ((await this.store.route(tx, personId, copied.routeId)) !== null) {
      return refused('planning.route-copy-invalid');
    }
    if (await this.requests.exists(tx, copied.requestId)) {
      return refused('planning.route-copy-invalid');
    }

    // The settings the original was planned with: a version always names a stored request.
    const original = await this.requests.read(source.requestId);
    await this.requests.insert(tx, {
      requestId: copied.requestId,
      versions: version.versions,
      request: version.request,
      settings: original?.settings ?? this.settings,
      startAt: source.shared.startAt,
      outcome: 'options',
      routes: [],
      timings: null,
    });
    await this.store.createRoute(tx, personId, copied.routeId, copied.createdAt);
    await this.store.insertVersion(tx, personId, version, null, summaryOf(version));
    return APPLIED;
  }

  /** One Route of the person's collection, or `null` when it is not there. */
  private async savedRoute(
    on: Queryable,
    personId: string,
    routeId: string,
  ): Promise<SavedRoute | null> {
    const { routes, versions } = await this.store.collection(on, personId, routeId);
    return collectionOf(routes, versions)[0] ?? null;
  }

  /**
   * The Places of an option stored before they were kept with it: those of
   * the published version of its city, by identifier. Refusing the option
   * instead would hold every later entry of the device's stream for good.
   */
  private async placesFound(
    option: OfferedOption,
  ): Promise<Pick<RouteVersion, 'places' | 'breaks'>> {
    const { offered, request } = option;
    if (offered.places !== null && offered.breaks !== null) return { places: [], breaks: [] };

    const alone: RouteRequestAnswer = {
      outcome: 'options',
      routes: [{ route: offered.route, legLines: [...offered.legLines] }],
    };
    const city = await this.cities.published(request.cityId, request.travelMode);
    return {
      places: city === null ? [] : placesOfAnswer({ city }, alone),
      breaks: breaksOfAnswer(alone),
    };
  }
}
