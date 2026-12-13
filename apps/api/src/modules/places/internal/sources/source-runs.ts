import { Logger } from '@nestjs/common';

import { canonicalJson, canonicalJsonBytes } from '../city-version/canonical-json.ts';
import {
  type ConnectorFetch,
  type FetchContext,
  NO_REQUESTS,
  type RequestTally,
  type SourceArea,
  type SourceConnector,
  type SourceLicence,
} from './source-connector.ts';
import type { RecordCounts, SourceLedger, SourceRunEntry, SourceRunLine } from './source-ledger.ts';
import type { SourceRecord } from './source-records.ts';
import type { SnapshotRetention } from './snapshot-retention.ts';
import {
  SnapshotObjectMissingError,
  type SourceSnapshot,
  type SourceSnapshots,
} from './source-snapshots.ts';

export const SOURCE_RUNS = Symbol('SourceRuns');

/** What a run of a Source left behind when it succeeded. */
export interface SucceededRun<Record extends SourceRecord> {
  readonly state: 'succeeded';
  readonly line: SourceRunLine;
  /** The filtered snapshot of the records: the one in force from now on. */
  readonly snapshot: SourceSnapshot;
  /** In ascending order of identifier. */
  readonly records: readonly Record[];
  readonly fullCopies: readonly SourceSnapshot[];
  /** The identifiers of the records added, altered and removed since the snapshot in force. */
  readonly changes: {
    readonly added: readonly string[];
    readonly altered: readonly string[];
    readonly removed: readonly string[];
  };
}

/** What a run of a Source left behind when it failed: the line, and the snapshot still in force. */
export interface FailedRun {
  readonly state: 'failed';
  readonly line: SourceRunLine;
  readonly failure: string;
  /** The last line that succeeded, whose snapshot stays in force (`NFR-11`); `null` when none did. */
  readonly inForce: SourceRunLine | null;
}

export type SourceRunOutcome<Record extends SourceRecord> = SucceededRun<Record> | FailedRun;

/** The snapshot in force for a Source and an area, with its records. */
export interface RecordsInForce<Record extends SourceRecord> {
  readonly line: SourceRunLine;
  readonly snapshot: SourceSnapshot;
  readonly records: readonly Record[];
}

/** A run took longer than it is allowed. */
export class SourceRunTimeoutError extends Error {
  constructor(sourceId: string, milliseconds: number) {
    super(`The run of "${sourceId}" took longer than ${String(milliseconds)} ms and was given up.`);
    this.name = 'SourceRunTimeoutError';
  }
}

/** A document of records that is not what a run writes. */
export class RecordsDocumentError extends Error {
  constructor(snapshotId: string, problem: string) {
    super(`The snapshot ${snapshotId} is not a document of records: ${problem}.`);
    this.name = 'RecordsDocumentError';
  }
}

export interface SourceRunsSettings {
  /** How long one run may take before it is given up and recorded as failed. */
  readonly timeoutMs: number;
  /** How many runs that succeeded keep their snapshots, per Source and area, beyond those held otherwise. */
  readonly keepRuns: number;
}

/** Six hours: the extract of a country downloads in minutes, and a first run of Wikidata in a quarter hour. */
export const defaultSourceRunsSettings: SourceRunsSettings = {
  timeoutMs: 6 * 60 * 60 * 1000,
  keepRuns: 3,
};

export interface SourceRunsParts {
  readonly snapshots: Pick<SourceSnapshots, 'keep' | 'content' | 'byId'>;
  readonly ledger: SourceLedger;
  /** How many requests a Source has been sent: the client of every Source counts them. */
  readonly tally?: (sourceId: string) => RequestTally;
  /** The rule that removes old snapshots after a run that succeeded; left out, nothing is removed. */
  readonly retention?: SnapshotRetention;
  readonly now?: () => Date;
  readonly settings?: Partial<SourceRunsSettings>;
}

