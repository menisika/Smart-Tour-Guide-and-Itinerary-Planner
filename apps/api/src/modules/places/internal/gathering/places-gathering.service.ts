import type { Database, Transaction } from '../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../ports/object-store/index.ts';
import type { NotificationsApi } from '../../../notifications/index.ts';
import type { CuratorRef, PlaceReferrers, TerritoriesApi } from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import type { ExtractDatabaseSettings } from '../sources/extract-database.ts';
import type { SnapshotCache } from '../sources/snapshot-cache.ts';
import type { SnapshotRetention } from '../sources/snapshot-retention.ts';
import {
  defaultSourceClientSettings,
  SourceClient,
  type SourceFetch,
} from '../sources/source-client.ts';
import type { SourceLedger } from '../sources/source-ledger.ts';
import { RecordedSourceAnswers } from '../sources/source-recordings.ts';
import { SourceRuns } from '../sources/source-runs.ts';
import { SourceSnapshotsStore } from '../sources/source-snapshots-store.ts';
import { httpGetOf } from '../sources/sources.providers.ts';
import type { WikidataInterfaces } from '../sources/wikidata/wikidata-connector.ts';
import { type DecisionsWritten, writeCuratorDecisions } from './curator-decisions.ts';
import { gatheringFiles } from './gathering-files.ts';
import { type GatheringReport, type GatherRead, PlacesGathering } from './places-gathering.ts';
import type { HeldRunStore } from './held-runs.ts';
import type { DoubtfulMatch, SqlGatheringStore } from './sql-gathering-store.ts';

export const PLACES_GATHERING_API = Symbol('PlacesGatheringApi');

/** What a request to gather names: the country's file, and where its Sources are asked. */
export interface GatherRequest {
  /** The gathering file of the country. */
  readonly gatheringFile: string;
  /**
   * The index of recorded answers the Sources are served from — the doubles
   * of the fixed town, with no request leaving the machine — or `null` for
   * the Sources themselves, over the network.
   */
  readonly recordings: string | null;
  /** What outside the module refers to a Place: the planning module's answer. */
  readonly referrers: PlaceReferrers;
  /**
   * Which Sources are read: both by default; one of them for its Freshness
   * Check, with the snapshot in force of the other (ADR-0031, point 15).
   */
  readonly read?: GatherRead;
  /** The clock of the run; the time it starts when left out. */
  readonly now?: Date;
  /**
   * The held run this gathering applies, released by a Curator (ADR-0031,
   * point 12): read `none`, on the snapshots in force — the held run's —, and
   * the limits lifted for it.
   */
  readonly release?: string;
}

/** What applying a Curator's decisions wrote. */
export type CuratorDecisionsReport = DecisionsWritten;

/**
 * The gathering of the base of Places (S1.3-04; ADR-0030, point 8): the job
 * `places-gather` and the job `fixed-city` start it. The queue of doubtful
 * matches is read and decided here; the console shows it in S1.3-08.
 */
export interface PlacesGatheringApi {
  gather(request: GatherRequest): Promise<GatheringReport>;
  /** Writes a Curator's decisions on a town, kept as data, through the Curator's path. */
  applyCuratorDecisions(decisionsFile: string): Promise<CuratorDecisionsReport>;
  /** The open doubtful pairs of an area opened to a Curator, or of every area, the best first. */
  doubtfulMatches(areaId: string | null): Promise<readonly DoubtfulMatch[]>;
  /**
   * A Curator's decision on a doubtful pair: accepted links the record to the
   * Place; rejected is remembered. `false` when the pair is not open.
   */
  decideDoubtfulMatch(
    pair: { readonly sourceId: string; readonly recordId: string; readonly placeId: string },
    decision: 'accepted' | 'rejected',
    curator: CuratorRef,
  ): Promise<boolean>;
}

export interface PlacesGatheringServiceParts {
  readonly database: Database;
  readonly objects: ObjectStore;
  readonly cache: SnapshotCache;
  readonly ledger: SourceLedger;
  readonly retention: SnapshotRetention;
  readonly extractDatabase: () => Promise<ExtractDatabaseSettings>;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly territories: Pick<TerritoriesApi, 'assignParents'>;
  readonly wikidataInterfaces: WikidataInterfaces;
  /** The network the Sources are asked through. */
  readonly network: SourceFetch;
  readonly userAgent: string;
  readonly base: PlacesBase;
  readonly store: SqlGatheringStore;
  readonly holds: HeldRunStore;
  readonly notifications: Pick<NotificationsApi, 'enqueue'>;
}

export class PlacesGatheringService implements PlacesGatheringApi {
  constructor(private readonly parts: PlacesGatheringServiceParts) {}

  async gather(request: GatherRequest): Promise<GatheringReport> {
    const { parts } = this;
    const gathering = await gatheringFiles.read(request.gatheringFile);
    const fetch =
      request.recordings === null
        ? parts.network
        : (await RecordedSourceAnswers.read(request.recordings)).fetch;
    const client = new SourceClient(fetch, {
      ...defaultSourceClientSettings,
      userAgent: parts.userAgent,
    });
    const snapshots = new SourceSnapshotsStore(
      parts.database,
      parts.objects,
      parts.cache,
      { userAgent: parts.userAgent },
      httpGetOf(client),
    );
    const runs = new SourceRuns({
      snapshots,
      ledger: parts.ledger,
      retention: parts.retention,
      tally: (sourceId) => client.tally(sourceId),
    });
    return new PlacesGathering({
      runs,
      snapshots,
      extractDatabase: parts.extractDatabase,
      wikimedia: new WikimediaClient(client),
      wikidataInterfaces: parts.wikidataInterfaces,
      unitOfWork: parts.unitOfWork,
      base: parts.base,
      store: parts.store,
      ledger: parts.ledger,
      territories: parts.territories,
      holds: parts.holds,
      notifications: parts.notifications,
    }).gather(gathering, request.referrers, {
      read: request.read ?? 'all',
      now: request.now ?? new Date(),
      signals: await gatheringFiles.readStatusSignals(),
      limits: await gatheringFiles.readRunLimits(),
      ...(request.release === undefined ? {} : { release: request.release }),
    });
  }

  async applyCuratorDecisions(decisionsFile: string): Promise<CuratorDecisionsReport> {
    return writeCuratorDecisions(this.parts, await gatheringFiles.readDecisions(decisionsFile));
  }

  doubtfulMatches(areaId: string | null): Promise<readonly DoubtfulMatch[]> {
    return this.parts.store.doubtful(areaId);
  }

  decideDoubtfulMatch(
    pair: { readonly sourceId: string; readonly recordId: string; readonly placeId: string },
    decision: 'accepted' | 'rejected',
    curator: CuratorRef,
  ): Promise<boolean> {
    return this.parts.unitOfWork.run((tx) =>
      this.parts.store.decide(tx, pair, decision, curator.curatorId),
    );
  }
}
