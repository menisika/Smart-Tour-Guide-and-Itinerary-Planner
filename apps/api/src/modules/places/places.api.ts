/**
 * The public interface of the places module.
 *
 * The module owns the base of Places — regions, cities, areas, the kinds of
 * Place, and the Place with its names, themes, Access Rules, parking points
 * and Entrances (specification §3.2; ADR-0030, ADR-0031) — in the Postgres
 * schema `places`. The shapes it stores and offers are those of
 * `packages/contracts`, named again below so that another module takes them
 * from here. A city, a kind, a theme and a language are identifiers in all of
 * them: which exist is data (`PLC-8`, `NFR-21`, `NFR-26`), and a Travel Mode
 * is one of three values wherever a field depends on it (`NFR-37`).
 *
 * `PlacesApi` is what planning reads: the published version of a city
 * (ADR-0010, point 4). The parts of the base stand behind interfaces of their
 * own, below.
 */
import type { z } from 'zod';

import type {
  AccessRules,
  AttributeValue,
  ChangeRecord,
  CityVersionManifest,
  CityVersionPlace,
  ConsoleChange,
  ConsoleChanges,
  ConsoleChangesQuery,
  ConsoleCheckRuns,
  ConsoleErrorCode,
  ConsoleFreshnessCheck,
  ConsoleFreshnessChecks,
  ConsoleHeldRun,
  ConsoleHistory,
  ConsoleHours,
  ConsolePlace,
  ConsolePlaces,
  ConsolePlacesQuery,
  ConsoleSources,
  ConsoleWebsites,
  CuratorEdit,
  GeoPoint,
  HeldRun,
  HoursConfidence,
  Photo,
  PlaceHistory,
  PlaceName,
  PlaceRef,
  Price,
  ProposedChange,
  SourceRecordRef,
  TravelMode,
} from '@promenade/contracts';

import type { Transaction } from '../../platform/database/index.ts';
import type { JobLaunch } from '../../ports/job-launcher/index.ts';
import type { Seed } from './internal/seed-format.ts';

export type {
  AccessRules,
  Area,
  Boundary,
  City,
  Entrance,
  GeoPoint,
  HoursConfidence,
  ParkingPoint,
  Place,
  PlaceExperience,
  PlaceKind,
  PlaceKindRole,
  PlaceName,
  PlaceNameOrigin,
  PlaceStatus,
  PlaceThemeScore,
  Price,
  Region,
  TravelMode,
} from '@promenade/contracts';

// ── Territories, Access Rules down the tree, opening hours (S1.1-02) ────────
//
// Three parts of the module, each behind an interface of its own, so that one
// can be built and tested against a double of another. They are bound in
// `internal/places.module.ts`; `Transaction` is the unit of work the caller
// opened (`platform/database`).

/** One level of the tree that binds a Place: the Place itself, or a Territory above it. */
export interface AccessLevel {
  readonly placeId: string;
  /** The level's own Access Rules, or `null` when it states none. */
  readonly rules: AccessRules | null;
}

/**
 * The Access Rules that bind a Place (`PLC-3`): its own, combined with those
 * of every Territory above it. Hours are not combined here — they stay as
 * each level writes them, for the hours part to resolve and intersect.
 */
export interface CombinedAccessRules {
  readonly placeId: string;
  /** The Place first, then each Territory above it, the nearest first. */
  readonly levels: readonly AccessLevel[];
  /**
   * What a visit costs: the known prices of every level added up, one total
   * per currency. Empty when no level has a known price.
   */
  readonly prices: readonly Price[];
  /** False when at least one level has a price that is not known: the total is then a floor. */
  readonly pricesComplete: boolean;
  /** True when any level needs a ticket; `null` when none is known to and at least one is unknown. */
  readonly ticketRequired: boolean | null;
}

/** The tree of Territories: who contains whom, and what that means for access. */
export interface TerritoriesApi {
  /**
   * Gives every Place of the city its parent: the smallest Territory that
   * contains it, ties broken by Place identifier (specification §3.2, §4.3).
   * Returns how many Places changed their parent. Running it twice changes
   * nothing the second time.
   */
  assignParents(tx: Transaction, cityId: string): Promise<number>;
  /**
   * The Territories of the city with no known Entrance: treated as open on all
   * sides, and flagged for the Curator (§4.3, edge cases). In ascending order
   * of Place identifier.
   */
  territoriesWithoutEntrance(cityId: string): Promise<readonly string[]>;
  /** The combined Access Rules of a Place, or `null` when the base holds no such Place. */
  combinedAccessRules(placeId: string): Promise<CombinedAccessRules | null>;
  /**
   * The nested Places of the city that are not stops of a Route: those marked
   * manual, which positioning cannot be relied on to find (specification
   * §3.2). They stay in the base as they are. In ascending order of Place
   * identifier.
   */
  nestedPlacesRejectedAsStops(cityId: string): Promise<readonly string[]>;
}
export const TERRITORIES_API = Symbol('TerritoriesApi');

