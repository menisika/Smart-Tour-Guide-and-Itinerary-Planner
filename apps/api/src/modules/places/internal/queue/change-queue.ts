import {
  attributeChangeOf,
  type AttributeValue,
  type ChangeRecord,
  type ConsoleArea,
  type ConsoleChange,
  type ConsoleChanges,
  type ConsoleChangesQuery,
  type ConsoleHeldRun,
  type CuratorEdit,
  curatorEditSchema,
  type HeldRun,
  type KeyPlaceHow,
  type PlaceName,
  type QueueChange,
  type QueuePlace,
  type SourceRunLine,
  type Undoability,
} from '@promenade/contracts';

import {
  type Database,
  sql,
  type Transaction,
  type UnitOfWork,
} from '../../../../platform/database/index.ts';
import type { JobLaunch, JobLauncher } from '../../../../ports/job-launcher/index.ts';
import {
  type ChangeQueueApi,
  type CuratorRef,
  CuratorRefusalError,
  HELD_RUN_RELEASE_JOB,
  type PlaceReferrers,
  type TerritoriesApi,
} from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { type NameValue, originKeyOf, valueIn } from '../changes/attributes.ts';
import { ChangeRecords, NotProposedError } from '../changes/change-records.ts';
import {
  recordOf,
  type RecordRow,
  referencesIn,
  SqlChangeStore,
} from '../changes/sql-change-store.ts';
import { VIEWS_SOURCE } from '../curator/console-reads.ts';
import type { GatheringReport } from '../gathering/places-gathering.ts';
import type { PlacesGatheringApi } from '../gathering/places-gathering.service.ts';
import { gatheringFiles } from '../gathering/gathering-files.ts';
import type { HeldRunRow, HeldRunStore } from '../gathering/held-runs.ts';
import { appliedReasonOf, groupIdOf, isLowRisk, sortOf, waitingReasonOf } from './change-sorts.ts';
import type { LowRiskChanges } from './low-risk.ts';
import { groupQueue, type QueueEntry, type QueueRun } from './queue-order.ts';

const DAY = 86_400_000;
/** How far back the queue shows what was applied without a person, and counts the changes of the base. */
const RECENT_DAYS = 30;
/** The weeks a usual week is the median of. */
const WEEKS = 12;
/** At most this many changes applied without a person are listed. */
const APPLIED_SHOWN = 100;

/** A country whose gathering a released run is applied by: its file, and where its Sources answer. */
export interface QueueCountry {
  readonly gatheringFile: string;
  readonly recordings: string | null;
}

/** What the queue asks of the rest of the module. */
export interface ChangeQueueParts {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  readonly base: PlacesBase;
  readonly territories: Pick<TerritoriesApi, 'assignParents'>;
  readonly holds: HeldRunStore;
  readonly gathering: Pick<PlacesGatheringApi, 'gather'>;
  /** The launcher of the jobs; `null` in a process that launches none. */
  readonly launcher: JobLauncher | null;
  /** The countries the configuration names: the fixed town's in the local environment. */
  readonly countries: () => readonly QueueCountry[];
  readonly lowRisk: () => Promise<LowRiskChanges>;
}

interface RefRow extends RecordRow {
  licence: string | null;
}

interface PlaceRow {
  place_id: string;
  kind_id: string;
  city_id: string | null;
  key_place: KeyPlaceHow | null;
  names: PlaceName[];
  views: number | null;
  area_id: string | null;
  opened: boolean;
  curator_decided: boolean;
}

/** A Place as the queue reads it, with what the routing table reads beside its values. */
interface ReadPlace {
  readonly place: QueuePlace;
  readonly cityId: string | null;
  readonly opened: boolean;
  readonly curatorDecided: boolean;
}

function attributeOf(record: ChangeRecord): string | null {
  return attributeChangeOf(record.subject)?.attribute ?? null;
}

const SHAPING = new Set(['location', 'boundary']);

function byNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * The queue of Proposed Changes and the runs held for a Curator (S1.3-08;
 * `PLC-13`, `CUR-12`; ADR-0031, points 12 and 13), behind `ChangeQueueApi`.
 * What it reads, it reads as the Place stands now; what a Curator answers is
 * change records in the caller's unit of work, through the one engine every
 * writer of a Place uses (`changes/change-records.ts`).
 */
