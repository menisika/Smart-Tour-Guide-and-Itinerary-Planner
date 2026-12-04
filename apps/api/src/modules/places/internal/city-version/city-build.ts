import { performance } from 'node:perf_hooks';

import { Inject, Injectable } from '@nestjs/common';
import {
  type CityNetwork,
  type CityVersionInput,
  type CityVersionManifest,
  type TravelMode,
  travelModes,
} from '@promenade/contracts';
import { readNodeCoordinates } from '@promenade/geo';
import { readGraph, readMatrix } from '@promenade/routing';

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
import { POPULARITY_API, type PopularityApi } from '../popularity/popularity.api.ts';
import { SOURCE_SNAPSHOTS, type SourceSnapshots } from '../sources/source-snapshots.ts';
import {
  type CityMeasures,
  snapMeasures,
  type SnapMeasures,
  sunHoursMeasures,
} from './city-measures.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { CityVersionRegister } from './city-version-register.ts';
import { currentFallbackRules } from './fallback-rules.ts';
import { manifestOf } from './manifest.ts';
import { assembleVersionPlaces, type LeftOutPlace, type PlaceOfBase } from './version-places.ts';

/**
 * The role of the input a city's map is cut from: the build of the world map
 * it records (S1.1-10). A city that records none is cut from the one the
 * configuration names for every city.
 */
export const MAP_INPUT_ROLE = 'map';

/** The highest popularity value a composite gives (ADR-0015, point 7). */
export const MAX_POPULARITY = 10_000;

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
  /**
   * How long each part of the build took, in the order they ran, in whole
   * milliseconds: what a build of thousands of Places spends its minutes on.
   */
  readonly phases: readonly CityBuildPhase[];
}

/** One part of a build, and how long it took. */
export interface CityBuildPhase {
  readonly phase:
    'parents' | 'hours' | 'read' | 'places' | `network ${TravelMode}` | 'map' | 'publish';
  readonly milliseconds: number;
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

  /**
   * Measures the published version of the city, for S1.2-05 (S1.1-10): how
   * far its Places stand from the streets they are joined to, per network,
   * and how many opening hours depend on sunrise or sunset. It reads and
   * changes nothing else; `cityMeasureLines` (`city-measures.ts`) writes the
   * answer as lines to print. Fails when the city has no published version.
   */
  measureCity(cityId: string): Promise<CityMeasures>;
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

/** The city has no published version to measure. */
export class NoPublishedVersionError extends Error {
  constructor(readonly cityId: string) {
    super(`The city "${cityId}" has no published version. Build it first.`);
    this.name = 'NoPublishedVersionError';
  }
}

/** The popularity composed for a Place is not a value from 0 to 10 000. */
export class PopularityOutOfRangeError extends Error {
  constructor(
    readonly placeId: string,
    readonly value: number,
  ) {
    super(
      `The popularity of the Place "${placeId}" is ${value}; a value is a whole number from 0 to ${MAX_POPULARITY}.`,
    );
    this.name = 'PopularityOutOfRangeError';
  }
}

/** A city records two inputs in one role: which of them the version is built from is not known. */
export class AmbiguousCityInputError extends Error {
  constructor(
    readonly cityId: string,
    readonly role: string,
  ) {
    super(`The city "${cityId}" records more than one input in the role "${role}".`);
    this.name = 'AmbiguousCityInputError';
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

/** What the build asks of the base of Places: a whole city at a time. */
export type CityBuildBase = Pick<
  PlacesBase,
  'findCity' | 'placesOfCity' | 'combinedAccessRulesOfCity' | 'listKinds'
>;
/** What the build asks of the register of versions. */
export type CityBuildRegister = Pick<CityVersionRegister, 'publish' | 'publishedManifest'>;
/** What the build asks of the files of a version. */
export type CityBuildBlobs = Pick<CityVersionBlobs, 'writePlaces' | 'read' | 'readPlaces'>;
/** What the build asks of popularity. */
export type CityBuildPopularity = Pick<PopularityApi, 'valuesOfCity'>;
/** What the build asks of the snapshots of Sources. */
export type CityBuildSnapshots = Pick<SourceSnapshots, 'cityInputs'>;

/** The inputs of a city as a manifest names them; fails on a role recorded twice. */
function manifestInputsOf(
  cityId: string,
  inputs: Awaited<ReturnType<SourceSnapshots['cityInputs']>>,
): CityVersionInput[] {
  const roles = new Set<string>();
  return inputs.map(({ role, snapshot }) => {
    if (roles.has(role)) throw new AmbiguousCityInputError(cityId, role);
    roles.add(role);
    return {
      role,
      sourceId: snapshot.sourceId,
      snapshotId: snapshot.snapshotId,
      sha256: snapshot.kept?.sha256 ?? null,
    };
  });
}

/** Runs the parts of a build and keeps how long each took. */
class Stopwatch {
  readonly phases: CityBuildPhase[] = [];

  async time<Result>(phase: CityBuildPhase['phase'], work: () => Promise<Result>): Promise<Result> {
    const started = performance.now();
    const result = await work();
    this.record(phase, started);
    return result;
  }

  /** Keeps a part that started at the instant `performance.now()` gave then. */
  record(phase: CityBuildPhase['phase'], started: number): void {
    this.phases.push({ phase, milliseconds: Math.round(performance.now() - started) });
  }
}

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
 * table that scores unprepared Places, the popularity values and their
 * provenance, the inputs the city records, and what the two builders make of
 * the streets and of the map. Built twice from the same of each, it is the
 * same bytes under the same identifier, and publishing it again changes
 * nothing.
 *
 * A city of thousands of Places is read in a handful of statements — its
 * Places, the Access Rules that bind them, their hours — never one per Place.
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
    @Inject(POPULARITY_API) private readonly popularity: CityBuildPopularity,
    @Inject(SOURCE_SNAPSHOTS) private readonly snapshots: CityBuildSnapshots,
  ) {}

