import { Inject, Injectable } from '@nestjs/common';
import {
  type CityNetwork,
  type CityVersionManifest,
  type TravelMode,
  travelModes,
} from '@promenade/contracts';

import { UnitOfWork } from '../../../../platform/database/index.ts';
import {
  HOURS_API,
  type HoursApi,
  type HoursHorizon,
  TERRITORIES_API,
  type TerritoriesApi,
} from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import {
  CITY_MAP_CUTTER,
  CITY_NETWORK_BUILDER,
  type CityMapCutter,
  type CityNetworkBuilder,
} from '../city-build/city-build.api.ts';
import { dayNumberOf } from '../hours/civil-day.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { CityVersionRegister } from './city-version-register.ts';
import { currentFallbackRules } from './fallback-rules.ts';
import { manifestOf } from './manifest.ts';
import { assembleVersionPlaces, type LeftOutPlace, type PlaceOfBase } from './version-places.ts';

/** The numbers of a build that are neither data of the city nor part of the request. */
export interface CityBuildSettings {
  /**
   * Pairs of Places farther apart on foot than this are left out of the
   * matrix (ADR-0009, point 4), in seconds at normal pace.
   */
  readonly walkingCutOffSeconds: number;
  /** How many days the opening hours are resolved for (ADR-0029, point 2). */
  readonly horizonDays: number;
}
export const CITY_BUILD_SETTINGS = Symbol('CityBuildSettings');

/**
 * Starting values: two weeks, as ADR-0029 decides; and three quarters of an
 * hour, which is the three kilometres the matrix of research report 06 was
 * measured with, walked unhurriedly.
 */
export const defaultCityBuildSettings: CityBuildSettings = {
  walkingCutOffSeconds: 45 * 60,
  horizonDays: 14,
};

export interface CityBuildRequest {
  readonly cityId: string;
  /**
   * The first day of the horizon, `YYYY-MM-DD`, as the calendar of the city
   * counts it. Left out, it is the day `now` falls on in the city.
   */
  readonly firstDay?: string;
  /** The instant of the build. It is read for nothing but the first day, when that is left out. */
  readonly now: Date;
}

/** What a build did, for whoever started it to print. */
export interface CityBuildReport {
  readonly manifest: CityVersionManifest;
  /** `already-published` when the build gave the version that was published already. */
  readonly outcome: 'published' | 'already-published';
  /** How many Places the base holds for the city, in the version or not. */
  readonly placesInBase: number;
  /** The Places of the base the version does not hold, each with its reason. */
  readonly leftOut: readonly LeftOutPlace[];
  /**
   * Per network, the Places that reach no other Place within the cut-off:
   * listed, never dropped in silence.
   */
  readonly unreachable: readonly {
    readonly travelMode: TravelMode;
    readonly placeIds: readonly string[];
  }[];
}

/**
 * The build of a city version, as code outside the module asks for it: the
 * job `city-build`, and whatever loads a town and wants it published.
 */
export interface CityBuildApi {
  /**
   * Builds the version of the city from what the base holds now and makes it
   * the published one. Fails when the base holds no such city, and publishes
   * nothing then.
   */
  buildCity(request: CityBuildRequest): Promise<CityBuildReport>;
}
export const CITY_BUILD_API = Symbol('CityBuildApi');

/** The base holds no city with this identifier. */
export class UnknownCityError extends Error {
  constructor(readonly cityId: string) {
    super(`The base holds no city "${cityId}".`);
    this.name = 'UnknownCityError';
  }
}

/** The first day of a horizon is not a day of a calendar. */
export class NotADayError extends Error {
  constructor(readonly day: string) {
    super(`"${day}" is not a day written YYYY-MM-DD.`);
    this.name = 'NotADayError';
  }
}

/** No Travel Mode has a network: a version has at least one. */
export class NoNetworkBuiltError extends Error {
  constructor(readonly cityId: string) {
    super(`No network was built for "${cityId}": every Travel Mode answered that it is not built.`);
    this.name = 'NoNetworkBuiltError';
  }
}

/** A Place the hours were resolved for is gone from the base before it was read. */
export class BaseChangedDuringBuildError extends Error {
  constructor(readonly placeId: string) {
    super(`The Place "${placeId}" left the base while its city was built. Build the city again.`);
    this.name = 'BaseChangedDuringBuildError';
  }
}

/** The day the instant falls on in the zone, `YYYY-MM-DD`, whatever the zone of the process. */
export function dayInZone(timeZone: string, instant: Date): string {
  const shown: Record<string, string> = {};
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  for (const part of format.formatToParts(instant)) shown[part.type] = part.value;

  return `${(shown['year'] ?? '').padStart(4, '0')}-${shown['month'] ?? ''}-${shown['day'] ?? ''}`;
}

/** What the build asks of the base of Places. */
export type CityBuildBase = Pick<PlacesBase, 'findCity' | 'findPlace' | 'listKinds'>;
/** What the build asks of the register of versions. */
export type CityBuildRegister = Pick<CityVersionRegister, 'publish'>;
/** What the build asks of the files of a version. */
export type CityBuildBlobs = Pick<CityVersionBlobs, 'writePlaces'>;