export class ChangeQueue implements ChangeQueueApi {
  constructor(private readonly parts: ChangeQueueParts) {}

  // ── Reads ──────────────────────────────────────────────────────────────────

  async changes(
    cityId: string,
    query: ConsoleChangesQuery,
    referrers: PlaceReferrers,
    now: Date,
  ): Promise<ConsoleChanges | null> {
    const { base, database } = this.parts;
    if ((await base.findCity(cityId)) === null) return null;
    const rules = await this.parts.lowRisk();
    const since = new Date(now.getTime() - RECENT_DAYS * DAY);

    const proposed = await database.query<RefRow>(sql`
      select record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId' and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc limit 1)) as licence
        from places.change_record record
        join places.place place on place.place_id = record.place_id
        left join places.source_run run on run.run_id = record.run_id
       where record.state = 'proposed'
         and place.city_id = ${cityId}
         and place.merged_into_place_id is null
         and place.removed_at is null
         and (${query.kind ?? null}::text is null or place.kind_id = ${query.kind ?? null})
         and (${query.origin ?? null}::text is null
              or record.origin ->> 'kind' = ${query.origin ?? null})
         and (${query.area ?? null}::text is null
              or exists (select from places.area area
                          where area.area_id = ${query.area ?? null}
                            and ST_Covers(area.boundary, place.location)))
       order by record.change_record_id
    `);
    const applied = await database.query<RefRow>(sql`
      select record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId' and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc limit 1)) as licence
        from places.change_record record
        join places.place place on place.place_id = record.place_id
        left join places.source_run run on run.run_id = record.run_id
       where record.state = 'applied'
         and record.subject_kind in ('attribute', 'closed', 'reopened')
         and record.origin_key <> 'derived:tree'
         and record.created_at >= ${since}
         and place.city_id = ${cityId}
         and place.merged_into_place_id is null
         and place.removed_at is null
         and (${query.kind ?? null}::text is null or place.kind_id = ${query.kind ?? null})
         and (${query.origin ?? null}::text is null
              or record.origin ->> 'kind' = ${query.origin ?? null})
         and (${query.area ?? null}::text is null
              or exists (select from places.area area
                          where area.area_id = ${query.area ?? null}
                            and ST_Covers(area.boundary, place.location)))
       order by record.change_record_id desc
       limit ${APPLIED_SHOWN}
    `);

    const proposals = proposed.rows.map((row) => ({ record: recordOf(row), licence: row.licence }));
    const recent = applied.rows.map((row) => ({ record: recordOf(row), licence: row.licence }));
    const places = await this.readPlaces([
      ...proposals.map((one) => one.record.placeId),
      ...recent.map((one) => one.record.placeId),
    ]);
    const changes = await this.queueChanges(proposals, places, referrers, rules);
    const entries: QueueEntry[] = changes.flatMap((change) => {
      const read = places.get(change.record.placeId);
      return read === undefined ? [] : [{ change, place: read.place }];
    });

    const counts = await database.query<{ waiting: number; applied: number }>(sql`
      select (select count(*)::integer
                from places.change_record record
                join places.place place on place.place_id = record.place_id
               where record.state = 'proposed' and place.city_id = ${cityId}
                 and place.merged_into_place_id is null and place.removed_at is null) as waiting,
             (select count(*)::integer
                from places.change_record record
                join places.place place on place.place_id = record.place_id
               where record.state = 'applied'
                 and record.subject_kind in ('attribute', 'closed', 'reopened')
                 and record.origin_key <> 'derived:tree'
                 and record.created_at >= ${since}
                 and place.city_id = ${cityId}
                 and place.merged_into_place_id is null and place.removed_at is null) as applied
    `);
    const weeks = await database.query<{ week: number; changes: number }>(sql`
      select floor(extract(epoch from (${now}::timestamptz - record.created_at)) / 604800)::integer
               as week,
             count(*)::integer as changes
        from places.change_record record
       where record.subject_kind in ('attribute', 'closed', 'reopened')
         and record.state in ('applied', 'accepted')
         and record.origin_key <> 'derived:tree'
         and record.created_at > ${new Date(now.getTime() - WEEKS * 7 * DAY)}
         and record.created_at <= ${now}
       group by 1
    `);
    const significant = await database.query<{ changes: number }>(sql`
      select count(*)::integer as changes
        from places.change_record record
       where record.subject_kind in ('attribute', 'closed', 'reopened')
         and record.state in ('applied', 'accepted')
         and record.origin_key <> 'derived:tree'
         and record.created_at >= ${since}
    `);
    const weekly = Array.from(
      { length: WEEKS },
      (_, index) => weeks.rows.find((row) => row.week === index)?.changes ?? 0,
    ).sort((a, b) => a - b);
    const middle = WEEKS / 2;
    const typicalWeek = Math.floor(((weekly[middle - 1] ?? 0) + (weekly[middle] ?? 0)) / 2);

    const heldRows = await this.parts.holds.inStates(['held', 'releasing']);
    const runIds = [...new Set(entries.flatMap((entry) => entry.change.record.runId ?? []))];
    const next = await database.query<{ next_run_at: Date }>(sql`
      select next_run_at from places.freshness_check where check_id = 'map' and enabled
    `);

    return {
      cityId,
      figures: {
        waiting: counts.rows[0]?.waiting ?? 0,
        held: heldRows.filter((row) => row.state === 'held').length,
        appliedUnreviewed: counts.rows[0]?.applied ?? 0,
        significant30Days: significant.rows[0]?.changes ?? 0,
        typicalWeek,
        worstWeek: weekly[WEEKS - 1] ?? 0,
      },
      heldRuns: await Promise.all(heldRows.map((row) => this.heldRunOf(row))),
      groups: groupQueue(entries, {
        order: query.order ?? 'key',
        lowRisk: (change) => isLowRisk(change.record, change.sort, rules),
        runs: await this.runsOf(runIds),
      }),
      applied: recent.flatMap(({ record, licence }) => {
        const read = places.get(record.placeId);
        if (read === undefined) return [];
        return [
          {
            record,
            place: read.place,
            sort: sortOf(record, rules.contactKeys),
            reason: appliedReasonOf(record, read.opened),
            licence: record.origin.kind === 'source' ? licence : null,
          },
        ];
      }),
      areas: await this.areasOfCity(cityId),
      kinds: (await base.listKinds()).map((kind) => ({ kindId: kind.kindId, role: kind.role })),
      nextMapCheckAt: next.rows[0]?.next_run_at.toISOString() ?? null,
    };
  }