  async buildCity(request: CityBuildRequest): Promise<CityBuildReport> {
    const city = await this.base.findCity(request.cityId);
    if (city === null) throw new UnknownCityError(request.cityId);

    const firstDay = request.firstDay ?? dayInZone(city.timeZone, request.now);
    if (dayNumberOf(firstDay) === null) throw new NotADayError(firstDay);
    const horizon: HoursHorizon = { firstDay, days: this.settings.horizonDays };

    const watch = new Stopwatch();

    // The parents are what the boundaries say now. Computing them again
    // changes nothing when they are current, so a build never rests on
    // whoever loaded the Places having remembered to.
    await watch.time('parents', () =>
      this.unitOfWork.run((tx) => this.territories.assignParents(tx, city.cityId)),
    );

    // In ascending order of Place identifier: the order of the version. The
    // Places are read after their hours, so that a Place that left the base
    // in between is noticed, and one that came into it waits for the next build.
    const resolved = await watch.time('hours', () =>
      this.hours.resolveHoursOfCity(city.cityId, horizon),
    );

    const [kinds, rejectedAsStops, inBase, access, popularity, inputs] = await watch.time(
      'read',
      () =>
        Promise.all([
          this.base.listKinds(),
          this.territories.nestedPlacesRejectedAsStops(city.cityId),
          this.base.placesOfCity(city.cityId),
          this.base.combinedAccessRulesOfCity(city.cityId),
          this.popularity.valuesOfCity(city.cityId),
          this.snapshots.cityInputs(city.cityId),
        ]),
    );
    const manifestInputs = manifestInputsOf(city.cityId, inputs);

    const placeOf = new Map(inBase.map((place) => [place.placeId, place]));
    const read: PlaceOfBase[] = resolved.map((hours) => {
      const place = placeOf.get(hours.placeId);
      if (place === undefined) throw new BaseChangedDuringBuildError(hours.placeId);

      const value = popularity?.values.get(place.placeId) ?? 0;
      if (!Number.isInteger(value) || value < 0 || value > MAX_POPULARITY) {
        throw new PopularityOutOfRangeError(place.placeId, value);
      }
      return {
        place,
        hours,
        access: access.get(place.placeId) ?? null,
        // A Place of the city the composite has no value for counts as 0.
        popularity: value,
        // And no Source knows it, as no Source knows a Place of a city with no run.
        unknownPopularity: popularity?.known.has(place.placeId) !== true,
        // The base holds no such day yet: it arrives with the change records (`S1.3-02`).
        lastCheckedOn: null,
      };
    });

    const rules = currentFallbackRules;
    const { places, leftOut, placesBlob } = await watch.time('places', async () => {
      const assembled = assembleVersionPlaces({
        kinds,
        places: read,
        rejectedAsStops: new Set(rejectedAsStops),
        rules,
      });
      return { ...assembled, placesBlob: await this.blobs.writePlaces(assembled.places) };
    });

    const built: CityNetwork[] = [];
    const unreachable: CityBuildReport['unreachable'][number][] = [];
    for (const travelMode of travelModes) {
      const started = performance.now();
      const network = await this.networks.buildNetwork({
        city,
        travelMode,
        places: places.map(({ placeId, location }) => ({ placeId, location })),
        cutOffSeconds: this.settings.walkingCutOffSeconds,
      });
      // A mode that is not built yet has no entry: only `foot` is before S4 (`NFR-37`).
      if (network.outcome === 'mode-not-built') continue;
      watch.record(`network ${travelMode}`, started);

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

    // A city that records the build of the world map it is cut from is cut
    // from that one; any other, from the one the configuration names.
    const mapInput = inputs.find((input) => input.role === MAP_INPUT_ROLE);
    const map = await watch.time('map', () =>
      mapInput === undefined
        ? this.maps.cutMap(city)
        : this.maps.cutMap(city, mapInput.snapshot.address),
    );

    const manifest = manifestOf({
      cityId: city.cityId,
      timeZone: city.timeZone,
      horizon,
      places: placesBlob,
      placeCount: places.length,
      networks: built,
      map,
      scoreVersions: [rules.id],
      inputs: manifestInputs,
      popularity: popularity?.provenance ?? null,
    });
    const outcome = await watch.time('publish', () =>
      this.unitOfWork.run((tx) => this.register.publish(tx, manifest)),
    );

    return {
      manifest,
      outcome,
      placesInBase: read.length,
      leftOut,
      unreachable,
      phases: watch.phases,
    };
  }

  async measureCity(cityId: string): Promise<CityMeasures> {
    const manifest = await this.register.publishedManifest(cityId);
    if (manifest === null) throw new NoPublishedVersionError(cityId);

    const [inVersion, inBase, access] = await Promise.all([
      this.blobs.readPlaces(manifest.places),
      this.base.placesOfCity(cityId),
      this.base.combinedAccessRulesOfCity(cityId),
    ]);
    const territories = new Set(
      inBase.filter((place) => place.boundary !== null).map((place) => place.placeId),
    );

    const snapping: SnapMeasures[] = [];
    for (const network of manifest.networks) {
      const [graphBytes, nodesBytes, matrixBytes] = await Promise.all([
        this.blobs.read(network.graph),
        this.blobs.read(network.nodes),
        this.blobs.read(network.matrix),
      ]);
      const graph = readGraph(graphBytes, network.travelMode);
      snapping.push(
        snapMeasures({
          travelMode: network.travelMode,
          placeIds: inVersion.map((place) => place.placeId),
          territories,
          graph,
          nodes: readNodeCoordinates(nodesBytes, graph.nodeCount),
          placeNode: readMatrix(matrixBytes, network.travelMode).placeNode,
        }),
      );
    }

    return {
      cityId,
      versionId: manifest.versionId,
      snapping,
      sunHours: sunHoursMeasures({
        places: inBase,
        access,
        inVersion: new Set(inVersion.map((place) => place.placeId)),
      }),
    };
  }
}
