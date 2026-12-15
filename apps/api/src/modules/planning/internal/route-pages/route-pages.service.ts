import { Inject, Injectable } from '@nestjs/common';
import {
  currentRouteVersion,
  placePhotoOf,
  type RoutePageAddress,
  type RoutePageErrorCode,
  type RoutePageRead,
  type RoutePageReader,
  type SharedRoute,
  sharedRouteOf,
  type RouteVersion,
} from '@promenade/contracts';

import { Database, type Queryable } from '../../../../platform/database/index.ts';
import { ApiError } from '../../../../platform/http/index.ts';
import {
  PLACE_PHOTOS_API,
  PLACES_API,
  type PlacePhotosApi,
  type PlacesApi,
} from '../../../places/index.ts';
import { photographedAll, photosOf } from '../photographed.ts';
import { SavedRouteStore } from '../saved-routes/saved-route.store.ts';

/** What a developer reads with each code; a person sees a text the client chooses by code. */
/**
 * The clock a Route Page tells its times by where its city has no published
 * version — never so for a Route the server planned, whose city it read.
 */
const NO_CITY_CLOCK = 'UTC';

const messages: Readonly<Record<RoutePageErrorCode, string>> = {
  'planning.route-page-unknown': 'No Route has a page at this address.',
  'planning.route-page-deleted': 'The Route of this page was deleted by the person who kept it.',
};

/**
 * Route Pages (`EDT-7`, `CAT-1`): every Route the server holds has a page at
 * an address drawn at random when the server first kept it, which shows its
 * current version to anyone with the link, without an account.
 *
 * What a page shows is `sharedRouteOf` of `contracts`: the version without the
 * request it was planned from, and without a start or a finish taken from the
 * position of the person who asked or the leg that touches it (`RTE-19`; §4.6,
 * rules). A Route not yet delivered to the server has no page, and so no link
 * to share.
 */
@Injectable()
export class RoutePagesService implements RoutePageReader {
  constructor(
    private readonly store: SavedRouteStore,
    private readonly database: Database,
    @Inject(PLACES_API) private readonly places: Pick<PlacesApi, 'cityTimeZone'>,
    @Inject(PLACE_PHOTOS_API) private readonly photos: Pick<PlacePhotosApi, 'photosOf'>,
  ) {}

  /**
   * What the page of `pageId` shows of `version`: its Places with the
   * photographs the base holds for them now, whenever the Route was saved,
   * and the list of those photographs (S1.11-01).
   */
  private async sharedOf(
    version: RouteVersion,
    pageId: string,
    name: string | null,
  ): Promise<SharedRoute> {
    const timeZone = (await this.places.cityTimeZone(version.request.cityId)) ?? NO_CITY_CLOCK;
    const photos = await photosOf(
      this.photos,
      version.places.map((place) => place.placeId),
    );
    return sharedRouteOf(
      { ...version, places: photographedAll(version.places, photos) },
      { pageId, name, timeZone },
      [...photos]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([placeId, photo]) => placePhotoOf(placeId, photo)),
    );
  }

  /** The Route Page of a Route of the person's collection; `planning.route-unknown` without one. */
  async address(personId: string, routeId: string): Promise<RoutePageAddress> {
    const pageId = await this.store.pageOf(this.database, personId, routeId);
    if (pageId === null) {
      throw new ApiError(
        'planning.route-unknown',
        'No Route of the collection of this person has this identifier.',
      );
    }
    return { pageId };
  }

  /** What a Route Page shows: the current version of its Route, or why it shows none. */
  async read(pageId: string): Promise<RoutePageRead> {
    const paged = await this.store.routeOfPage(this.database, pageId);
    if (paged === null) return { ok: false, code: 'planning.route-page-unknown' };
    if (paged.deletedAt !== null) return { ok: false, code: 'planning.route-page-deleted' };

    const current = currentRouteVersion(
      await this.store.lineages(this.database, paged.personId, paged.routeId),
    );
    const version =
      current === null
        ? null
        : await this.store.version(this.database, paged.personId, paged.routeId, current.versionId);
    if (version === null) return { ok: false, code: 'planning.route-page-unknown' };
    return { ok: true, route: await this.sharedOf(version, pageId, paged.name) };
  }

  /** {@link read} for the endpoint: the Route, or its code as an `ApiError`. */
  async shared(pageId: string): Promise<SharedRoute> {
    const read = await this.read(pageId);
    if (!read.ok) throw new ApiError(read.code, messages[read.code]);
    return read.route;
  }

  /**
   * A version of the Route of a page as its page showed it, for a copy
   * (`CAT-1`), with the stored request it was planned from: deleted or not —
   * the versions of a deleted Route are kept, and a copy taken before the
   * deletion may arrive after it from a device that was offline. `null` when
   * the page or the version is not known.
   */
  async sharedVersion(
    on: Queryable,
    pageId: string,
    versionId: string,
  ): Promise<{ readonly shared: SharedRoute; readonly requestId: string } | null> {
    const paged = await this.store.routeOfPage(on, pageId);
    if (paged === null) return null;
    const version = await this.store.version(on, paged.personId, paged.routeId, versionId);
    if (version === null) return null;
    return {
      shared: await this.sharedOf(version, pageId, paged.name),
      requestId: version.requestId,
    };
  }
}