  async change(recordId: string, referrers: PlaceReferrers): Promise<ConsoleChange | null> {
    const found = await this.refs([recordId]);
    const one = found.get(recordId);
    if (one === undefined) return null;
    const { record, licence } = one;
    const rules = await this.parts.lowRisk();
    const places = await this.readPlaces([record.placeId]);
    const read = places.get(record.placeId);
    if (read === undefined) return null;
    const attribute = attributeOf(record);

    // The other origins' open Proposed Changes of the same attribute, side by side (ADR-0031, point 6).
    const open = await this.parts.database.query<RefRow>(sql`
      select record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId' and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc limit 1)) as licence
        from places.change_record record
        left join places.source_run run on run.run_id = record.run_id
       where record.place_id = ${record.placeId}::bigint
         and record.state = 'proposed'
         and record.attribute = ${attribute}
         and record.change_record_id <> ${recordId}::bigint
         and record.origin_key <> ${originKeyOf(record.origin)}
       order by record.change_record_id
    `);
    const [mine] = await this.queueChanges([{ record, licence }], places, referrers, rules);
    const others = await this.queueChanges(
      open.rows.map((row) => ({ record: recordOf(row), licence: row.licence })),
      places,
      referrers,
      rules,
    );

    return {
      change: {
        record,
        current: mine?.current ?? null,
        sort: sortOf(record, rules.contactKeys),
        waiting: record.state === 'proposed' ? (mine?.waiting ?? null) : null,
        applied: record.state === 'applied' ? appliedReasonOf(record, read.opened) : null,
        licence: record.origin.kind === 'source' ? licence : null,
      },
      place: read.place,
      others,
      undo:
        record.state === 'applied' || record.state === 'accepted'
          ? await this.undoabilityOf(record)
          : null,
    };
  }