/** The document a run keeps of its records: one per run, in canonical JSON. */
interface RecordsDocument {
  readonly sourceId: string;
  readonly areaId: string;
  readonly licence: SourceLicence;
  readonly upstreamDate: string | null;
  readonly records: readonly SourceRecord[];
}

/** What a record says, apart from when and where it was read: what a change is measured by. */
function sayingOf(record: SourceRecord): string {
  const { retrieval: _retrieval, ...saying } = record;
  return canonicalJson(saying as unknown as Parameters<typeof canonicalJson>[0]);
}

function byId(a: SourceRecord, b: SourceRecord): number {
  return a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function minus(after: RequestTally, before: RequestTally): RequestTally {
  return {
    sent: after.sent - before.sent,
    throttled: after.throttled - before.throttled,
    failed: after.failed - before.failed,
  };
}

/**
 * Runs the connectors of the Sources (S1.3-03; ADR-0030, points 5, 10;
 * `NFR-11`). A run of a Source over an area:
 *
 * 1. reads the records of the snapshot in force — the snapshot of the last
 *    line of the ledger that succeeded — and hands them to the connector;
 * 2. lets the connector fetch, within the time a run is allowed;
 * 3. keeps what it fetched as one filtered snapshot in the private bucket: a
 *    document of the records, in canonical JSON, so that the same records are
 *    the same snapshot;
 * 4. counts the records added, altered and removed since the snapshot in
 *    force, by what they say, not by when they were read;
 * 5. writes one line in the ledger, with the requests the client of the
 *    Sources counted;
 * 6. removes the old snapshots nothing holds any more.
 *
 * Whatever fails before the line — the Source, the time allowed, the object
 * store — writes a line of failure instead, and the snapshot in force stays
 * what it was. A line the ledger itself cannot take is the one failure that
 * is thrown.
 *
 * A snapshot in force that cannot be read for good — its object is gone from
 * the bucket, or it is not a document of records — would fail every run after
 * it. It is taken for no snapshot at all: the connector fetches in full, every
 * record counts as added, and the line says why the snapshot it replaces was
 * not read. A store that is only down for now still fails the run, and the
 * next run reads the snapshot in force again.
 */
export class SourceRuns {
  private readonly logger = new Logger('sources');
  private readonly settings: SourceRunsSettings;

  constructor(private readonly parts: SourceRunsParts) {
    this.settings = { ...defaultSourceRunsSettings, ...parts.settings };
  }

  /** Runs a connector over an area. */
  run<Record extends SourceRecord>(
    connector: SourceConnector<Record>,
    area: SourceArea,
    options: { readonly timeoutMs?: number } = {},
  ): Promise<SourceRunOutcome<Record>> {
    return this.record(
      { sourceId: connector.sourceId, licence: connector.licence, areaId: area.areaId },
      (context) => connector.fetch(area, context),
      options,
    );
  }

  /**
   * Runs a fetch that is not a connector's own — a Source of popularity
   * observing the Places of a city — as a run of the Source over the area.
   */
  async record<Record extends SourceRecord>(
    identity: {
      readonly sourceId: string;
      readonly licence: SourceLicence;
      readonly areaId: string;
    },
    fetch: (context: FetchContext<Record>) => Promise<ConnectorFetch<Record>>,
    options: { readonly timeoutMs?: number } = {},
  ): Promise<SourceRunOutcome<Record>> {
    const now = this.parts.now ?? (() => new Date());
    const tally = this.parts.tally ?? (() => NO_REQUESTS);
    const startedAt = now();
    const before = tally(identity.sourceId);
    const timeoutMs = options.timeoutMs ?? this.settings.timeoutMs;
    let previousUnreadable: string | null = null;
    const lineOf = (
      fields: Pick<SourceRunEntry, 'state' | 'records' | 'snapshotId' | 'fullCopies' | 'failure'>,
    ): SourceRunEntry => {
      const finishedAt = now();
      return {
        sourceId: identity.sourceId,
        areaId: identity.areaId,
        licence: { name: identity.licence.name, class: identity.licence.class },
        startedAt,
        finishedAt: finishedAt < startedAt ? startedAt : finishedAt,
        matched: null,
        unmatched: null,
        requests: minus(tally(identity.sourceId), before),
        previousUnreadable,
        ...fields,
      };
    };

    const inForceLine = await this.parts.ledger.lastSucceeded(identity.sourceId, identity.areaId);
    let kept: {
      snapshot: SourceSnapshot;
      records: readonly Record[];
      fetched: ConnectorFetch<Record>;
      counts: RecordCounts;
      changes: SucceededRun<Record>['changes'];
    };
    try {
      let previous: RecordsInForce<Record> | null = null;
      if (inForceLine !== null) {
        try {
          previous = await this.recordsOf<Record>(inForceLine);
        } catch (error) {
          if (!(
            error instanceof RecordsDocumentError || error instanceof SnapshotObjectMissingError
          )) {
            throw error;
          }
          previousUnreadable = messageOf(error);
          this.logger.warn(
            `sources.previous-unreadable source=${identity.sourceId} area=${identity.areaId}: ${previousUnreadable}`,
          );
        }
      }
      const fetched = await this.withinTime(identity.sourceId, timeoutMs, (signal) =>
        fetch({ previous: previous?.records ?? null, now: startedAt, signal }),
      );
      const records = this.checked(identity, fetched.records);
      const changes = changesOf(previous?.records ?? [], records);
      const document: RecordsDocument = {
        sourceId: identity.sourceId,
        areaId: identity.areaId,
        licence: identity.licence,
        upstreamDate: fetched.upstreamDate,
        records,
      };
      const snapshot = await this.parts.snapshots.keep({
        sourceId: identity.sourceId,
        address: fetched.address,
        file: {
          content: canonicalJsonBytes(
            document as unknown as Parameters<typeof canonicalJsonBytes>[0],
          ),
        },
        mediaType: 'application/json',
        extension: 'json',
        upstreamDate: fetched.upstreamDate,
        licence: identity.licence.class,
      });
      kept = {
        snapshot,
        records,
        fetched,
        changes,
        counts: {
          fetched: records.length,
          added: changes.added.length,
          altered: changes.altered.length,
          removed: changes.removed.length,
        },
      };
    } catch (error) {
      const failure = messageOf(error);
      this.logger.warn(
        `sources.run-failed source=${identity.sourceId} area=${identity.areaId}: ${failure}`,
      );
      const line = await this.parts.ledger.record(
        lineOf({ state: 'failed', records: null, snapshotId: null, fullCopies: [], failure }),
      );
      return { state: 'failed', line, failure, inForce: inForceLine };
    }

    const line = await this.parts.ledger.record(
      lineOf({
        state: 'succeeded',
        records: kept.counts,
        snapshotId: kept.snapshot.snapshotId,
        fullCopies: kept.fetched.fullCopies.map((copy) => copy.snapshotId),
        failure: null,
      }),
    );
    await this.removeOld(identity.sourceId);
    return {
      state: 'succeeded',
      line,
      snapshot: kept.snapshot,
      records: kept.records,
      fullCopies: kept.fetched.fullCopies,
      changes: kept.changes,
    };
  }

  /** The snapshot in force for a Source and an area, with its records; `null` when no run succeeded. */
  async inForce<Record extends SourceRecord>(
    sourceId: string,
    areaId: string,
  ): Promise<RecordsInForce<Record> | null> {
    const line = await this.parts.ledger.lastSucceeded(sourceId, areaId);
    return line === null ? null : this.recordsOf<Record>(line);
  }

  private async recordsOf<Record extends SourceRecord>(
    line: SourceRunLine,
  ): Promise<RecordsInForce<Record>> {
    const snapshotId = line.snapshotId ?? '';
    const snapshot = await this.parts.snapshots.byId(snapshotId);
    if (snapshot === null)
      throw new RecordsDocumentError(snapshotId, 'no such snapshot is recorded');
    const text = new TextDecoder().decode(await this.parts.snapshots.content(snapshot));
    let document: unknown;
    try {
      document = JSON.parse(text);
    } catch {
      throw new RecordsDocumentError(snapshotId, 'it is not JSON');
    }
    const records = (document as Partial<RecordsDocument> | null)?.records;
    if (
      !Array.isArray(records) ||
      !records.every(
        (one: unknown) =>
          typeof one === 'object' &&
          one !== null &&
          (one as SourceRecord).sourceId === line.sourceId &&
          typeof (one as SourceRecord).recordId === 'string',
      )
    ) {
      throw new RecordsDocumentError(snapshotId, `it holds no records of "${line.sourceId}"`);
    }
    return { line, snapshot, records: records as Record[] };
  }

  /** The records in ascending order of identifier; a record of another Source, or twice, is refused. */
  private checked<Record extends SourceRecord>(
    identity: { readonly sourceId: string; readonly licence: SourceLicence },
    records: readonly Record[],
  ): readonly Record[] {
    const sorted = [...records].sort(byId);
    for (let index = 0; index < sorted.length; index += 1) {
      const record = sorted[index];
      if (record === undefined) continue;
      if (record.sourceId !== identity.sourceId) {
        throw new Error(
          `The connector of "${identity.sourceId}" gave a record of "${record.sourceId}".`,
        );
      }
      if (record.licence.name !== identity.licence.name) {
        throw new Error(
          `The record ${record.recordId} of "${identity.sourceId}" carries the licence ${record.licence.name}, not ${identity.licence.name}.`,
        );
      }
      if (sorted[index - 1]?.recordId === record.recordId) {
        throw new Error(`The connector of "${identity.sourceId}" gave ${record.recordId} twice.`);
      }
    }
    return sorted;
  }

  /**
   * The fetch, given up when it takes longer than allowed: the connector is
   * told to stop. The deadline is a timer, cleared when the fetch ends; runs
   * are started by the batch jobs alone (ADR-0024).
   */
  private async withinTime<Result>(
    sourceId: string,
    timeoutMs: number,
    work: (signal: AbortSignal) => Promise<Result>,
  ): Promise<Result> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new SourceRunTimeoutError(sourceId, timeoutMs);
        controller.abort(error);
        reject(error);
      }, timeoutMs);
    });
    try {
      return await Promise.race([work(controller.signal), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async removeOld(sourceId: string): Promise<void> {
    if (this.parts.retention === undefined) return;
    try {
      const removed = await this.parts.retention.removeOld(sourceId, this.settings.keepRuns);
      if (removed.length > 0) {
        this.logger.log(`sources.snapshots-removed source=${sourceId} count=${removed.length}`);
      }
    } catch (error) {
      // What is not removed now is removed after the next run: a run that succeeded stays so.
      this.logger.warn(`sources.retention-failed source=${sourceId}: ${messageOf(error)}`);
    }
  }
}

/** What changed between the records in force and the new ones, both in ascending order of identifier. */
export function changesOf(
  before: readonly SourceRecord[],
  after: readonly SourceRecord[],
): SucceededRun<SourceRecord>['changes'] {
  const earlier = new Map(before.map((record) => [record.recordId, sayingOf(record)]));
  const added: string[] = [];
  const altered: string[] = [];
  for (const record of after) {
    const said = earlier.get(record.recordId);
    if (said === undefined) added.push(record.recordId);
    else if (said !== sayingOf(record)) altered.push(record.recordId);
    earlier.delete(record.recordId);
  }
  return { added, altered, removed: [...earlier.keys()].sort() };
}