/** A day of a holiday calendar (ADR-0029, point 1). */
export interface HolidayCalendarDay {
  /** A date of the calendar, `YYYY-MM-DD`. */
  readonly day: string;
  /** A public holiday, or a day that would be off and is worked instead. */
  readonly kind: 'holiday' | 'working-day';
}

/** A span of days that hours are resolved for, in the time zone of the city. */
export interface HoursHorizon {
  /** The first day, `YYYY-MM-DD`, as the city's calendar counts it. */
  readonly firstDay: string;
  /** How many days from it; two weeks is the horizon of a city version (ADR-0029, point 2). */
  readonly days: number;
}

/** A half-open span of instants, in whole seconds since the Unix epoch. */
export interface ResolvedInterval {
  readonly opensAt: number;
  readonly closesAt: number;
}

/**
 * The opening hours of one Place over a horizon (ADR-0029, point 2).
 *
 * `confidence` is that of the Place's own hours: `unknown` when it states
 * none or the parser cannot read them — never guessed. `intervals` is when
 * the Place and every Territory above it with known hours are all open, in
 * ascending order and merged; `null` when no level has known hours, so
 * nothing is known to bound a visit. A Place with unknown hours inside a
 * Territory with known ones therefore has `unknown` and intervals: what is
 * known of the Territory still binds it.
 */
export interface ResolvedHours {
  readonly placeId: string;
  readonly confidence: HoursConfidence;
  readonly intervals: readonly ResolvedInterval[] | null;
  /**
   * True when the hours raise the warning of `RTE-13`: unknown, at a Place
   * that is visited inside (ADR-0029, point 8).
   */
  readonly warnsOfUnknownHours: boolean;
}

/** A city's calendar, and its Places' hours as absolute intervals. */
export interface HoursApi {
  /** Replaces the days of a holiday calendar the base already knows. */
  putHolidayCalendarDays(
    tx: Transaction,
    holidayCalendarId: string,
    days: readonly HolidayCalendarDay[],
  ): Promise<void>;
  /** The days of a calendar, in ascending order. */
  holidayCalendarDays(holidayCalendarId: string): Promise<readonly HolidayCalendarDay[]>;
  /**
   * The hours of every Place of the city over the horizon, in the city's time
   * zone and calendar whatever the zone of the process, in ascending order of
   * Place identifier.
   */
  resolveHoursOfCity(cityId: string, horizon: HoursHorizon): Promise<readonly ResolvedHours[]>;
  /** The same for one Place; `null` when the base holds no such Place. */
  resolveHours(placeId: string, horizon: HoursHorizon): Promise<ResolvedHours | null>;
  /**
   * The hours of one Place as they would resolve with other hours of its own —
   * `null` for none — and the Territories above it as they are: the preview a
   * Curator sees before an edit is saved (`CUR-5`). `null` when the base holds
   * no such Place.
   */
  resolveHoursWith(
    placeId: string,
    horizon: HoursHorizon,
    own: Pick<AccessRules, 'openingHours' | 'hoursConfidence'> | null,
  ): Promise<ResolvedHours | null>;
}
export const HOURS_API = Symbol('HoursApi');

/** What loading a seed wrote. */
export interface SeedSummary {
  readonly cityId: string;
  readonly places: number;
  readonly territories: number;
  readonly entrances: number;
  /** The identifier the base issued for each key of the seed. */
  readonly placeIds: Readonly<Record<string, string>>;
}

/** Loads a town from a seed: files of data, in the format of `internal/seed-format.ts`. */
/**
 * A seed to load: the folder of its files — the fixed town beside the code —
 * or a seed already read, with a name for messages: the one document the job
 * `city-from-extract` keeps in the private bucket (S1.1-10).
 */
export type SeedSource = string | { readonly seed: Seed; readonly origin: string };