  async heldRun(heldRunId: string): Promise<ConsoleHeldRun | null> {
    const row = await this.parts.holds.find(heldRunId);
    if (row === null) return null;
    const sources = await this.parts.database.query<{ source_id: string }>(sql`
      select distinct source_id from places.source_run
       where run_id = any(${[...row.sourceRunIds]}::bigint[])
    `);
    const lines = await this.parts.database.query<{
      run_id: string;
      source_id: string;
      finished_at: Date;
      state: 'succeeded' | 'failed';
      records_fetched: number | null;
      proposed: number;
      applied: number;
      held: boolean;
    }>(sql`
      select run.run_id::text as run_id, run.source_id, run.finished_at, run.state,
             run.records_fetched,
             (select count(*)::integer from places.change_record record
               where record.run_id = run.run_id and record.state <> 'applied'
                 and record.subject_kind in ('attribute', 'closed', 'reopened')) as proposed,
             (select count(*)::integer from places.change_record record
               where record.run_id = run.run_id and record.state = 'applied'
                 and record.subject_kind in ('attribute', 'closed', 'reopened')) as applied,
             exists (select from places.held_run held
                      where run.run_id = any(held.source_run_ids)
                        and held.state <> 'released') as held
        from places.source_run run
       where run.source_id = any(${sources.rows.map((one) => one.source_id)}::text[])
         and run.area_id = ${row.regionId}
       order by run.finished_at desc, run.run_id desc
       limit 12
    `);
    const history: SourceRunLine[] = lines.rows.map((line) => ({
      runId: line.run_id,
      sourceId: line.source_id,
      at: line.finished_at.toISOString(),
      read: line.records_fetched,
      proposed: line.proposed,
      applied: line.applied,
      outcome: line.state === 'failed' ? 'failed' : line.held ? 'held' : 'passed',
    }));
    return { run: await this.heldRunOf(row), history };
  }

  // ── The Curator's answers ──────────────────────────────────────────────────

  async accept(
    tx: Transaction,
    recordId: string,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const { records, proposal, cityId } = await this.proposal(tx, recordId);
    const accepted = await this.answered(() => records.accept(recordId, curator), recordId);
    await this.reshape(tx, proposal, cityId);
    return [accepted];
  }

  async reject(
    tx: Transaction,
    recordId: string,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const { records } = await this.proposal(tx, recordId);
    return [await this.answered(() => records.reject(recordId, curator), recordId)];
  }

  async editAndAccept(
    tx: Transaction,
    recordId: string,
    value: AttributeValue,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const { records, proposal, cityId } = await this.proposal(tx, recordId);
    const change = attributeChangeOf(proposal.subject);
    if (change === null) {
      throw new CuratorRefusalError('console.edit-refused', 'This change has no value to edit.');
    }
    const stored = await this.curatorValue(change.attribute, change.to, value);
    const edited = await this.answered(
      () => records.editAndAccept(recordId, stored, curator),
      recordId,
    );
    await this.reshape(tx, proposal, cityId);
    return [edited];
  }

  async acceptGroup(
    tx: Transaction,
    groupId: string,
    recordIds: readonly string[],
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const refused = (why: string) => new CuratorRefusalError('console.group-refused', why);
    if (new Set(recordIds).size !== recordIds.length) {
      throw refused('A record is named twice.');
    }
    const rules = await this.parts.lowRisk();
    const store = new SqlChangeStore(tx, this.parts.base);
    const ordered = [...recordIds].sort(byNumber);
    // Every record first: a group is accepted whole, or not at all.
    const proposals: ChangeRecord[] = [];
    for (const recordId of ordered) {
      const record = await store.record(recordId);
      if (record?.state !== 'proposed') {
        throw refused(`The record ${recordId} is not an open Proposed Change.`);
      }
      const sort = sortOf(record, rules.contactKeys);
      if (groupIdOf(record, sort) !== groupId) {
        throw refused(`The record ${recordId} is not of the group ${groupId}.`);
      }
      if (!isLowRisk(record, sort, rules)) {
        throw refused(`The record ${recordId} is not of low risk: it is answered alone.`);
      }
      proposals.push(record);
    }
    const accepted: ChangeRecord[] = [];
    for (const proposal of proposals) {
      await this.takePlace(tx, proposal.placeId);
      const records = new ChangeRecords(store);
      accepted.push(
        await this.answered(() => records.accept(proposal.recordId, curator), proposal.recordId),
      );
    }
    return accepted;
  }

