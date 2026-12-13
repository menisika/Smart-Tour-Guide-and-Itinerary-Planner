import { Logger } from '@nestjs/common';
import type {
  AttributeValue,
  ChangeEvidence,
  ChangeOrigin,
  PlaceExperience,
  PlaceKind,
} from '@promenade/contracts';

import type { Transaction } from '../../../../platform/database/index.ts';
import type { PlaceReferrers, TerritoriesApi } from '../../places.api.ts';
import type { NewPlace, PlacesBase } from '../base/places-base.ts';
import { type NameValue, type PlaceState, sameValue, stateOfPlace } from '../changes/attributes.ts';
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
import type { SourceLedger, SourceRunLine } from '../sources/source-ledger.ts';
import type { MapRecord, WikidataRecord } from '../sources/source-records.ts';
import type { SourceRunOutcome, SourceRuns } from '../sources/source-runs.ts';
import type { SourceSnapshots } from '../sources/source-snapshots.ts';
import {
  type WikidataInterfaces,
  WikidataConnector,
} from '../sources/wikidata/wikidata-connector.ts';
import type { ReadGathering } from './gathering-files.ts';
import { mapSays } from './map-attributes.ts';
import type { FirstRecord, NewLink, SqlGatheringStore } from './sql-gathering-store.ts';

/** What a gathering did, for whoever started it to print. */
export interface GatheringReport {
  /** The country gathered. */
  readonly regionId: string;
  /** The lines the runs of the Sources wrote. */
  readonly lines: readonly SourceRunLine[];
  /**
   * `false` when a Source failed: nothing of the run was matched or applied,
   * and the last snapshot of every Source stays in force (`NFR-11`).
   */
  readonly applied: boolean;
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
  /** The extract the map was read from, which the streets of `streetsFor` are built from. */
  readonly extractSnapshotId: string | null;
  /** How many Places the base holds in the country's regions after the run, whether or not it applied anything. */
  readonly placesHeld: number;
}

/** What the gathering asks of the rest of the module. */
export interface GatheringParts {
  readonly runs: Pick<SourceRuns, 'run'>;
  readonly snapshots: Pick<SourceSnapshots, 'fetch' | 'localFile' | 'recordCityInput'>;
  readonly extractDatabase: () => Promise<ExtractDatabaseSettings>;
  readonly wikimedia: WikimediaClient;
  readonly wikidataInterfaces: WikidataInterfaces;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly base: PlacesBase;
  readonly store: SqlGatheringStore;
  readonly ledger: Pick<SourceLedger, 'recordMatching'>;
  readonly territories: Pick<TerritoriesApi, 'assignParents'>;
}

/** A Place as the gathering reads it: its state, and what is known of where it is. */
interface HeldPlace {
  readonly placeId: string;
  readonly state: PlaceState;
  readonly candidate: PlaceCandidate;
}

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
): PlaceState | null {
  const says = mapSays(record, kinds, currency);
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
  },
): NewPlace {
  const says = mapSays(record, context.kinds, context.currency);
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

  constructor(private readonly parts: GatheringParts) {}

  async gather(gathering: ReadGathering, referrers: PlaceReferrers): Promise<GatheringReport> {
    const { file } = gathering;
    const { base, store } = this.parts;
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
    const mapRun: SourceRunOutcome<MapRecord> = await this.parts.runs.run(mapConnector, area);
    const wikidataRun: SourceRunOutcome<WikidataRecord> = await this.parts.runs.run(
      wikidataConnector,
      area,
    );
    const lines = [mapRun.line, wikidataRun.line];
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
      (record) => mapSays(record, kinds, file.currency) !== null,
    );
    const mapSourceId = file.extract.sourceId;
    const wikidataSourceId = file.wikidata.sourceId;

    const report = await this.parts.unitOfWork.run(async (tx) => {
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

      // 1. New Places, each with its first record.
      const where = await store.whereEach(
        plan.newPlaces.map((record) => record.location),
        regionIds,
        file.regionId,
      );
      const drafts: NewPlace[] = plan.newPlaces.map((record, index) =>
        draftOf(record, {
          kinds,
          currency: file.currency,
          names: namesOf(`new ${String(index)}`),
          regionId: where[index]?.regionId ?? file.regionId,
          cityId: where[index]?.cityId ?? null,
        }),
      );
      const createdIds = await base.createPlaces(tx, drafts);
      await base.addEntrances(
        tx,
        plan.newPlaces.flatMap((record, index) =>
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
        const record = plan.newPlaces[index];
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
      const heldById = new Map(held.map((one) => [one.placeId, one]));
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
        const desired = desiredState(primary, namesOf(placeId), kinds, file.currency) ?? {};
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
      await store.markSeen(
        tx,
        mapSourceId,
        mapRun.records.map((record) => record.recordId),
      );
      await store.markSeen(
        tx,
        wikidataSourceId,
        wikidataRun.records.map((record) => record.recordId),
      );

      // 3. Doubtful pairs: queued where a Curator looks.
      const doubtfulPlaces = plan.doubtful.map((pair) => idOf(pair.target));
      const opened = await store.openedAreas(
        [...new Set([...doubtfulPlaces, ...held.map((one) => one.placeId)])],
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
                  runId: pair.sourceId === mapSourceId ? mapRun.line.runId : wikidataRun.line.runId,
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
      const protectedPlaces = new Set([
        ...(await store.decidedByCurator(
          followed.map((one) => one.placeId),
          tx,
        )),
        ...(await referrers.referredPlaces(followed.map((one) => one.placeId))),
      ]);
      const records = new ChangeRecords(new SqlChangeStore(tx, base));
      for (const one of followed) {
        const primary = primaryOf(linkedTo.get(one.placeId)?.map ?? []);
        const names = namesOf(one.placeId);
        const place: OfferPlace = {
          protected: protectedPlaces.has(one.placeId),
          openedArea: opened.has(one.placeId),
        };
        const desired: PlaceState =
          primary === undefined
            ? Object.fromEntries(
                [...names].map(([locale, chosen]): [string, AttributeValue] => [
                  `name:${locale}`,
                  { ...chosen.value },
                ]),
              )
            : (desiredState(primary, names, kinds, file.currency) ?? {});
        for (const attribute of Object.keys(desired).sort()) {
          const value = desired[attribute] ?? null;
          if (sameValue(value, one.state[attribute])) continue;
          const chosen = attribute.startsWith('name:') ? names.get(attribute.slice(5)) : undefined;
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
          changes[outcome] += 1;
        }
      }

      // 5. Every Place in the city it lies in — a city loaded after its Places takes them in —,
      // and the tree of every city of the country, each change of parent a record.
      await store.assignCities(tx, regionIds, file.regionId);
      let parentsChanged = 0;
      const cities = (await base.listCities()).filter((city) => regionIds.includes(city.regionId));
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
        counts: plan.counts,
      };
    });

    for (const [sourceId, line] of [
      [mapSourceId, mapRun.line],
      [wikidataSourceId, wikidataRun.line],
    ] as const) {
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
      extractSnapshotId: extract?.snapshotId ?? null,
      placesHeld: await this.placesHeld(regionIds),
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
    const known = new Set((await this.parts.base.listRegions()).map((region) => region.regionId));
    const missing = gathering.file.regions.filter((region) => !known.has(region.regionId));
    if (missing.length === 0) return;
    await this.parts.unitOfWork.run(async (tx) => {
      for (const region of missing) await this.parts.base.addRegion(tx, region);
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