export interface SeedApi {
  /**
   * Writes the seed into the base, in the given unit of work. It is refused
   * when the base already holds the city of the seed: a seed is loaded into
   * an empty place, never merged.
   */
  loadSeed(tx: Transaction, source: SeedSource): Promise<SeedSummary>;
  /**
   * Loads the seed unless the base already holds its city, and says which
   * city that is. A city that is there keeps its Places as they are: a seed
   * is never merged. It only takes from the seed the names of the city and
   * of its areas it lacks, in a language it has none in. This is what a job
   * that may run twice calls.
   */
  ensureSeedLoaded(
    tx: Transaction,
    source: SeedSource,
  ): Promise<{ readonly cityId: string; readonly loaded: boolean }>;
  /**
   * Loads what a seed says of its city and nothing of its Places: the
   * regions, the calendar, the city and its areas with their names — the
   * frame a gathering puts the Places in (S1.3-04). A city the base holds
   * already is left as it is, as {@link ensureSeedLoaded} leaves it.
   */
  ensureFrameLoaded(
    tx: Transaction,
    source: SeedSource,
  ): Promise<{ readonly cityId: string; readonly loaded: boolean }>;
}
export const SEED_API = Symbol('SeedApi');

export const PLACES_API = Symbol('PlacesApi');

// ── Change records, history and undo (S1.3-04) ───────────────────────────────

/** A Curator, as a change record names whoever decided; `null` for a decision written on one's behalf. */
export interface CuratorRef {
  readonly curatorId: string | null;
  /** A note the Curator adds to an edit (ADR-0031, point 3). */
  readonly note?: string | null;
}

/**
 * Every change to the data of a Place after its first gathering is a change
 * record (`PLC-12`, `PLC-13`; ADR-0031, points 1–7). This is what other code
 * — the console of S1.3-05 and S1.3-08, Preparation of S1.4-05 — reads and
 * decides through; the gathering writes through the same records.
 *
 * Each call that writes runs in a unit of work of its own.
 */