  async releaseHeldRun(
    tx: Transaction,
    heldRunId: string,
    curator: CuratorRef,
    now: Date,
  ): Promise<HeldRun> {
    const row = await this.decidable(tx, heldRunId, ['held', 'releasing']);
    const latest = await this.parts.holds.latestOf(row.regionId, tx);
    if (latest !== row.heldRunId) {
      throw new CuratorRefusalError(
        'console.held-run-decided',
        `A later run over ${row.regionId} was held: the run ${heldRunId} is superseded by it.`,
      );
    }
    await this.parts.holds.decide(tx, heldRunId, 'releasing', curator.curatorId, now);
    return this.heldRunOf({
      ...row,
      state: 'releasing',
      decidedAt: now,
      decidedBy: curator.curatorId,
    });
  }

  async launchRelease(heldRunId: string, now: Date): Promise<JobLaunch> {
    if (this.parts.launcher === null) {
      throw new Error('This process launches no job: a held run is released through the API.');
    }
    const minute = now.toISOString().slice(0, 16);
    return this.parts.launcher.launch({
      target: { kind: 'job', name: HELD_RUN_RELEASE_JOB, args: [heldRunId] },
      idempotencyKey: `places.held-run-release:${heldRunId}@${minute}`,
    });
  }

  async discardHeldRun(
    tx: Transaction,
    heldRunId: string,
    curator: CuratorRef,
    now: Date,
  ): Promise<HeldRun> {
    const row = await this.decidable(tx, heldRunId, ['held']);
    await this.parts.holds.decide(tx, heldRunId, 'discarded', curator.curatorId, now);
    return this.heldRunOf({
      ...row,
      state: 'discarded',
      decidedAt: now,
      decidedBy: curator.curatorId,
    });
  }

  async applyRelease(
    heldRunId: string,
    referrers: PlaceReferrers,
    now: Date,
  ): Promise<GatheringReport> {
    const row = await this.parts.holds.find(heldRunId);
    if (row === null) throw new Error(`No held run "${heldRunId}".`);
    for (const country of this.parts.countries()) {
      const { file } = await gatheringFiles.read(country.gatheringFile);
      if (file.regionId !== row.regionId) continue;
      return this.parts.gathering.gather({
        gatheringFile: country.gatheringFile,
        recordings: country.recordings,
        referrers,
        read: 'none',
        now,
        release: heldRunId,
      });
    }
    throw new Error(
      `No country the configuration names is ${row.regionId}: the held run ${heldRunId} cannot be applied here.`,
    );
  }

  // ── Parts ──────────────────────────────────────────────────────────────────

  /** A Proposed Change and its Place, taken for update; refuses one that is not there or decided. */
  private async proposal(
    tx: Transaction,
    recordId: string,
  ): Promise<{ records: ChangeRecords; proposal: ChangeRecord; cityId: string | null }> {
    const store = new SqlChangeStore(tx, this.parts.base);
    const proposal = await store.record(recordId);
    if (proposal === null) {
      throw new CuratorRefusalError('console.change-unknown', `No change record "${recordId}".`);
    }
    const cityId = await this.takePlace(tx, proposal.placeId);
    if (proposal.state !== 'proposed') {
      throw new CuratorRefusalError(
        'console.change-decided',
        `The change record ${recordId} is ${proposal.state}: it is decided already.`,
      );
    }
    return { records: new ChangeRecords(store), proposal, cityId };
  }

  /** The row of a Place, held until the unit of work ends; refuses one merged into another. */
  private async takePlace(tx: Transaction, placeId: string): Promise<string | null> {
    const found = await tx.query<{
      city_id: string | null;
      merged_into_place_id: string | null;
      removed_at: Date | null;
    }>(sql`
      select city_id, merged_into_place_id::text as merged_into_place_id, removed_at
        from places.place where place_id = ${placeId}::bigint for update
    `);
    const [row] = found.rows;
    if (row?.removed_at !== null) {
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    }
    if (row.merged_into_place_id !== null) {
      throw new CuratorRefusalError(
        'console.place-merged',
        `The Place ${placeId} was merged into ${row.merged_into_place_id}: it is changed there.`,
      );
    }
    return row.city_id;
  }