/**
 * Builds and publishes the version of one city (ADR-0009, point 9; ADR-0010,
 * point 4): the tree of Territories, the hours of every Place over the
 * horizon, the routable Places with their scores, the network of each Travel
 * Mode that is built, the base map — and a manifest that names them all.
 *
 * It knows no city: everything that tells one from another — its boundary
 * and margin, its time zone and calendar, its Places — is read from the base
 * by the identifier it is handed (`PLC-8`, `NFR-21`). A city whose data is in
 * the base is built with no change of code.
 *
 * The version is a function of the base, the horizon, the settings, the
 * table that scores unprepared Places, and what the two builders make of the
 * streets and of the map. Built twice from the same of each, it is the same
 * bytes under the same identifier, and publishing it again changes nothing.
 */
@Injectable()
export class CityBuild implements CityBuildApi {
  constructor(
    @Inject(PlacesBase) private readonly base: CityBuildBase,
    @Inject(TERRITORIES_API) private readonly territories: TerritoriesApi,
    @Inject(HOURS_API) private readonly hours: HoursApi,
    @Inject(UnitOfWork) private readonly unitOfWork: Pick<UnitOfWork, 'run'>,
    @Inject(CityVersionRegister) private readonly register: CityBuildRegister,
    @Inject(CityVersionBlobs) private readonly blobs: CityBuildBlobs,
    @Inject(CITY_NETWORK_BUILDER) private readonly networks: CityNetworkBuilder,
    @Inject(CITY_MAP_CUTTER) private readonly maps: CityMapCutter,
    @Inject(CITY_BUILD_SETTINGS) private readonly settings: CityBuildSettings,
  ) {}

  async buildCity(request: CityBuildRequest): Promise<CityBuildReport> {
    const city = await this.base.findCity(request.cityId);
    if (city === null) throw new UnknownCityError(request.cityId);

    const firstDay = request.firstDay ?? dayInZone(city.timeZone, request.now);
    if (dayNumberOf(firstDay) === null) throw new NotADayError(firstDay);
    const horizon: HoursHorizon = { firstDay, days: this.settings.horizonDays };

    // The parents are what the boundaries say now. Computing them again
    // changes nothing when they are current, so a build never rests on
    // whoever loaded the Places having remembered to.
    await this.unitOfWork.run((tx) => this.territories.assignParents(tx, city.cityId));

    const kinds = await this.base.listKinds();
    const rejectedAsStops = new Set(
      await this.territories.nestedPlacesRejectedAsStops(city.cityId),
    );

    // In ascending order of Place identifier: the order of the version.
    const resolved = await this.hours.resolveHoursOfCity(city.cityId, horizon);
    const read: PlaceOfBase[] = [];
    for (const hours of resolved) {
      const place = await this.base.findPlace(hours.placeId);
      if (place === null) throw new BaseChangedDuringBuildError(hours.placeId);

      read.push({
        place,
        hours,
        access: await this.territories.combinedAccessRules(place.placeId),
        // The base holds neither yet: the popularity value arrives with the
        // page views of a Place's articles (`S1.3-03`), and the day a Place
        // was last checked with the change records (`S1.3-02`).
        popularity: 0,
        lastCheckedOn: null,
      });
    }

    const rules = currentFallbackRules;
    const { places, leftOut } = assembleVersionPlaces({
      kinds,
      places: read,
      rejectedAsStops,
      rules,
    });
    const placesBlob = await this.blobs.writePlaces(places);

    const built: CityNetwork[] = [];
    const unreachable: CityBuildReport['unreachable'][number][] = [];
    for (const travelMode of travelModes) {
      const network = await this.networks.buildNetwork({
        city,
        travelMode,
        places: places.map(({ placeId, location }) => ({ placeId, location })),
        cutOffSeconds: this.settings.walkingCutOffSeconds,
      });
      // A mode that is not built yet has no entry: only `foot` is before S4 (`NFR-37`).
      if (network.outcome === 'mode-not-built') continue;

      built.push({
        travelMode,
        graph: network.graph,
        nodes: network.nodes,
        matrix: network.matrix,
        cutOffSeconds: this.settings.walkingCutOffSeconds,
      });
      if (network.unreachablePlaceIds.length > 0) {
        unreachable.push({ travelMode, placeIds: [...network.unreachablePlaceIds] });
      }
    }
    if (built.length === 0) throw new NoNetworkBuiltError(city.cityId);

    const map = await this.maps.cutMap(city);

    const manifest = manifestOf({
      cityId: city.cityId,
      timeZone: city.timeZone,
      horizon,
      places: placesBlob,
      placeCount: places.length,
      networks: built,
      map,
      scoreVersions: [rules.id],
    });
    const outcome = await this.unitOfWork.run((tx) => this.register.publish(tx, manifest));

    return { manifest, outcome, placesInBase: read.length, leftOut, unreachable };
  }
}
