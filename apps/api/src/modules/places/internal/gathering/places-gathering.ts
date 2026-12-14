import { Logger } from '@nestjs/common';
import type {
  AttributeValue,
  ChangeEvidence,
  ChangeOrigin,
  GeoPoint,
  PlaceExperience,
  PlaceKind,
  PlaceStatus,
} from '@promenade/contracts';
import { distanceMeters } from '@promenade/geo';

import type { RunHeldPayload } from '@promenade/contracts';

import type { Transaction } from '../../../../platform/database/index.ts';
import type { NotificationsApi } from '../../../notifications/index.ts';
import type { PlaceReferrers, TerritoriesApi } from '../../places.api.ts';
import type { NewPlace, PlacesBase } from '../base/places-base.ts';
import { regionNamesIn } from '../base/region-names.ts';
import {
  type NameValue,
  originKeyOf,
  type PlaceState,
  sameValue,
  stateOfPlace,
} from '../changes/attributes.ts';
import {
  ChangeRecords,
  decideOffer,
  type OfferOutcome,
  type OfferPlace,
  type OfferSituation,
} from '../changes/change-records.ts';
import { SqlChangeStore } from '../changes/sql-change-store.ts';
import {
  type LinkTarget,
  linkKey,
  matchRecords,
  type MatchSettings,
  type PlaceCandidate,
} from '../matching/matcher.ts';
import { defaultMatchThresholds } from '../matching/match-settings.ts';
import { chooseNames, type ChosenName, decideName, type SourceName } from '../names/place-names.ts';
import type { ExtractDatabaseSettings } from '../sources/extract-database.ts';
import { accessRulesOf } from '../sources/extract-rules.ts';
import { EXTRACT_ROLE } from '../sources/extract-streets.ts';
import { MapConnector } from '../sources/map/map-connector.ts';
import type { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import type { SourceArea, SourceConnector } from '../sources/source-connector.ts';
import type { SourceLedger, SourceRunLine } from '../sources/source-ledger.ts';
import type { MapRecord, WikidataRecord } from '../sources/source-records.ts';
import type { SourceRunOutcome, SourceRuns } from '../sources/source-runs.ts';
import type { SourceSnapshots } from '../sources/source-snapshots.ts';
import {
  type StatusSignals,
  statusOfGone,
  statusOfWikidataClosure,
} from '../status/status-signals.ts';
import {
  type WikidataInterfaces,
  WikidataConnector,
} from '../sources/wikidata/wikidata-connector.ts';
import type { ReadGathering } from './gathering-files.ts';
import type { GatherRead } from './gather-read.ts';
import type { HeldRunStore } from './held-runs.ts';
import { RunTally, type RunVerdict } from './run-tally.ts';
import { mapSays } from './map-attributes.ts';
import {
  defaultRoutingSettings,
  type RoutingSettings,
  type RunLimits,
} from './routing-settings.ts';
import type {
  Disagreement,
  FirstRecord,
  NewLink,
  SqlGatheringStore,
} from './sql-gathering-store.ts';

/** What a gathering did, for whoever started it to print. */
export interface GatheringReport {
  /** The country gathered. */
  readonly regionId: string;
  /** The lines the runs of the Sources wrote. */
  readonly lines: readonly SourceRunLine[];
  /**
   * `false` when a Source failed: nothing of the run was matched or applied,
   * and the last snapshot of every Source stays in force (`NFR-11`). A run
   * held for a Curator reached its end — `applied` is true — and wrote
   * nothing of what its Sources say: `heldRun` says so.
   */
  readonly applied: boolean;
  /**
   * The run would have changed too much and is held for a Curator (ADR-0031,
   * point 12): nothing of it was written, and the Administrators were
   * alerted. Absent or `null` for a run that passed its limits.
   */
  readonly heldRun?: { readonly heldRunId: string; readonly verdict: RunVerdict } | null;
  readonly failures: readonly string[];
  /** Places made of records, and Places loaded from a seed that records adopted. */
  readonly created: number;
  readonly adopted: number;
  /** Records linked to a Place by this run. */
  readonly linked: number;
  /** Records of the map named in no Source: no Place (ADR-0030, point 1). */
  readonly unnamed: number;
  /** Doubtful pairs queued for a Curator, and those left unmatched where no Curator looks. */
  readonly queued: number;
  readonly doubtfulElsewhere: number;
  /** What the values the Sources say of the Places linked before came to. */
  readonly changes: Readonly<Record<OfferOutcome, number>>;
  /** Places whose parent changed. */
  readonly parentsChanged: number;
  /**
   * Places whose records of the map are gone from the extract, while no
   * object of the run matches them (ADR-0031, point 8): their status is
   * offered as the table of signals says.
   */
  readonly gone: number;
  /**
   * Places whose record of the map moved beyond the set distance (ADR-0031,
   * point 10): a new Place is made of the record, and the old one is offered
   * closed. Its Dossier is the Curator's to re-link.
   */
  readonly moved: number;
  /** Confirmations a new check date on the map wrote (ADR-0031, point 7). */
  readonly confirmed: number;
  /** Values two origins disagree on where no Curator looks, counted for the freshness of the area. */
  readonly disagreements: number;
  /** Which Sources were read in this run; the others' snapshots in force were used. */
  readonly read: GatherRead;
  /** The extract the map was read from, which the streets of `streetsFor` are built from. */
  readonly extractSnapshotId: string | null;
  /** How many Places the base holds in the country's regions after the run, whether or not it applied anything. */
  readonly placesHeld: number;
}

/** What the gathering asks of the rest of the module. */
export interface GatheringParts {
  readonly runs: Pick<SourceRuns, 'run' | 'inForce'>;
  readonly snapshots: Pick<SourceSnapshots, 'fetch' | 'localFile' | 'recordCityInput'>;
  readonly extractDatabase: () => Promise<ExtractDatabaseSettings>;
  readonly wikimedia: WikimediaClient;
  readonly wikidataInterfaces: WikidataInterfaces;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly base: PlacesBase;
  readonly store: SqlGatheringStore;
  readonly ledger: Pick<SourceLedger, 'recordMatching'>;
  readonly territories: Pick<TerritoriesApi, 'assignParents'>;
  /** The runs held for a Curator (ADR-0031, point 12). */
  readonly holds: HeldRunStore;
  /** The outbox the alert of a held run is written to, in the transaction that holds it. */
  readonly notifications: Pick<NotificationsApi, 'enqueue'>;
}

export type { GatherRead } from './gather-read.ts';

/** How a gathering runs. */
export interface GatherOptions {
  readonly read?: GatherRead;
  /** The clock of the run: the days a record has been gone are counted by it. */
  readonly now?: Date;
  /** The table of signals and the statuses they propose (ADR-0031, point 8). */
  readonly signals: StatusSignals;
  readonly settings?: RoutingSettings;
  /**
   * How much the run may change before it is held for a Curator (ADR-0031,
   * point 12); without them, the run is never held.
   */
  readonly limits?: RunLimits;
  /**
   * The held run this gathering releases: it must stand `releasing`; the
   * limits are lifted for it, and it is marked released in the same unit of
   * work as what it applies.
   */
  readonly release?: string;
}

/** A run over its limits: the unit of work that wrote it is rolled back, and the run is held. */
class RunHeldSignal extends Error {
  constructor(
    readonly verdict: RunVerdict,
    readonly counts: ReadonlyMap<string, { readonly matched: number; readonly unmatched: number }>,
  ) {
    super('The run would change more than its limits allow: it is held for a Curator.');
    this.name = 'RunHeldSignal';
  }
}

/** The path of the console where a Curator answers a held run. */
export function heldRunPath(heldRunId: string): string {
  return `/changes/held/${heldRunId}`;
}

/** A Place as the gathering reads it: its state, and what is known of where it is. */
interface HeldPlace {
  readonly placeId: string;
  readonly state: PlaceState;
  readonly candidate: PlaceCandidate;
}

/** The point a state holds, or `null`. */
function pointOf(state: PlaceState): GeoPoint | null {
  const value = state['location'] as { latitude?: unknown; longitude?: unknown } | null | undefined;
  return typeof value?.latitude === 'number' && typeof value.longitude === 'number'
    ? { latitude: value.latitude, longitude: value.longitude }
    : null;
}

/** The day of a date of Wikidata — `+1990-00-00T00:00:00Z` — as an instant; `null` when it cannot be read. */
function dayOfWikidataTime(time: string): Date | null {
  const found = /^([+-]\d{4,})-(\d{2})-(\d{2})T/.exec(time);
  if (found === null) return null;
  const year = Number(found[1]);
  const month = Math.max(1, Number(found[2]));
  const day = Math.max(1, Number(found[3]));
  const instant = Date.UTC(year, month - 1, day);
  return Number.isFinite(instant) ? new Date(instant) : null;
}

/** The closure an item states as of `now`: a day of closing still ahead says nothing yet. */
function closureAsOf(closure: WikidataRecord['closure'], now: Date): WikidataRecord['closure'] {
  const past = (times: readonly string[]) =>
    times.filter((time) => {
      const day = dayOfWikidataTime(time);
      return day !== null && day.getTime() <= now.getTime();
    });
  return {
    dissolved: past(closure.dissolved),
    closed: past(closure.closed),
    stateOfUse: closure.stateOfUse,
  };
}

/**
 * The tags of the map that say a person checked an object on the ground, and
 * what such a check confirms: `check_date` all the map says of its status and
 * its hours, `check_date:opening_hours` its hours (ADR-0031, point 7).
 */
const CHECK_DATE_TAGS: readonly (readonly [string, string | null])[] = [
  ['check_date', null],
  ['check_date:opening_hours', 'openingHours'],
];

const NO_CHANGES: Record<OfferOutcome, number> = {
  unchanged: 0,
  confirmed: 0,
  applied: 0,
  proposed: 0,
  kept: 0,
};

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The record of the map a Place is read from among those linked to it: a
 * Territory before a point, then the first in the order of their identifiers.
 */
function primaryOf(records: readonly MapRecord[]): MapRecord | undefined {
  return [...records].sort(
    (a, b) =>
      Number(b.boundary !== null) - Number(a.boundary !== null) || byText(a.recordId, b.recordId),
  )[0];
}

function sourceEvidence(
  record: { readonly recordId: string; readonly retrieval: MapRecord['retrieval'] },
  snapshotId: string,
): ChangeEvidence {
  return {
    kind: 'source',
    recordId: record.recordId,
    snapshotId,
    revision: record.retrieval.revision,
    upstreamDate: record.retrieval.upstreamDate,
    retrievedOn: record.retrieval.retrievedOn,
  };
}

/** The state a Place made of a map record holds, as a change record writes it. */
function desiredState(
  record: MapRecord,
  names: ReadonlyMap<string, ChosenName>,
  kinds: ReadonlyMap<string, PlaceKind>,
  currency: string,
  signals: StatusSignals,
): PlaceState | null {
  const says = mapSays(record, kinds, currency, signals);
  if (says === null) return null;
  const state: Record<string, AttributeValue> = { ...says };
  for (const [locale, chosen] of names) state[`name:${locale}`] = { ...chosen.value };
  return state;
}

/** A new Place made of a record of the map, with its names chosen. */
function draftOf(
  record: MapRecord,
  context: {
    readonly kinds: ReadonlyMap<string, PlaceKind>;
    readonly currency: string;
    readonly names: ReadonlyMap<string, ChosenName>;
    readonly regionId: string;
    readonly cityId: string | null;
    readonly signals: StatusSignals;
  },
): NewPlace {
  const says = mapSays(record, context.kinds, context.currency, context.signals);
  if (says === null) throw new Error(`The record ${record.recordId} makes no Place.`);
  const rules = accessRulesOf(record.tags, context.currency);
  return {
    regionId: context.regionId,
    cityId: context.cityId,
    kindId: record.kindId,
    experience: says.experience as PlaceExperience,
    status: says.status,
    typicalVisitSeconds: says.typicalVisitSeconds,
    parentTerritoryId: null,
    manual: false,
    triggerRadiusMeters: null,
    hidden: false,
    curatorSelected: false,
    tags: { ...record.tags },
    themeScores: [],
    location: record.location,
    boundary: record.boundary,
    names: [...context.names].map(([locale, chosen]) => ({ locale, ...chosen.value })),
    accessRules: rules,
    parking: [],
  };
}

/**
 * The gathering of a country (S1.3-04; ADR-0030, points 1–8, 14; ADR-0031,
 * points 1–7, 11): the job `places-gather` runs it.
 *
 * 1. **Gather.** The map and Wikidata are read over the country through the
 *    connector framework: a snapshot and a line of the ledger each. A Source
 *    that fails leaves its last snapshot in force, and the gathering then
 *    applies nothing at all: it changes nothing in the base (`NFR-11`), and
 *    the next run catches up, for snapshots are compared by what they say.
 * 2. **Match** the records to Places (`matching/matcher.ts`).
 * 3. **Write**, in one unit of work: a Place for each record that makes one,
 *    with one creation record that refers to the snapshot it came from; the
 *    adoption of each Place loaded from a seed that a record matched, whose
 *    identifier stays; the links; the doubtful pairs of areas opened to a
 *    Curator; and for every Place linked before, what its Sources now say,
 *    through change records — applied where no Curator has set the
 *    attribute, proposed where one has, by the rules of `change-records.ts`.
 *    The names of every Place in each language come from its Sources by
 *    rank, or are transliterated (`names/place-names.ts`).
 * 4. **Recompute the tree** of every city of the country, each change of
 *    parent a change record; fill the matched and unmatched records of the
 *    two lines of the ledger; and record the extract as the input the streets
 *    of the cities named are built from.
 *
 * A job never merges, splits or removes a Place, protected or not: that is
 * the Curator's (S1.3-05). A protected Place — one with a decision of a
 * Curator, or a Route, a Visit or a Dossier referring to it — gets no change
 * of kind, status, position or ground from a Source without a Curator.
 */
export class PlacesGathering {
  private readonly logger = new Logger('places-gather');
  /** The outcomes made of a snapshot in force rather than of a run of this gathering. */
  private readonly wasInForce = new WeakSet<object>();

  constructor(private readonly parts: GatheringParts) {}

  /**
   * The snapshot in force of a Source over the area, as a run that succeeded
   * gives it, with nothing added, altered or removed; a run of the Source
   * when it has none yet.
   */
  private async inForceOrRun<Record extends MapRecord | WikidataRecord>(
    connector: SourceConnector<Record>,
    area: SourceArea,
  ): Promise<SourceRunOutcome<Record>> {
    const held = await this.parts.runs.inForce<Record>(connector.sourceId, area.areaId);
    if (held === null) return this.parts.runs.run(connector, area);
    const outcome: SourceRunOutcome<Record> = {
      state: 'succeeded',
      line: held.line,
      snapshot: held.snapshot,
      records: held.records,
      fullCopies: [],
      changes: { added: [], altered: [], removed: [] },
    };
    this.wasInForce.add(outcome);
    return outcome;
  }

  async gather(
    gathering: ReadGathering,
    referrers: PlaceReferrers,
    options: GatherOptions,
  ): Promise<GatheringReport> {
    const { file } = gathering;
    const { base, store } = this.parts;
    const read = options.read ?? 'all';
    const now = options.now ?? new Date();
    const signals = options.signals;
    const routing = options.settings ?? defaultRoutingSettings;
    await this.ensureRegions(gathering);
    const area = { areaId: file.regionId, boundary: file.boundary };
    const regionIds = file.regions.map((region) => region.regionId);

    const mapConnector = new MapConnector(
      {
        sourceId: file.extract.sourceId,
        extract: {
          address: file.extract.address,
          ...(file.extract.checksumAddress === undefined
            ? {}
            : { checksumAddress: file.extract.checksumAddress }),
          upstreamDate: file.extract.upstreamDate,
          licence: file.extract.licence,
        },
        languages: file.languages,
        embankmentWords: file.embankmentWords,
      },
      this.parts.snapshots,
      this.parts.extractDatabase,
    );
    const wikidataConnector = new WikidataConnector(
      {
        sourceId: file.wikidata.sourceId,
        ...this.parts.wikidataInterfaces,
        languages: file.languages,
        heritageProperties: file.wikidata.heritageProperties,
      },
      this.parts.wikimedia,
    );
    // A Source this run does not read is taken as its snapshot in force says;
    // one that has none yet is read all the same.
    const mapRun: SourceRunOutcome<MapRecord> =
      read === 'wikidata' || read === 'none'
        ? await this.inForceOrRun(mapConnector, area)
        : await this.parts.runs.run(mapConnector, area);
    const wikidataRun: SourceRunOutcome<WikidataRecord> =
      read === 'map' || read === 'none'
        ? await this.inForceOrRun(wikidataConnector, area)
        : await this.parts.runs.run(wikidataConnector, area);
    const readNow = new Set<string>([
      ...(this.wasInForce.has(mapRun) ? [] : [mapRun.line.sourceId]),
      ...(this.wasInForce.has(wikidataRun) ? [] : [wikidataRun.line.sourceId]),
    ]);
    const lines = [mapRun.line, wikidataRun.line].filter((line) => readNow.has(line.sourceId));
    const empty = {
      regionId: file.regionId,
      lines,
      created: 0,
      adopted: 0,
      linked: 0,
      unnamed: 0,
      queued: 0,
      doubtfulElsewhere: 0,
      changes: NO_CHANGES,
      parentsChanged: 0,
      gone: 0,
      moved: 0,
      confirmed: 0,
      disagreements: 0,
      read,
      heldRun: null,
    };
    if (mapRun.state === 'failed' || wikidataRun.state === 'failed') {
      const failures = [mapRun, wikidataRun].flatMap((run) =>
        run.state === 'failed' ? [`${run.line.sourceId}: ${run.failure}`] : [],
      );
      this.logger.warn(
        `places-gather.held region=${file.regionId}: a Source failed, nothing is applied and the last snapshots stay in force — ${failures.join('; ')}`,
      );
      return {
        ...empty,
        applied: false,
        failures,
        extractSnapshotId: null,
        placesHeld: await this.placesHeld(regionIds),
      };
    }

    const kinds = new Map((await base.listKinds()).map((kind) => [kind.kindId, kind]));
    const settings: MatchSettings = {
      ...defaultMatchThresholds,
      classKinds: file.matching.classKinds,
      notPlaceClasses: file.matching.notPlaceClasses,
    };
    // An object the map draws as planned is no Place yet, and is matched to none.
    const mapRecords = mapRun.records.filter(
      (record) => mapSays(record, kinds, file.currency, signals) !== null,
    );
    const mapSourceId = file.extract.sourceId;
    const wikidataSourceId = file.wikidata.sourceId;

    let confirmations = 0;
    const release = options.release ?? null;
    const limits = options.limits ?? null;
    const { holds } = this.parts;
    const written = await this.parts.unitOfWork
      .run(async (tx) => {
        // A release applies the run a Curator released, and only while it stands so.
        if (release !== null) {
          const releasing = await holds.take(tx, release);
          if (releasing?.state !== 'releasing' || releasing.regionId !== file.regionId) {
            throw new Error(
              `The held run ${release} of ${file.regionId} is not being released (${releasing?.state ?? 'none'}): nothing is applied.`,
            );
          }
        }
        const held = await this.heldPlaces(regionIds, tx);
        const kept = await store.links([mapSourceId, wikidataSourceId]);
        const plan = matchRecords({
          mapSourceId,
          map: mapRecords,
          wikidataSourceId,
          wikidata: wikidataRun.records,
          places: held.map((one) => one.candidate),
          links: new Map([...kept].map(([key, link]) => [key, link.placeId])),
          rejected: await store.rejected([mapSourceId, wikidataSourceId]),
          settings,
        });

        // Names per Place: the names of every record linked to it, the plan's links included.
        const linkedTo = new Map<string, { map: MapRecord[]; items: WikidataRecord[] }>();
        // (The records a Place holds may lose one that moved away from it, below.)
        const targetKey = (target: LinkTarget) =>
          'placeId' in target ? target.placeId : `new ${String(target.newPlace)}`;
        const recordsOf = (key: string) => {
          const found = linkedTo.get(key) ?? { map: [], items: [] };
          linkedTo.set(key, found);
          return found;
        };
        const mapById = new Map(mapRecords.map((record) => [record.recordId, record]));
        const itemById = new Map(wikidataRun.records.map((record) => [record.recordId, record]));
        for (const [key, link] of kept) {
          const [sourceId, recordId] = [
            key.slice(0, key.indexOf(' ')),
            key.slice(key.indexOf(' ') + 1),
          ];
          if (sourceId === mapSourceId) {
            const record = mapById.get(recordId);
            if (record !== undefined) recordsOf(link.placeId).map.push(record);
          } else {
            const record = itemById.get(recordId);
            if (record !== undefined) recordsOf(link.placeId).items.push(record);
          }
        }
        for (const link of plan.links) {
          const into = recordsOf(targetKey(link.target));
          if (link.sourceId === mapSourceId) {
            const record = mapById.get(link.recordId);
            if (record !== undefined) into.map.push(record);
          } else {
            const record = itemById.get(link.recordId);
            if (record !== undefined) into.items.push(record);
          }
        }
        // A record of the map that moved beyond the set distance from the point
        // of its Place leaves it (ADR-0031, point 10): a new Place is made of it,
        // after the new Places of the plan, and the old Place is offered closed.
        // Only a Place drawn as a point moves; a Territory is redrawn, not moved.
        const heldById = new Map(held.map((one) => [one.placeId, one]));
        const moved: { readonly from: string; readonly record: MapRecord }[] = [];
        for (const [placeId, records] of linkedTo) {
          const one = heldById.get(placeId);
          const at = one === undefined ? null : pointOf(one.state);
          if (one === undefined || at === null || one.state['boundary'] !== null) continue;
          // A Place the map draws twice moves only with all of it: one record far off is a repeat gone astray.
          const [record] = records.map;
          if (record === undefined || records.map.length !== 1 || record.boundary !== null)
            continue;
          if (distanceMeters(at, record.location) <= routing.moveDistanceMeters) continue;
          moved.push({ from: placeId, record });
        }
        moved.sort((a, b) => byText(a.record.recordId, b.record.recordId));
        for (const [index, { from, record }] of moved.entries()) {
          const left = recordsOf(from);
          left.map = left.map.filter((one) => one.recordId !== record.recordId);
          recordsOf(`new ${String(plan.newPlaces.length + index)}`).map.push(record);
        }

        const namesOf = (key: string): ReadonlyMap<string, ChosenName> => {
          const records = linkedTo.get(key) ?? { map: [], items: [] };
          const given: SourceName[] = [
            ...records.map.flatMap((record) =>
              record.names.map((name) => ({
                sourceId: mapSourceId,
                recordId: record.recordId,
                locale: name.locale,
                name: name.name,
                local: name.local,
              })),
            ),
            ...records.items.flatMap((record) =>
              record.labels.map((label) => ({
                sourceId: wikidataSourceId,
                recordId: record.recordId,
                locale: label.locale,
                name: label.name,
                local: false,
              })),
            ),
          ];
          return chooseNames(given, {
            languages: file.languages,
            rank: file.names.rank,
            transliteration: gathering.transliteration,
          });
        };

        // 1. New Places, each with its first record: those of the plan, then those of a record that moved.
        const making = [...plan.newPlaces, ...moved.map((one) => one.record)];
        const where = await store.whereEach(
          making.map((record) => record.location),
          regionIds,
          file.regionId,
        );
        const drafts: NewPlace[] = making.map((record, index) =>
          draftOf(record, {
            kinds,
            currency: file.currency,
            names: namesOf(`new ${String(index)}`),
            regionId: where[index]?.regionId ?? file.regionId,
            cityId: where[index]?.cityId ?? null,
            signals,
          }),
        );
        const createdIds = await base.createPlaces(tx, drafts);
        await base.addEntrances(
          tx,
          making.flatMap((record, index) =>
            record.boundary === null
              ? []
              : record.entrances.map((location) => ({
                  territoryId: createdIds[index] ?? '',
                  location,
                })),
          ),
        );
        const idOf = (target: LinkTarget): string =>
          'placeId' in target ? target.placeId : (createdIds[target.newPlace] ?? '');

        const createdPlaces = await base.placesWithIds(createdIds, tx);
        const createdEntrances = await base.entrancesOfPlaces(createdIds, tx);
        const first: FirstRecord[] = createdPlaces.map((place) => {
          const index = createdIds.indexOf(place.placeId);
          const record = making[index];
          if (record === undefined) throw new Error(`No record made the Place ${place.placeId}.`);
          const state = stateOfPlace(
            place,
            (createdEntrances.get(place.placeId) ?? []).map((entrance) => entrance.location),
          );
          return {
            placeId: place.placeId,
            initial: state,
            adopted: false,
            origin: { kind: 'source', sourceId: mapSourceId },
            evidence: sourceEvidence(record, mapRun.snapshot.snapshotId),
            runId: mapRun.line.runId,
            sets: Object.keys(state),
          };
        });

        // 2. Places loaded from a seed that a record of the map matched: adopted, their identifiers kept.
        const recorded = await store.recorded(
          held.map((one) => one.placeId),
          tx,
        );
        // What the run changes of the Places that were there before it (ADR-0031, point 12).
        const tally = new RunTally(
          recorded,
          await store.areasOf(
            held.map((one) => one.placeId),
            tx,
          ),
          new Map(held.map((one) => [one.placeId, one.state['status'] ?? null])),
        );
        const adoptedIds = new Set<string>();
        for (const link of plan.links) {
          if (link.sourceId !== mapSourceId || !('placeId' in link.target)) continue;
          if (recorded.has(link.target.placeId)) continue;
          adoptedIds.add(link.target.placeId);
        }
        for (const placeId of [...adoptedIds].sort((a, b) => a.length - b.length || byText(a, b))) {
          const one = heldById.get(placeId);
          const primary = primaryOf(linkedTo.get(placeId)?.map ?? []);
          if (one === undefined || primary === undefined) continue;
          const desired =
            desiredState(primary, namesOf(placeId), kinds, file.currency, signals) ?? {};
          first.push({
            placeId,
            initial: one.state,
            adopted: true,
            origin: { kind: 'source', sourceId: mapSourceId },
            evidence: sourceEvidence(primary, mapRun.snapshot.snapshotId),
            runId: mapRun.line.runId,
            sets: Object.keys(desired).filter((key) => sameValue(desired[key], one.state[key])),
          });
        }
        await store.writeFirstRecords(tx, first);

        const links: NewLink[] = plan.links.map((link) => ({
          sourceId: link.sourceId,
          recordId: link.recordId,
          placeId: idOf(link.target),
          linkedBy:
            link.sourceId === mapSourceId &&
            'placeId' in link.target &&
            adoptedIds.has(link.target.placeId)
              ? 'adopted'
              : link.linkedBy,
          score: link.score,
          runId: link.sourceId === mapSourceId ? mapRun.line.runId : wikidataRun.line.runId,
        }));
        await store.writeLinks(tx, links);
        for (const [index, { record }] of moved.entries()) {
          await store.relink(tx, {
            sourceId: mapSourceId,
            recordId: record.recordId,
            placeId: createdIds[plan.newPlaces.length + index] ?? '',
            runId: mapRun.line.runId,
          });
        }
        await store.markSeen(
          tx,
          mapSourceId,
          mapRun.records.map((record) => record.recordId),
          now,
        );
        await store.markSeen(
          tx,
          wikidataSourceId,
          wikidataRun.records.map((record) => record.recordId),
          now,
        );

        // 3. Doubtful pairs: queued where a Curator looks.
        const doubtfulPlaces = plan.doubtful.map((pair) => idOf(pair.target));
        const opened = await store.openedAreas(
          [...new Set([...doubtfulPlaces, ...held.map((one) => one.placeId), ...createdIds])],
          tx,
        );
        const queued = await store.queue(
          tx,
          plan.doubtful.flatMap((pair) => {
            const placeId = idOf(pair.target);
            const areaId = opened.get(placeId);
            return areaId === undefined
              ? []
              : [
                  {
                    sourceId: pair.sourceId,
                    recordId: pair.recordId,
                    placeId,
                    areaId,
                    score: pair.score,
                    evidence: pair.evidence,
                    runId:
                      pair.sourceId === mapSourceId ? mapRun.line.runId : wikidataRun.line.runId,
                  },
                ];
          }),
        );
        const doubtfulElsewhere = plan.doubtful.filter(
          (pair) => !opened.has(idOf(pair.target)),
        ).length;

        // 4. What the Sources now say of the Places linked before, through change records.
        const createdSet = new Set(createdIds);
        const changes = { ...NO_CHANGES };
        const followed = held.filter(
          (one) => !createdSet.has(one.placeId) && linkedTo.has(one.placeId),
        );

        // A Place whose records of the map are all gone from this extract, and that
        // no record of it matched again, is gone (ADR-0031, point 8): since the
        // first run that missed one of them, as the links keep it.
        const presentMap = new Set(mapRun.records.map((record) => record.recordId));
        const mapLinksOf = new Map<string, { recordId: string; goneSince: Date | null }[]>();
        for (const [key, link] of kept) {
          if (!key.startsWith(`${mapSourceId} `)) continue;
          const list = mapLinksOf.get(link.placeId) ?? [];
          list.push({ recordId: key.slice(mapSourceId.length + 1), goneSince: link.goneSince });
          mapLinksOf.set(link.placeId, list);
        }
        const relinkedTo = new Set(
          plan.links.flatMap((link) =>
            link.sourceId === mapSourceId && 'placeId' in link.target ? [link.target.placeId] : [],
          ),
        );
        const movedAway = new Map(moved.map((one) => [one.from, one.record]));
        const gone: { readonly one: HeldPlace; readonly recordId: string; readonly since: Date }[] =
          [];
        for (const one of held) {
          if (createdSet.has(one.placeId) || relinkedTo.has(one.placeId)) continue;
          if (movedAway.has(one.placeId)) continue;
          const ofMap = mapLinksOf.get(one.placeId) ?? [];
          if (ofMap.length === 0 || ofMap.some((link) => presentMap.has(link.recordId))) continue;
          const since = ofMap.reduce((earliest, link) => {
            const at = link.goneSince ?? now;
            return at < earliest ? at : earliest;
          }, now);
          const [first] = [...ofMap].sort((a, b) => byText(a.recordId, b.recordId));
          gone.push({ one, recordId: first?.recordId ?? '', since });
        }

        const touched = [
          ...createdIds,
          ...followed.map((one) => one.placeId),
          ...gone.map(({ one }) => one.placeId),
          ...movedAway.keys(),
        ];
        const protectedPlaces = new Set([
          ...(await store.decidedByCurator(touched, tx)),
          ...(await referrers.referredPlaces(touched)),
        ]);
        const placeOf = (placeId: string): OfferPlace => ({
          protected: protectedPlaces.has(placeId),
          openedArea: opened.has(placeId),
        });
        const records = new ChangeRecords(new SqlChangeStore(tx, base));
        const disagreed: Disagreement[] = [];
        const settled: Pick<Disagreement, 'placeId' | 'attribute' | 'originKey'>[] = [];
        const counted = (
          placeId: string,
          attribute: string,
          origin: ChangeOrigin,
          value: AttributeValue,
          outcome: OfferOutcome,
          runId: string | null,
        ): void => {
          changes[outcome] += 1;
          if (outcome === 'applied' || outcome === 'proposed')
            tally.changed(placeId, attribute, value);
          const key = { placeId, attribute, originKey: originKeyOf(origin) };
          // Silence is no disagreement: a Source that says nothing of an attribute keeps it as it is.
          if (outcome === 'kept' && value !== null)
            disagreed.push({ ...key, offered: value, runId });
          else if (outcome !== 'unchanged') settled.push(key);
        };

        // What Wikidata says of the closing of the items linked to a Place, when Wikidata was read.
        const offerClosures = async (
          placeId: string,
          held: AttributeValue | undefined,
          items: readonly WikidataRecord[],
        ): Promise<void> => {
          if (!readNow.has(wikidataSourceId)) return;
          for (const item of items) {
            const status = statusOfWikidataClosure(signals, closureAsOf(item.closure, now));
            if (status === null || status === held) continue;
            const origin: ChangeOrigin = { kind: 'source', sourceId: wikidataSourceId };
            const outcome = await records.offer(
              placeId,
              'status',
              status,
              origin,
              sourceEvidence(item, wikidataRun.snapshot.snapshotId),
              { place: placeOf(placeId), runId: wikidataRun.line.runId },
            );
            counted(placeId, 'status', origin, status, outcome, wikidataRun.line.runId);
          }
        };

        for (const one of followed) {
          const primary = primaryOf(linkedTo.get(one.placeId)?.map ?? []);
          const names = namesOf(one.placeId);
          const place = placeOf(one.placeId);
          const desired: PlaceState =
            primary === undefined
              ? Object.fromEntries(
                  [...names].map(([locale, chosen]): [string, AttributeValue] => [
                    `name:${locale}`,
                    { ...chosen.value },
                  ]),
                )
              : (desiredState(primary, names, kinds, file.currency, signals) ?? {});
          for (const attribute of Object.keys(desired).sort()) {
            const value = desired[attribute] ?? null;
            if (sameValue(value, one.state[attribute])) continue;
            const chosen = attribute.startsWith('name:')
              ? names.get(attribute.slice(5))
              : undefined;
            const { origin, evidence, runId } = this.originOf(chosen, primary, {
              mapSourceId,
              mapRun,
              wikidataRun,
              itemById,
            });
            const outcome = await records.offer(one.placeId, attribute, value, origin, evidence, {
              place,
              runId,
              decide: (situation: OfferSituation, at: OfferPlace) => {
                if (chosen !== undefined) {
                  return decideName(
                    {
                      value: situation.holding.value as unknown as NameValue | null,
                      attributed: situation.holding.setBy !== null,
                    },
                    chosen.value,
                    at.openedArea,
                  );
                }
                // A Source that says nothing of an attribute takes away only what it gave.
                if (value === null && situation.setBy?.origin !== situation.origin) return 'keep';
                return decideOffer(situation, at);
              },
            });
            counted(one.placeId, attribute, origin, value, outcome, runId);
          }

          // A new check date on the map confirms what the map says of the Place, where that is
          // what the Place holds (ADR-0031, point 7). Read only when the map was read.
          if (primary !== undefined && readNow.has(mapSourceId)) {
            const before = (one.state['tags'] ?? {}) as Readonly<Record<string, string>>;
            for (const [tag, attribute] of CHECK_DATE_TAGS) {
              const checked = primary.tags[tag];
              if (checked === undefined || checked === before[tag]) continue;
              for (const confirmed of attribute === null
                ? ['status', 'openingHours']
                : [attribute]) {
                // What the map does not say — no hours — is nothing a person confirmed.
                const value = desired[confirmed];
                if (value === undefined || value === null) continue;
                const record = await records.confirm(
                  one.placeId,
                  confirmed,
                  value,
                  { kind: 'source', sourceId: mapSourceId },
                  sourceEvidence(primary, mapRun.snapshot.snapshotId),
                  mapRun.line.runId,
                );
                if (record !== null) confirmations += 1;
              }
            }
          }

          await offerClosures(
            one.placeId,
            one.state['status'],
            linkedTo.get(one.placeId)?.items ?? [],
          );
        }
        // A Place made in this run is told what Wikidata says of its closing as well, so that the
        // next run, with nothing new, changes nothing.
        for (const [index, placeId] of createdIds.entries()) {
          const status = createdPlaces.find((place) => place.placeId === placeId)?.status ?? null;
          await offerClosures(placeId, status, linkedTo.get(`new ${String(index)}`)?.items ?? []);
        }

        // The status of a Place gone from the extract, as the table of signals says.
        const offerStatus = async (
          placeId: string,
          status: PlaceStatus,
          evidence: ChangeEvidence,
        ): Promise<void> => {
          const origin: ChangeOrigin = { kind: 'source', sourceId: mapSourceId };
          const outcome = await records.offer(placeId, 'status', status, origin, evidence, {
            place: placeOf(placeId),
            runId: mapRun.line.runId,
          });
          counted(placeId, 'status', origin, status, outcome, mapRun.line.runId);
        };
        const absenceOf = (recordId: string): ChangeEvidence => ({
          kind: 'source',
          recordId,
          snapshotId: mapRun.snapshot.snapshotId,
          revision: null,
          upstreamDate: mapRun.snapshot.upstreamDate,
          retrievedOn: now.toISOString().slice(0, 10),
        });
        if (readNow.has(mapSourceId)) {
          for (const { one, recordId, since } of gone) {
            // A Place closed for good stays so: an absence says nothing more of it.
            if (one.state['status'] === 'permanently-closed') continue;
            await offerStatus(one.placeId, statusOfGone(signals, since, now), absenceOf(recordId));
          }
        }
        // The Place a record moved away from is closed for good; its Dossier is the Curator's to re-link.
        for (const [placeId, record] of movedAway) {
          await offerStatus(
            placeId,
            'permanently-closed',
            sourceEvidence(record, mapRun.snapshot.snapshotId),
          );
        }
        await store.recordDisagreements(tx, disagreed, settled, now);

        // 5. A run that would change too much applies nothing (ADR-0031, point 12): what it
        // wrote is rolled back, and it is held for a Curator. A release lifts the limits for
        // the run released; a run that passes supersedes the runs held before it.
        tally.made(createdIds.length);
        for (const placeId of movedAway.keys()) tally.moved(placeId);
        if (release === null && limits !== null) {
          const verdict = tally.verdict(limits);
          if (verdict.hold) throw new RunHeldSignal(verdict, plan.counts);
        }
        if (release !== null) await holds.released(tx, release, now);
        await holds.supersede(tx, file.regionId, null);

        // 6. Every Place in the city it lies in — a city loaded after its Places takes them in —,
        // and the tree of every city of the country, each change of parent a record.
        await store.assignCities(tx, regionIds, file.regionId);
        let parentsChanged = 0;
        const cities = (await base.listCities()).filter((city) =>
          regionIds.includes(city.regionId),
        );
        for (const city of cities)
          parentsChanged += await this.parts.territories.assignParents(tx, city.cityId);

        return {
          created: createdIds.length,
          adopted: adoptedIds.size,
          linked: links.length,
          unnamed:
            (plan.counts.get(mapSourceId)?.unmatched ?? 0) -
            plan.doubtful.filter((pair) => pair.sourceId === mapSourceId).length,
          queued,
          doubtfulElsewhere,
          changes,
          parentsChanged,
          gone: gone.length,
          moved: moved.length,
          disagreements: disagreed.length,
          counts: plan.counts,
        };
      })
      .then(
        (done) => ({ held: null, done }),
        (error: unknown) => {
          if (error instanceof RunHeldSignal) return { held: error, done: null };
          throw error;
        },
      );

    if (written.held !== null) {
      // Nothing of the run is written: its row and its alert are, together.
      const { verdict } = written.held;
      const checkId = read === 'map' || read === 'wikidata' ? read : null;
      const heldRunId = await this.parts.unitOfWork.run(async (tx) => {
        const id = await holds.hold(tx, {
          regionId: file.regionId,
          checkId,
          read: read === 'none' ? 'all' : read,
          sourceRunIds: lines.map((line) => line.runId),
          heldAt: now,
          verdict,
        });
        const payload: RunHeldPayload = {
          heldRunId: id,
          regionId: file.regionId,
          checkId,
          closures: { would: verdict.closures, limit: verdict.limits.closures },
          area:
            verdict.area === null
              ? null
              : {
                  areaId: verdict.area.areaId,
                  wouldPerMille: verdict.area.perMille,
                  limitPerMille: verdict.limits.areaShare.perMille,
                },
          consolePath: heldRunPath(id),
        };
        const { notificationId } = await this.parts.notifications.enqueue(tx, {
          kind: 'run-held',
          recipient: { kind: 'administrators' },
          payload,
        });
        await holds.alerted(tx, id, notificationId);
        return id;
      });
      this.logger.warn(
        `places-gather.held region=${file.regionId} run=${heldRunId}: it would close ${String(verdict.closures)} Places (limit ${String(verdict.limits.closures)})` +
          (verdict.area === null
            ? ''
            : `, and change ${String(verdict.area.changed)} of the ${String(verdict.area.places)} Places of ${verdict.area.areaId} (${String(verdict.area.perMille)} per mille, limit ${String(verdict.limits.areaShare.perMille)})`) +
          ' — nothing of it is applied, and the Administrators are alerted',
      );
      for (const [sourceId, line] of [
        [mapSourceId, mapRun.line],
        [wikidataSourceId, wikidataRun.line],
      ] as const) {
        if (!readNow.has(sourceId)) continue;
        const counts = written.held.counts.get(sourceId);
        if (counts !== undefined) await this.parts.ledger.recordMatching(line.runId, counts);
      }
      return {
        ...empty,
        applied: true,
        failures: [],
        extractSnapshotId: null,
        placesHeld: await this.placesHeld(regionIds),
        heldRun: { heldRunId, verdict },
      };
    }
    const report = written.done;

    for (const [sourceId, line] of [
      [mapSourceId, mapRun.line],
      [wikidataSourceId, wikidataRun.line],
    ] as const) {
      // A line of a snapshot in force had its matching written by the run that made it.
      if (!readNow.has(sourceId)) continue;
      const counts = report.counts.get(sourceId);
      if (counts !== undefined) await this.parts.ledger.recordMatching(line.runId, counts);
    }
    const [extract] = mapRun.fullCopies;
    if (extract !== undefined) {
      // The streets of a city come from the extract once the base holds the city.
      const held = new Set((await base.listCities()).map((city) => city.cityId));
      for (const cityId of file.streetsFor.filter((one) => held.has(one))) {
        await this.parts.snapshots.recordCityInput(cityId, EXTRACT_ROLE, extract.snapshotId);
      }
    }
    const { counts: _counts, ...rest } = report;
    return {
      regionId: file.regionId,
      lines,
      applied: true,
      failures: [],
      ...rest,
      confirmed: confirmations,
      read,
      extractSnapshotId: extract?.snapshotId ?? null,
      placesHeld: await this.placesHeld(regionIds),
      heldRun: null,
    };
  }

  /** How many Places the base holds in these regions. */
  private async placesHeld(regionIds: readonly string[]): Promise<number> {
    return (await this.parts.base.countPlaces())
      .filter((count) => regionIds.includes(count.regionId))
      .reduce((sum, count) => sum + count.places, 0);
  }

  /** The regions of the country the base lacks, added, a parent before its children. */
  private async ensureRegions(gathering: ReadGathering): Promise<void> {
    const held = new Map(
      (await this.parts.base.listRegions()).map((region) => [region.regionId, region]),
    );
    // Each region named in every output language: what the file gives, the rest romanised (S1.3-08).
    const named = gathering.file.regions.map((region) => ({
      ...region,
      names: regionNamesIn(region.names ?? [], gathering.file.languages, gathering.transliteration),
    }));
    const missing = named.filter((region) => !held.has(region.regionId));
    const unnamed = named.filter((region) => {
      const kept = held.get(region.regionId)?.names ?? [];
      return (
        held.has(region.regionId) &&
        region.names.some((name) => kept.every((one) => one.locale !== name.locale))
      );
    });
    if (missing.length === 0 && unnamed.length === 0) return;
    await this.parts.unitOfWork.run(async (tx) => {
      for (const region of missing) await this.parts.base.addRegion(tx, region);
      // A region the base held before its names were kept takes those it lacks.
      for (const region of unnamed) {
        await this.parts.base.addRegionNames(tx, region.regionId, region.names);
      }
    });
  }

  /** Every Place of the country's regions, with its state and what matching reads of it. */
  private async heldPlaces(regionIds: readonly string[], tx: Transaction): Promise<HeldPlace[]> {
    const places = await this.parts.base.placesOfRegions(regionIds, tx);
    const entrances = await this.parts.base.entrancesOfPlaces(
      places.map((place) => place.placeId),
      tx,
    );
    return places.map((place) => ({
      placeId: place.placeId,
      state: stateOfPlace(
        place,
        (entrances.get(place.placeId) ?? []).map((entrance) => entrance.location),
      ),
      candidate: {
        placeId: place.placeId,
        kindId: place.kindId,
        location: place.location,
        boundary: place.boundary,
        names: place.names.map((name) => name.name),
      },
    }));
  }

  /** Where a value said of a Place comes from: the record of the map, or that of the name chosen. */
  private originOf(
    chosen: ChosenName | undefined,
    primary: MapRecord | undefined,
    sources: {
      readonly mapSourceId: string;
      readonly mapRun: Extract<SourceRunOutcome<MapRecord>, { state: 'succeeded' }>;
      readonly wikidataRun: Extract<SourceRunOutcome<WikidataRecord>, { state: 'succeeded' }>;
      readonly itemById: ReadonlyMap<string, WikidataRecord>;
    },
  ): { readonly origin: ChangeOrigin; readonly evidence: ChangeEvidence; readonly runId: string } {
    const from = chosen?.from;
    if (from?.kind === 'transliteration') {
      return {
        origin: { kind: 'derived', rule: 'transliteration' },
        evidence: {
          kind: 'derived',
          from: primary === undefined ? [] : [linkKey(sources.mapSourceId, primary.recordId)],
        },
        runId: sources.mapRun.line.runId,
      };
    }
    if (from?.kind === 'source' && from.sourceId !== sources.mapSourceId) {
      const item = sources.itemById.get(from.recordId);
      if (item === undefined)
        throw new Error(`A name of ${from.recordId}, which this run did not give.`);
      return {
        origin: { kind: 'source', sourceId: from.sourceId },
        evidence: sourceEvidence(item, sources.wikidataRun.snapshot.snapshotId),
        runId: sources.wikidataRun.line.runId,
      };
    }
    const named =
      from?.kind === 'source'
        ? sources.mapRun.records.find((one) => one.recordId === from.recordId)
        : undefined;
    const record = named ?? primary;
    if (record === undefined) throw new Error('A value of the map with no record of the map.');
    return {
      origin: { kind: 'source', sourceId: sources.mapSourceId },
      evidence: sourceEvidence(record, sources.mapRun.snapshot.snapshotId),
      runId: sources.mapRun.line.runId,
    };
  }
}