  /** The engine's refusal of a record decided meanwhile, as the console's. */
  private async answered(
    work: () => Promise<ChangeRecord>,
    recordId: string,
  ): Promise<ChangeRecord> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof NotProposedError) {
        throw new CuratorRefusalError(
          'console.change-decided',
          `The change record ${recordId} is ${error.state}: it is decided already.`,
        );
      }
      throw error;
    }
  }

  /** A change of where a Place stands moves it in the tree of Territories. */
  private async reshape(
    tx: Transaction,
    proposal: ChangeRecord,
    cityId: string | null,
  ): Promise<void> {
    const attribute = attributeOf(proposal);
    if (attribute !== null && SHAPING.has(attribute) && cityId !== null) {
      await this.parts.territories.assignParents(tx, cityId);
    }
  }

  /**
   * The Curator's value for the attribute of a Proposed Change, checked as an
   * edit of the Place editor is, and marked as the Curator's: the hours, a
   * name — the local one stays the local one —, the status, the kind.
   */
  private async curatorValue(
    attribute: string,
    proposed: AttributeValue,
    value: AttributeValue,
  ): Promise<AttributeValue> {
    const refused = (why: string) => new CuratorRefusalError('console.edit-refused', why);
    let edit: unknown;
    if (attribute.startsWith('name:')) {
      const name = (value as { name?: unknown } | null)?.name;
      edit = { attribute: 'name', locale: attribute.slice(5), value: name };
    } else if (['status', 'kindId', 'openingHours'].includes(attribute)) {
      edit = { attribute, value };
    } else {
      throw refused(`The ${attribute} of a Place is corrected on its page, not here.`);
    }
    const parsed = curatorEditSchema.safeParse(edit);
    if (!parsed.success) throw refused(`The value does not fit ${attribute}.`);
    const checked: CuratorEdit = parsed.data;
    switch (checked.attribute) {
      case 'name': {
        if (checked.value === null) throw refused('A name is corrected, not taken away, here.');
        const local = (proposed as unknown as NameValue | null)?.local ?? false;
        return { name: checked.value, origin: 'curator', local };
      }
      case 'kindId': {
        const kinds = await this.parts.base.listKinds();
        if (!kinds.some((kind) => kind.kindId === checked.value)) {
          throw refused(`The base keeps no kind "${checked.value}".`);
        }
        return checked.value;
      }
      case 'openingHours':
        return checked.value === null
          ? null
          : {
              openingHours: checked.value.openingHours,
              hoursConfidence: checked.value.hoursConfidence,
            };
      case 'status':
        return checked.value;
      default:
        throw refused(`The ${attribute} of a Place is corrected on its page, not here.`);
    }
  }

  /** A held run a Curator may still answer, taken for update. */
  private async decidable(
    tx: Transaction,
    heldRunId: string,
    states: readonly HeldRunRow['state'][],
  ): Promise<HeldRunRow> {
    const row = await this.parts.holds.take(tx, heldRunId);
    if (row === null) {
      throw new CuratorRefusalError('console.held-run-unknown', `No held run "${heldRunId}".`);
    }
    if (!states.includes(row.state)) {
      throw new CuratorRefusalError(
        'console.held-run-decided',
        `The run ${heldRunId} is ${row.state}: it was answered already.`,
      );
    }
    return row;
  }

  private async heldRunOf(row: HeldRunRow): Promise<HeldRun> {
    const sources = await this.parts.database.query<{ source_id: string }>(sql`
      select distinct source_id from places.source_run
       where run_id = any(${[...row.sourceRunIds]}::bigint[])
       order by source_id
    `);
    return {
      heldRunId: row.heldRunId,
      regionId: row.regionId,
      checkId: row.checkId,
      sourceIds: sources.rows.map((one) => one.source_id),
      heldAt: row.heldAt.toISOString(),
      state: row.state,
      closures: { would: row.closures, limit: row.closureLimit },
      area:
        row.area === null
          ? null
          : {
              areaId: row.area.areaId,
              names: (await this.parts.base.namesOfArea(row.area.areaId)).map((name) => ({
                ...name,
              })),
              places: row.area.places,
              changed: row.area.changed,
              perMille: row.area.perMille,
              limitPerMille: row.shareLimitPerMille,
              minimumPlaces: row.shareMinimumPlaces,
            },
      over: { ...row.over },
      would: { ...row.would },
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decidedBy: row.decidedBy,
    };
  }

  /** Records by their identifiers, each with the licence of the Source of its run. */
  private async refs(
    recordIds: readonly string[],
  ): Promise<Map<string, { record: ChangeRecord; licence: string | null }>> {
    const keys = [...new Set(recordIds.filter((id) => issuedKeyOf(id) !== null))];
    if (keys.length === 0) return new Map();
    const found = await this.parts.database.query<RefRow>(sql`
      select record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId' and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc limit 1)) as licence
        from places.change_record record
        left join places.source_run run on run.run_id = record.run_id
       where record.change_record_id = any(${keys}::bigint[]) and record.subject is not null
    `);
    return new Map(
      found.rows.map((row) => [
        row.change_record_id,
        { record: recordOf(row), licence: row.licence },
      ]),
    );
  }

  /** The Places the queue names, with what the routing table reads of them. */
  private async readPlaces(placeIds: readonly string[]): Promise<Map<string, ReadPlace>> {
    const keys = [...new Set(placeIds.filter((id) => issuedKeyOf(id) !== null))];
    if (keys.length === 0) return new Map();
    const found = await this.parts.database.query<PlaceRow>(sql`
      select place.place_id::text as place_id, place.kind_id, place.city_id, place.key_place,
             (select coalesce(jsonb_agg(jsonb_build_object(
                       'locale', named.locale, 'name', named.name,
                       'origin', named.origin, 'local', named.is_local)
                       order by named.is_local desc, named.locale), '[]'::jsonb)
                from places.place_name named where named.place_id = place.place_id) as names,
             (select round(observed.value)::integer
                from places.popularity_observation observed
               where observed.place_id = place.place_id
                 and observed.source_id = ${VIEWS_SOURCE}
                 and observed.found
               order by observed.period desc limit 1) as views,
             (select area.area_id from places.area area
               where ST_Covers(area.boundary, place.location)
               order by ST_Area(area.boundary), area.area_id limit 1) as area_id,
             exists (select from places.area area
                      where area.opened_to_curator
                        and ST_Covers(area.boundary, place.location)) as opened,
             exists (select from places.change_record record
                      where record.place_id = place.place_id
                        and (record.origin_key = 'curator' or record.decided_by is not null))
               as curator_decided
        from places.place place
       where place.place_id = any(${keys}::bigint[])
    `);
    return new Map(
      found.rows.map((row) => [
        row.place_id,
        {
          place: {
            placeId: row.place_id,
            kindId: row.kind_id,
            names: row.names,
            keyPlace: row.key_place === null ? null : { how: row.key_place },
            views: row.views,
            areaId: row.area_id,
          },
          cityId: row.city_id,
          opened: row.opened,
          curatorDecided: row.curator_decided,
        },
      ]),
    );
  }

  /** Open Proposed Changes with the current value, their sort and why each waits. */
  private async queueChanges(
    proposals: readonly { readonly record: ChangeRecord; readonly licence: string | null }[],
    places: ReadonlyMap<string, ReadPlace>,
    referrers: PlaceReferrers,
    rules: LowRiskChanges,
  ): Promise<QueueChange[]> {
    if (proposals.length === 0) return [];
    const placeIds = [...new Set(proposals.map((one) => one.record.placeId))];
    const referred = await referrers.referredPlaces(placeIds);
    return this.parts.unitOfWork.run(async (tx) => {
      const store = new SqlChangeStore(tx, this.parts.base);
      const states = new Map<string, Awaited<ReturnType<SqlChangeStore['stateOf']>>>();
      const references = new Map<string, Awaited<ReturnType<PlacesBase['referencesOfPlace']>>>();
      for (const placeId of placeIds) {
        states.set(placeId, await store.stateOf(placeId));
        references.set(placeId, await this.parts.base.referencesOfPlace(placeId, tx));
      }
      const setters = new Map<string, ChangeRecord | null>();
      const answer: QueueChange[] = [];
      for (const { record, licence } of proposals) {
        const attribute = attributeOf(record);
        const state = states.get(record.placeId) ?? null;
        const refs = references.get(record.placeId) ?? null;
        const current = attribute === null || state === null ? null : valueIn(state, attribute);
        const setBy =
          attribute === null || refs === null ? null : referencesIn(refs, attribute).setBy;
        if (setBy !== null && !setters.has(setBy)) setters.set(setBy, await store.record(setBy));
        const setter = setBy === null ? null : (setters.get(setBy) ?? null);
        const read = places.get(record.placeId);
        const sort = sortOf(record, rules.contactKeys);
        answer.push({
          record,
          current,
          sort,
          waiting: waitingReasonOf(record, {
            attribute,
            current,
            setByCurator:
              setter !== null && (setter.origin.kind === 'curator' || setter.state === 'accepted'),
            protected: (read?.curatorDecided ?? false) || referred.has(record.placeId),
            openedArea: read?.opened ?? false,
          }),
          licence: record.origin.kind === 'source' ? licence : null,
        });
      }
      return answer;
    });
  }

  /** Whether a change that was applied or accepted can be undone (ADR-0031, point 5). */
  private async undoabilityOf(record: ChangeRecord): Promise<Undoability> {
    const change = attributeChangeOf(record.subject);
    if (change === null) return { allowed: false, reason: 'not-a-change', later: null };
    const later = await this.parts.database.query<{
      change_record_id: string;
      created_at: Date;
    }>(sql`
      select change_record_id::text as change_record_id, created_at
        from places.change_record
       where place_id = ${record.placeId}::bigint
         and change_record_id > ${record.recordId}::bigint
         and state in ('applied', 'accepted')
         and subject_kind in ('attribute', 'closed', 'reopened')
         and attribute = ${change.attribute}
       order by change_record_id limit 1
    `);
    const [found] = later.rows;
    return found === undefined
      ? { allowed: true }
      : {
          allowed: false,
          reason: 'changed-since',
          later: { recordId: found.change_record_id, at: found.created_at.toISOString() },
        };
  }

  /** The runs of Sources a queue names, with the Freshness Check that reads each Source. */
  private async runsOf(runIds: readonly string[]): Promise<Map<string, QueueRun>> {
    if (runIds.length === 0) return new Map();
    const found = await this.parts.database.query<{
      run_id: string;
      source_id: string;
      finished_at: Date;
    }>(sql`
      select run_id::text as run_id, source_id, finished_at
        from places.source_run where run_id = any(${[...runIds]}::bigint[])
    `);
    const checks = await this.checksOfSources();
    return new Map(
      found.rows.map((row) => [
        row.run_id,
        {
          runId: row.run_id,
          sourceId: row.source_id,
          checkId: checks.get(row.source_id) ?? null,
          at: row.finished_at.toISOString(),
        },
      ]),
    );
  }

  /** Which Freshness Check reads each Source, as the gathering files of the countries name them. */
  private async checksOfSources(): Promise<Map<string, string>> {
    const checks = new Map<string, string>();
    for (const country of this.parts.countries()) {
      const { file } = await gatheringFiles.read(country.gatheringFile);
      checks.set(file.extract.sourceId, 'map');
      checks.set(file.wikidata.sourceId, 'wikidata');
    }
    return checks;
  }

  private async areasOfCity(cityId: string): Promise<ConsoleArea[]> {
    const found = await this.parts.database.query<{ area_id: string; opened_to_curator: boolean }>(
      sql`
        select area_id, opened_to_curator from places.area where city_id = ${cityId}
         order by area_id
      `,
    );
    const areas: ConsoleArea[] = [];
    for (const row of found.rows) {
      areas.push({
        areaId: row.area_id,
        names: (await this.parts.base.namesOfArea(row.area_id)).map((name) => ({ ...name })),
        openedToCurator: row.opened_to_curator,
      });
    }
    return areas;
  }
}