export interface PlaceChangesApi {
  /** The history of a Place: its records in the order they were written; `null` when there is no such Place. */
  history(placeId: string): Promise<PlaceHistory | null>;
  /** The open Proposed Changes, of one Place or of all, oldest first, each with the current value beside it. */
  proposedChanges(query?: { readonly placeId?: string }): Promise<readonly ProposedChange[]>;
  /** A Curator's edit (`CUR-5`): a record accepted as it is made. */
  recordCuratorEdit(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<ChangeRecord>;
  /** Accepts a Proposed Change. */
  acceptProposedChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord>;
  /** Rejects a Proposed Change; its origin does not propose the value again until it says another. */
  rejectProposedChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord>;
  /** Accepts a Proposed Change with another value: the Curator's record, accepted. */
  editAndAcceptProposedChange(
    recordId: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<ChangeRecord>;
  /**
   * Undoes a change of an attribute or of status: a new record restoring the
   * value before it. Throws `UndoRefusedError` when a later record changed
   * the same attribute.
   */
  undoChange(recordId: string, curator: CuratorRef): Promise<ChangeRecord>;
  /**
   * The names of a Place, one per language, each with its mark: from a
   * Source, transliterated, generated or set by a Curator (`I18N-2`;
   * ADR-0030, point 19); `null` when there is no such Place.
   */
  namesOfPlace(placeId: string): Promise<readonly PlaceName[] | null>;
  /**
   * A name Preparation proposes in a language no Source names the Place in
   * (ADR-0012, point 12): applied and marked as generated over a
   * transliteration or no name; never over a Source's or a Curator's.
   */
  proposeGeneratedName(
    placeId: string,
    locale: string,
    name: string,
    dossierVersion: string | null,
  ): Promise<'applied' | 'kept'>;
  /** What an identifier stands for now: itself, the Place it was merged into, or `null`. */
  resolvePlaceId(placeId: string): Promise<string | null>;
}
export const PLACE_CHANGES_API = Symbol('PlaceChangesApi');

/**
 * What refers to a Place from outside the module and so protects it from a
 * job (ADR-0030, point 2): a saved Route version, a copy or a Route Page,
 * which the planning module answers for; a Visit, which the outings module
 * will (S1.6-03). A Dossier is the module's own (S1.4-03).
 */
export interface PlaceReferrers {
  /** Of these Places, those something outside the module refers to. */
  referredPlaces(placeIds: readonly string[]): Promise<ReadonlySet<string>>;
}

// ── The Curator's work on Places (S1.3-05) ──────────────────────────────────

/**
 * A Curator's operation that the base refuses, with the code of the console
 * it is answered with: a Place or a record that is not there, a Place merged
 * into another, an edit that does not fit, an undo, a merge or a split that
 * cannot be done. The message says why, for developers; the console chooses
 * its words by the code.
 */
export class CuratorRefusalError extends Error {
  constructor(
    readonly code: ConsoleErrorCode,
    message: string,
    /** For an undo refused because the attribute changed since: the later record. */
    readonly later: { readonly recordId: string; readonly at: string } | null = null,
  ) {
    super(message);
    this.name = 'CuratorRefusalError';
  }
}

/**
 * Moves the Dossier of a Place to another: the knowledge module's, handed in
 * by the caller, so that the places module imports no module that will one
 * day import it.
 */
export interface DossierRelinker {
  relinkDossier(tx: Transaction, fromPlaceId: string, toPlaceId: string): Promise<boolean>;
}

/** What a merge, a split or a move wrote, and the Places it left. */
export interface CuratorOutcome {
  /** The change records written, in the order they were written. */
  readonly records: readonly ChangeRecord[];
}

export interface SplitOutcome extends CuratorOutcome {
  /** The Place split off: the one merged in before, given back, or a new one. */
  readonly splitPlaceId: string;
  readonly restored: boolean;
}

export interface MoveOutcome extends CuratorOutcome {
  readonly dossierRelinked: boolean;
}

/**
 * The Curator's operations on Places (`CUR-5`, `CUR-6`, `PLC-6`, `PLC-11`,
 * `PLC-12`; ADR-0030, points 2 and 3; ADR-0031, points 2 and 5), and what
 * the console reads of the base to do them. Every operation is change
 * records in the caller's unit of work — the console writes its entry of the
 * audit log in the same one — and refuses with a {@link CuratorRefusalError}.
 *
 * A Curator's value is a record accepted as it is made and outranks every
 * Source: a run of the gathering proposes a different value to the Curator
 * and never applies it (`decideOffer` of `changes/change-records.ts`).
 */
export interface CuratorApi {
  /** Edits attributes of a Place together: one accepted record each. */
  edit(
    tx: Transaction,
    placeId: string,
    edits: readonly CuratorEdit[],
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /** Hides a Place from every city version, or gives it back (`CUR-5`). */
  hide(
    tx: Transaction,
    placeId: string,
    hidden: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /** Selects a Venue for Routes or takes the selection back; only a Venue is selected (`PLC-6`). */
  selectVenue(
    tx: Transaction,
    placeId: string,
    selected: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /** Adds a Place to its city's list of Key Places, or takes it off (ADR-0030, point 20). */
  setKeyPlace(
    tx: Transaction,
    placeId: string,
    key: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /**
   * Merges a duplicate into a Place (`PLC-11`): the duplicate keeps its row
   * with a marker, so that its identifier resolves to the Place, its records
   * of Sources and its Dossier come along, and the attributes named are taken
   * from it. Reversed by {@link split}.
   */
  merge(
    tx: Transaction,
    placeId: string,
    mergedPlaceId: string,
    take: readonly string[],
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<CuratorOutcome>;
  /**
   * Splits records of Sources off a Place (`PLC-11`): a Place that brought
   * exactly those records when it was merged in is given back with its
   * identifier; otherwise a new Place is made, as the Place stands, for the
   * Curator to correct. The Dossier goes along when asked.
   */
  split(
    tx: Transaction,
    placeId: string,
    links: readonly SourceRecordRef[],
    moveDossier: boolean,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<SplitOutcome>;
  /** The Place moved (§4.3): it is closed for good, and its Dossier re-linked to the Place it is now. */
  move(
    tx: Transaction,
    placeId: string,
    toPlaceId: string,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<MoveOutcome>;
  /** Undoes a change (ADR-0031, point 5): a new record restoring the value before it. */
  undo(tx: Transaction, recordId: string, curator: CuratorRef): Promise<readonly ChangeRecord[]>;

  /** A Place with every attribute traced to its record; `null` when there is none. */
  place(placeId: string, referrers: PlaceReferrers): Promise<ConsolePlace | null>;
  /** The Places of a city as the console's list finds them; `null` for a city the base does not hold. */
  places(cityId: string, query: ConsolePlacesQuery): Promise<ConsolePlaces | null>;
  /** The history of a Place with what can be undone; `null` when there is no such Place. */
  history(placeId: string): Promise<ConsoleHistory | null>;
  /** The hours of a Place over two weeks, with other hours of its own when given; `null` when there is no such Place. */
  hours(
    placeId: string,
    query: { readonly openingHours?: string; readonly firstDay?: string },
    now: Date,
  ): Promise<ConsoleHours | null>;
  /** The Place a record is of; `null` when there is no such record. */
  placeOfRecord(recordId: string): Promise<string | null>;
}
export const CURATOR_API = Symbol('CuratorApi');

/** What seeding a city's list of Key Places did. */
export interface KeyPlacesReport {
  readonly cityId: string;
  /** How many Places are on the list now, by how they got on it. */
  readonly onList: { readonly views: number; readonly heritage: number; readonly curator: number };
  /** Records the rule wrote this time: Places put on the list or taken off it. */
  readonly changed: number;
  /** Places a Curator decided, which the rule left as they are. */
  readonly keptForCurator: number;
}

/**
 * The list of Key Places of a city (ADR-0030, points 17 and 20; the
 * glossary), seeded from how often the Places' articles are read and from
 * their heritage category, as the last run of popularity read them. A
 * Curator's addition or removal is never undone by the rule. The jobs that
 * compose a city's popularity seed it after they do.
 */
export interface KeyPlacesApi {
  seedKeyPlaces(cityId: string): Promise<KeyPlacesReport>;
}
export const KEY_PLACES_API = Symbol('KeyPlacesApi');

/** Identifies one immutable, published version of a city's data (ADR-0010, point 4). */
export interface CityVersionRef {
  readonly cityId: string;
  readonly versionId: string;
}

/**
 * A published version of a city, read: its manifest, its Places in the order
 * that numbers them in the matrix, and the bytes of the network of one Travel
 * Mode, as `packages/routing` reads them.
 */
export interface PublishedCity {
  readonly manifest: CityVersionManifest;
  readonly places: readonly CityVersionPlace[];
  /** A `PGR` file. */
  readonly graph: Uint8Array;
  /** A `PGN` file: where the nodes of the graph are. */
  readonly nodes: Uint8Array;
  /** A `PMX` file. */
  readonly matrix: Uint8Array;
}

export interface PlacesApi {
  /** The version of the city that planning must read, or `null` if none is published. */
  publishedCityVersion(cityId: string): Promise<CityVersionRef | null>;
  /**
   * The published version of the city with the network of the Travel Mode, or
   * `null` when the city has no published version or the version has no
   * network for that mode.
   */
  publishedCity(cityId: string, travelMode: TravelMode): Promise<PublishedCity | null>;
  /**
   * One version of the city, published now or earlier, with the network of
   * the Travel Mode (S1.3-07): what a Route saved or copied on an earlier
   * version is edited on. Its files are fetched once and kept by version.
   * `null` when the base holds no such version, when retention removed it,
   * or when it has no network for that mode.
   */
  cityVersion(
    cityId: string,
    versionId: string,
    travelMode: TravelMode,
  ): Promise<PublishedCity | null>;
  /**
   * The time zone of the city's clock, as its published version names it
   * (`RTE-1`): a Route Page tells its times by it. `null` when the city has
   * no published version.
   */
  cityTimeZone(cityId: string): Promise<string | null>;
}

// ── Freshness Checks, the daily refresh and the versions kept (S1.3-07) ─────

/**
 * A Freshness Check (ADR-0031, point 15): a row of a table — what, how
 * often, last run, next run, on or off — that the hourly tick launches as
 * the job `freshness-check <check>` when it is due.
 */
export interface FreshnessCheck {
  /** What is checked: `map`, `wikidata`, `popularity`, `website`. */
  readonly checkId: string;
  readonly everyDays: number;
  readonly enabled: boolean;
  readonly nextRunAt: Date;
  readonly lastLaunchedAt: Date | null;
  readonly lastLaunchId: string | null;
  readonly lastRunAt: Date | null;
  readonly lastOutcome: 'succeeded' | 'failed' | 'launch-failed' | null;
  readonly lastFailure: string | null;
}

/** What one run of a Freshness Check did. */
export interface FreshnessRunReport {
  readonly checkId: string;
  readonly outcome: 'succeeded' | 'failed';
  /** One line per country or city it read, for whoever started it to print. */
  readonly lines: readonly string[];
  /** Why it failed: a Source that did not answer, whose last snapshot stays in force (`NFR-11`). */
  readonly failures: readonly string[];
}

/**
 * The Freshness Checks of the base (ADR-0031, points 7, 8, 10, 11, 15, 16;
 * ADR-0011, point 6): the map and Wikidata re-read and compared with the
 * snapshot in force by what their records say, what they find written as
 * change records — applied or proposed to a Curator by the routing table —
 * or confirmations; the Sources of popularity composed again. The hourly
 * tick launches each when its row is due; the console's switch (S1.3-08)
 * starts one by hand through {@link startByHand}.
 */
export interface FreshnessChecksApi {
  /** The table of checks, by identifier. */
  checks(): Promise<readonly FreshnessCheck[]>;
  /**
   * Runs one check to its end, as its job does: what it read, what it wrote
   * and what failed are on the lines of the ledger and on its row. A Source
   * that does not answer changes nothing in the base and leaves its last
   * snapshot in force (`NFR-11`).
   */
  run(checkId: string, referrers: PlaceReferrers, now: Date): Promise<FreshnessRunReport>;
  /**
   * Launches a check's job now, through the `JobLauncher` port: a Curator's
   * start by hand. Two starts of one check within a minute launch one job.
   */
  startByHand(checkId: string, now: Date): Promise<JobLaunch>;
}
export const FRESHNESS_CHECKS_API = Symbol('FreshnessChecksApi');

/** A check that is not one of the table. */
export class UnknownFreshnessCheckError extends Error {
  constructor(readonly checkId: string) {
    super(
      `No Freshness Check "${checkId}": the table holds map, wikidata, popularity and website.`,
    );
    this.name = 'UnknownFreshnessCheckError';
  }
}

/**
 * Which versions of a city something outside the module refers to (S1.3-07):
 * a saved Route version, a copy, an edit computed and kept for a device, the
 * stored request of a Route Page. The planning module answers it; the job of
 * the daily refresh hands its answer to the retention of versions, so that
 * neither module imports the other here.
 */
export interface CityVersionReferrers {
  /** The identifiers of the versions of the city that something refers to. */
  referredVersions(cityId: string): Promise<ReadonlySet<string>>;
}

/** What a daily refresh of one city did. */
export interface CityRefreshReport {
  readonly cityId: string;
  /**
   * `unchanged` — nothing the planner reads differs from the version in
   * force, which stays published; `published` — a new version was published;
   * `first` — the city had no version, and its first was published.
   */
  readonly outcome: 'unchanged' | 'published' | 'first';
  /** The version in force after the refresh. */
  readonly versionId: string;
  /** Why a new version was published: what differs from the version it follows. */
  readonly reasons: readonly string[];
  /** The parts of the version it follows that the new version reuses, by part: `network foot`, `map`. */
  readonly reused: readonly string[];
  /** The versions the retention removed, and the files it took out of the buckets. */
  readonly removedVersions: readonly string[];
  readonly removedBlobs: number;
}

/**
 * The daily refresh of the cities (ADR-0029, points 2 and 7; ADR-0031,
 * point 9): once a day the horizon of each published city is resolved
 * again, and a new version is published only when something the planner
 * reads has changed — so a closure applied reaches Routes within a day. A
 * version is built with the map, the graph and the matrix of the one it
 * follows wherever their inputs are unchanged. Afterwards the versions that
 * nothing refers to and that are not published are removed.
 */
export interface CityRefreshApi {
  /** Refreshes every city with a published version, or the one named. */
  refresh(request: {
    readonly cityId?: string;
    readonly now: Date;
    readonly referrers: CityVersionReferrers;
  }): Promise<readonly CityRefreshReport[]>;
}
export const CITY_REFRESH_API = Symbol('CityRefreshApi');

// ── Photographs and the demo area (S1.11-01) ─────────────────────────────────

/** What one reading of photographs did (`PlacePhotosApi.readPhotos`). */
export interface PhotoReadingReport {
  readonly cityId: string;
  /** The Wikidata items asked for that name no Place of the city. */
  readonly unknownItems: readonly string[];
  /** The Places read, with an item each, and of those the ones read before, left alone. */
  readonly asked: number;
  readonly alreadyRead: number;
  readonly kept: number;
  readonly noImage: number;
  /** Files not kept because their licence does not allow reuse, by the licence stated. */
  readonly refused: Readonly<Record<string, number>>;
  readonly noAuthor: number;
  /** Places not read in this run, with why; the next run reads them. */
  readonly failed: readonly string[];
  /** Why the run ended before its last Place — a Source that did not answer — or `null`. */
  readonly stopped: string | null;
  /** Requests sent, throttled and failed, by Source. */
  readonly requests: Readonly<
    Record<string, { readonly sent: number; readonly throttled: number; readonly failed: number }>
  >;
}

/**
 * The photographs of Places (`KNW-17`, `NFR-19`; ADR-0011, point 4): the file
 * of Wikimedia Commons a Place's Wikidata item names as its image, kept at
 * two widths in the public bucket with its author, licence and file page —
 * only where the licence allows reuse.
 */
export interface PlacePhotosApi {
  /** The photograph of each of these Places that has one, by its identifier. */
  photosOf(placeIds: readonly string[]): Promise<ReadonlyMap<string, Photo>>;
  /**
   * Reads the photographs of the Places of a city that have a Wikidata item —
   * those of `items` only, or every one — and keeps those whose licence
   * allows reuse. A Place read before is not read again. `recordings` names
   * the answers the doubles of the Sources serve, `null` for the Sources.
   */
  readPhotos(request: {
    readonly cityId: string;
    readonly items: readonly string[] | null;
    readonly recordings: string | null;
    readonly now: Date;
  }): Promise<PhotoReadingReport>;
}
export const PLACE_PHOTOS_API = Symbol('PlacePhotosApi');

/** What a screen shows of a Place besides what the guide knows of it: its kind, names and photograph. */
export interface PlaceCard {
  readonly placeId: string;
  readonly cityId: string;
  readonly kindId: string;
  readonly names: readonly { readonly locale: string; readonly name: string }[];
  readonly photo: Photo | null;
  /** Its Wikidata item, where it has one. */
  readonly item: string | null;
}

/** The requests sent to one Source by a reading, as the ledger counts them. */
export interface SourceRequestTally {
  readonly sent: number;
  readonly throttled: number;
  readonly failed: number;
}

/**
 * Wikimedia's wikis read through the client of every Source (ADR-0030,
 * point 6; ADR-0011, point 11): it names the client, keeps the stated limit
 * of Wikimedia and obeys "retry after". A Source that cannot be read fails
 * the request with an error whose name is `SourceUnavailableError`.
 */
export interface WikimediaReading {
  /** One request to the Action API of a wiki (`https://<host>/w/api.php`), its answer held to `schema`. */
  action<Answer>(
    sourceId: 'wikidata' | 'wikipedia',
    host: string,
    parameters: Readonly<Record<string, string>>,
    schema: z.ZodType<Answer>,
  ): Promise<Answer>;
  /** The requests sent so far, by Source. */
  requests(): Readonly<Record<string, SourceRequestTally>>;
}

/**
 * What the knowledge module reads of the base of Places to prepare and show
 * what the guide knows (S1.11-01): a Place's card, the Places of a city
 * with a Wikidata item, and a reading of Wikimedia's wikis.
 */
export interface PlaceCardsApi {
  /** The card of a Place a person may see, or `null` for one that is hidden, merged, removed or unknown. */
  placeCard(placeId: string): Promise<PlaceCard | null>;
  /** The Places of a city with a Wikidata item — those of `items` only, or every one. */
  placesWithItems(
    cityId: string,
    items: readonly string[] | null,
  ): Promise<readonly { readonly placeId: string; readonly item: string }[]>;
  /** A reading of Wikimedia over the network, or over the answers `recordings` names. */
  wikimedia(recordings: string | null): Promise<WikimediaReading>;
}
export const PLACE_CARDS_API = Symbol('PlaceCardsApi');

/**
 * A demo area (`apps/api/data/demo-areas/<name>.json`): a part of a city drawn
 * as data, with the Key Places it shows, chosen by popularity, each named by
 * its Wikidata item. What the show prepares (S1.11-01).
 */
export interface DemoArea {
  readonly name: string;
  readonly cityId: string;
  /** Why it is drawn where it is. */
  readonly about: string;
  /** Its outline: one ring of longitude and latitude, closed. */
  readonly outline: readonly (readonly [number, number])[];
  readonly places: readonly {
    readonly item: string;
    readonly name: string;
    readonly location: GeoPoint;
  }[];
}

export interface DemoAreasApi {
  /** The demo area of that name; it fails when there is none, or it is not drawn right. */
  demoArea(name: string): Promise<DemoArea>;
}
export const DEMO_AREAS_API = Symbol('DemoAreasApi');
// ── The Sources tab of the console (S1.3-08) ─────────────────────────────────

/** A change of a Freshness Check by a Curator, as it was and as it is. */
export interface CheckChanged {
  readonly before: ConsoleFreshnessCheck;
  readonly after: ConsoleFreshnessCheck;
}

/**
 * What the Sources tab of the console reads and does (ADR-0030, points 7, 10,
 * 11, 15; ADR-0031, points 15 and 21): each Source the base reads, from the
 * ledger of its runs, with the Places counted by country, region and city
 * and the doubtful matches of the city; the table of Freshness Checks with
 * what each found and its runs. What a Curator changes is written in the
 * caller's unit of work, where the console writes its entry of the audit
 * log; a refusal is a {@link CuratorRefusalError}.
 */
export interface SourcesApi {
  /** The Sources of a city, its coverage and its open doubtful pairs; `null` for a city the base does not hold. */
  sources(cityId: string): Promise<ConsoleSources | null>;
  /**
   * A Curator decides a doubtful pair: `same` links the record to the Place
   * (ADR-0030, point 7); `different` is remembered, and the pair is never
   * queued or matched again. `false` when the pair is not open.
   */
  decideDoubtful(
    tx: Transaction,
    pair: { readonly sourceId: string; readonly recordId: string; readonly placeId: string },
    decision: 'same' | 'different',
    curator: CuratorRef,
  ): Promise<boolean>;
  /** The table of Freshness Checks, each with what it found in the last thirty days. */
  freshnessChecks(now: Date): Promise<ConsoleFreshnessChecks>;
  /** The runs of a check, newest first; `null` for a check the table does not hold. */
  checkRuns(checkId: string): Promise<ConsoleCheckRuns | null>;
  /**
   * Switches a check on or off, or changes how often it runs; `null` for a
   * check the table does not hold.
   */
  changeCheck(
    tx: Transaction,
    checkId: string,
    change: { readonly enabled?: boolean; readonly everyDays?: number },
    now: Date,
  ): Promise<CheckChanged | null>;
}
export const SOURCES_API = Symbol('SourcesApi');

// ── The website Freshness Check and the Places to check in person (S1.3-08) ─

/**
 * What the website Freshness Check found and the list of Places to check in
 * person (ADR-0031, points 17 and 19), as the console's Sources tab reads and
 * answers them. Every write is change records in the caller's unit of work —
 * the console writes its entry of the audit log in the same one — and
 * refuses with a {@link CuratorRefusalError}.
 */
export interface WebsitesApi {
  /**
   * The fragments of the websites of a city's areas opened to a Curator,
   * beside the hours of the base; the shares of how the last readings went;
   * and the Places to check in person, in their order. `null` for a city the
   * base does not hold.
   */
  websites(cityId: string): Promise<ConsoleWebsites | null>;
  /**
   * The hours a fragment shows, entered by the Curator: an accepted change of
   * `openingHours` with the fragment as its evidence. Refused when the
   * reading is not open, or the hours cannot be read.
   */
  enterHours(
    tx: Transaction,
    readingId: string,
    openingHours: string,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /** The fragment is dismissed: nothing of the Place changes. */
  dismissReading(tx: Transaction, readingId: string, curator: CuratorRef): Promise<void>;
  /**
   * The Place is confirmed as it stands, checked in person: a confirmation
   * of its status, and of its hours when it states them. It goes to the end
   * of the list.
   */
  confirmPlace(
    tx: Transaction,
    placeId: string,
    curator: CuratorRef,
  ): Promise<{ readonly place: PlaceRef; readonly records: readonly ChangeRecord[] }>;
}
export const WEBSITES_API = Symbol('WebsitesApi');

// ── The queue of Proposed Changes and the held runs (S1.3-08) ────────────────

/** The job that applies a held run a Curator released: `job held-run-release <held run>`. */
export const HELD_RUN_RELEASE_JOB = 'held-run-release';

/**
 * The queue of Proposed Changes and the runs held for a Curator (`PLC-13`,
 * `CUR-12`; ADR-0031, points 12 and 13): what the console's page of changes
 * reads and answers. Each answer is change records in the caller's unit of
 * work — the console writes its entry of the audit log in the same one —
 * and refuses with a {@link CuratorRefusalError}.
 */
export interface ChangeQueueApi {
  /**
   * The open Proposed Changes of a city grouped by run and sort, a Place's
   * together, ordered by Key Place, popularity and age; the held runs; what
   * was applied without a person in the last thirty days. `null` for a city
   * the base does not hold.
   */
  changes(
    cityId: string,
    query: ConsoleChangesQuery,
    referrers: PlaceReferrers,
    now: Date,
  ): Promise<ConsoleChanges | null>;
  /** One change record with its evidence, the other origins beside it, and whether it can be undone. */
  change(recordId: string, referrers: PlaceReferrers): Promise<ConsoleChange | null>;
  /** A held run with the runs of its Sources before it; `null` when there is none. */
  heldRun(heldRunId: string): Promise<ConsoleHeldRun | null>;
  accept(tx: Transaction, recordId: string, curator: CuratorRef): Promise<readonly ChangeRecord[]>;
  reject(tx: Transaction, recordId: string, curator: CuratorRef): Promise<readonly ChangeRecord[]>;
  /** Accepts a Proposed Change with the Curator's value: the hours, a name, the status, the kind. */
  editAndAccept(
    tx: Transaction,
    recordId: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /** Accepts at once open Proposed Changes of one low-risk group, all or none. */
  acceptGroup(
    tx: Transaction,
    groupId: string,
    recordIds: readonly string[],
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]>;
  /**
   * Releases a held run — only the last held over its country —: it stands
   * `releasing` until its job, {@link launchRelease}, applies it.
   */
  releaseHeldRun(
    tx: Transaction,
    heldRunId: string,
    curator: CuratorRef,
    now: Date,
  ): Promise<HeldRun>;
  /** Launches the job that applies a released run; two launches within a minute are one. */
  launchRelease(heldRunId: string, now: Date): Promise<JobLaunch>;
  /** Discards a held run: nothing of it is applied. */
  discardHeldRun(
    tx: Transaction,
    heldRunId: string,
    curator: CuratorRef,
    now: Date,
  ): Promise<HeldRun>;
}
export const CHANGE_QUEUE_API = Symbol('ChangeQueueApi');
