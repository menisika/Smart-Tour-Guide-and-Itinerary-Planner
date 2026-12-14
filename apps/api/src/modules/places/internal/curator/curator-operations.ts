import {
  attributeOfEdit,
  type AttributeValue,
  type ChangeRecord,
  type CuratorEdit,
  type SourceRecordRef,
} from '@promenade/contracts';

import { sql, type Transaction } from '../../../../platform/database/index.ts';
import {
  type CuratorOutcome,
  type CuratorRef,
  CuratorRefusalError,
  type DossierRelinker,
  type MoveOutcome,
  type SplitOutcome,
  type TerritoriesApi,
} from '../../places.api.ts';
import type { NewPlace, PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { type NameValue, type PlaceState, sameValue, valueIn } from '../changes/attributes.ts';
import {
  ChangeRecordNotFoundError,
  ChangeRecords,
  UndoRefusedError,
} from '../changes/change-records.ts';
import { SqlChangeStore } from '../changes/sql-change-store.ts';

/** The kind of Place a Curator selects for Routes; no other kind is a Venue (`PLC-6`; ADR-0031, point 22). */
const VENUE_KIND = 'venue';

/** Attributes whose change can move a Place in the tree of Territories. */
const SHAPING = new Set(['boundary', 'location']);

/** What the operations read of a Place's row before they change it. */
interface PlaceRow {
  place_id: string;
  city_id: string | null;
  merged_into_place_id: string | null;
  removed_at: Date | null;
}

const linkKey = (link: SourceRecordRef) => `${link.sourceId} ${link.recordId}`;

/**
 * The Curator's operations on Places (S1.3-05), each change records in the
 * caller's unit of work. See `CuratorApi` for what each promises.
 *
 * Every operation first takes the rows of the Places it changes `for update`,
 * so that two Curators working on one Place follow one another instead of
 * interleaving, and refuses a Place merged into another: it is changed where
 * it was merged.
 */
export class CuratorOperations {
  constructor(
    private readonly base: PlacesBase,
    private readonly territories: TerritoriesApi,
  ) {}

  private recordsIn(tx: Transaction): { records: ChangeRecords; store: SqlChangeStore } {
    const store = new SqlChangeStore(tx, this.base);
    return { records: new ChangeRecords(store), store };
  }

  /** The row of a Place, held until the unit of work ends; refuses one that is not there or was merged. */
  private async held(tx: Transaction, placeId: string): Promise<PlaceRow> {
    const key = issuedKeyOf(placeId);
    const found =
      key === null
        ? { rows: [] as PlaceRow[] }
        : await tx.query<PlaceRow>(sql`
            select place_id::text as place_id, city_id,
                   merged_into_place_id::text as merged_into_place_id, removed_at
              from places.place
             where place_id = ${key}::bigint
               for update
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
    return row;
  }

  private async stateOf(store: SqlChangeStore, placeId: string): Promise<PlaceState> {
    const state = await store.stateOf(placeId);
    if (state === null)
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    return state;
  }

  // ── Edits ──────────────────────────────────────────────────────────────────

  async edit(
    tx: Transaction,
    placeId: string,
    edits: readonly CuratorEdit[],
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const row = await this.held(tx, placeId);
    const { records, store } = this.recordsIn(tx);
    const state = await this.stateOf(store, placeId);
    const values = await this.valuesOf(tx, state, edits);

    const written: ChangeRecord[] = [];
    for (const [attribute, value] of values) {
      // The same value is no change: a save confirms nothing it did not touch.
      if (sameValue(valueIn(state, attribute), value)) continue;
      written.push(await records.edit(placeId, attribute, value, curator));
    }
    if (written.some((record) => SHAPING.has(attributeOf(record))) && row.city_id !== null) {
      await this.territories.assignParents(tx, row.city_id);
    }
    return written;
  }

  /**
   * What each edit writes, checked against the Place as the edits leave it:
   * a name is the Curator's text, marked so; a Venue alone is selected; the
   * Entrances belong to a Territory; a boundary is one the base keeps, and a
   * Territory's point stays inside it.
   */
  private async valuesOf(
    tx: Transaction,
    state: PlaceState,
    edits: readonly CuratorEdit[],
  ): Promise<Map<string, AttributeValue>> {
    const values = new Map<string, AttributeValue>();
    for (const edit of edits) values.set(attributeOfEdit(edit), this.valueOf(state, edit));
    const after = (attribute: string): AttributeValue =>
      values.has(attribute) ? (values.get(attribute) ?? null) : valueIn(state, attribute);

    const kindHeld = after('kindId');
    const kind = typeof kindHeld === 'string' ? kindHeld : '';
    if (values.has('kindId')) {
      const kinds = await this.base.listKinds();
      if (!kinds.some((known) => known.kindId === kind)) {
        throw new CuratorRefusalError('console.edit-refused', `The base keeps no kind "${kind}".`);
      }
    }
    if (after('curatorSelected') === true && kind !== VENUE_KIND) {
      throw new CuratorRefusalError(
        'console.edit-refused',
        `Only a Venue is selected for Routes; this Place is of the kind "${kind}".`,
      );
    }
    const boundary = after('boundary');
    if (values.has('entrances') && boundary === null && after('entrances') !== null) {
      throw new CuratorRefusalError(
        'console.edit-refused',
        'Entrances belong to a Territory, and this Place has no boundary.',
      );
    }
    if (values.has('boundary') && boundary === null && valueIn(state, 'entrances') !== null) {
      // A Place that is no Territory has no way in to keep.
      values.set('entrances', null);
    }
    for (const edit of edits) {
      if (edit.attribute === 'name' && edit.value === null) {
        const before = valueIn(state, attributeOfEdit(edit)) as unknown as NameValue | null;
        if (before?.local === true) {
          throw new CuratorRefusalError(
            'console.edit-refused',
            'The local name of a Place is not taken away: correct it instead.',
          );
        }
      }
    }
    if (values.has('boundary') && boundary !== null) {
      const checked = await tx.query<{ valid: boolean; covers: boolean; inside: unknown }>(sql`
        with drawn as (select ST_GeomFromGeoJSON(${JSON.stringify(boundary)}) as shape)
        select ST_IsValid(drawn.shape) and not ST_IsEmpty(drawn.shape) as valid,
               ST_IsValid(drawn.shape)
                 and ST_Covers(drawn.shape,
                               ST_SetSRID(ST_MakePoint(${pointOf(after('location')).longitude}::float8,
                                                       ${pointOf(after('location')).latitude}::float8), 4326))
                 as covers,
               case when ST_IsValid(drawn.shape)
                    then jsonb_build_object('latitude', ST_Y(ST_PointOnSurface(drawn.shape)),
                                            'longitude', ST_X(ST_PointOnSurface(drawn.shape)))
               end as inside
          from drawn
      `);
      const [verdict] = checked.rows;
      if (verdict?.valid !== true) {
        throw new CuratorRefusalError(
          'console.edit-refused',
          'The boundary crosses itself or encloses nothing: the base keeps only a valid one.',
        );
      }
      // A Territory's point is a point inside its boundary (§3.2).
      if (!verdict.covers && !values.has('location')) {
        values.set('location', verdict.inside as AttributeValue);
      }
    }
    return values;
  }

  /** The value an edit gives its attribute, with the marks the base adds. */
  private valueOf(state: PlaceState, edit: CuratorEdit): AttributeValue {
    switch (edit.attribute) {
      case 'name': {
        if (edit.value === null) return null;
        const before = valueIn(state, attributeOfEdit(edit)) as unknown as NameValue | null;
        // The Curator's text, marked as the Curator's; the local name stays the local one.
        return { name: edit.value, origin: 'curator', local: before?.local ?? false };
      }
      case 'keyPlace': {
        const before = valueIn(state, 'keyPlace');
        if (edit.value) return before ?? { how: 'curator' };
        return null;
      }
      case 'location':
      case 'parking':
        return edit.value === null
          ? null
          : { latitude: edit.value.latitude, longitude: edit.value.longitude };
      case 'entrances':
        return edit.value.length === 0
          ? null
          : edit.value.map((point) => ({ latitude: point.latitude, longitude: point.longitude }));
      case 'boundary':
        return edit.value === null
          ? null
          : (JSON.parse(JSON.stringify(edit.value)) as AttributeValue);
      case 'openingHours':
        return edit.value === null
          ? null
          : { openingHours: edit.value.openingHours, hoursConfidence: edit.value.hoursConfidence };
      case 'price':
        return edit.value === null
          ? null
          : { amountMinor: edit.value.amountMinor, currency: edit.value.currency };
      default:
        return edit.value;
    }
  }

  hide(
    tx: Transaction,
    placeId: string,
    hidden: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.edit(tx, placeId, [{ attribute: 'hidden', value: hidden }], curator);
  }

  selectVenue(
    tx: Transaction,
    placeId: string,
    selected: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.edit(tx, placeId, [{ attribute: 'curatorSelected', value: selected }], curator);
  }

  setKeyPlace(
    tx: Transaction,
    placeId: string,
    key: boolean,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    return this.edit(tx, placeId, [{ attribute: 'keyPlace', value: key }], curator);
  }

  // ── Merge and split ─────────────────────────────────────────────────────────

  async merge(
    tx: Transaction,
    placeId: string,
    mergedPlaceId: string,
    take: readonly string[],
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<CuratorOutcome> {
    if (placeId === mergedPlaceId) {
      throw new CuratorRefusalError('console.merge-refused', 'A Place is not merged into itself.');
    }
    // Both rows, in the order of their identifiers, so that two merges of the same pair cannot deadlock.
    const [first, second] = [placeId, mergedPlaceId].sort(
      (a, b) => a.length - b.length || (a < b ? -1 : 1),
    );
    const rows = new Map<string, PlaceRow>();
    for (const id of [first ?? '', second ?? '']) {
      try {
        rows.set(id, await this.held(tx, id));
      } catch (error) {
        if (
          error instanceof CuratorRefusalError &&
          id === mergedPlaceId &&
          error.code === 'console.place-merged'
        ) {
          throw new CuratorRefusalError('console.merge-refused', error.message);
        }
        throw error;
      }
    }
    const kept = rows.get(placeId);
    const merged = rows.get(mergedPlaceId);
    if (kept === undefined || merged === undefined)
      throw new Error('The rows of the two Places were not read.');

    const { records, store } = this.recordsIn(tx);
    const mergedState = await this.stateOf(store, mergedPlaceId);
    const written: ChangeRecord[] = [];

    // The attributes the Curator takes from the duplicate, as edits of the Place kept.
    const keptState = await this.stateOf(store, placeId);
    for (const attribute of take) {
      const value = valueIn(mergedState, attribute);
      if (value === null || sameValue(valueIn(keptState, attribute), value)) continue;
      written.push(await records.edit(placeId, attribute, value, curator));
    }

    // Its records of Sources come along: the next gathering reads them for the Place kept.
    const moved = await tx.query<{ source_id: string; record_id: string }>(sql`
      update places.source_link
         set place_id = ${placeId}::bigint
       where place_id = ${mergedPlaceId}::bigint
      returning source_id, record_id
    `);
    const links = moved.rows
      .map((row) => ({ sourceId: row.source_id, recordId: row.record_id }))
      .sort((a, b) => (linkKey(a) < linkKey(b) ? -1 : 1));

    written.push(
      await store.add({
        placeId: mergedPlaceId,
        subject: { kind: 'merged', into: placeId, links },
        origin: { kind: 'curator', curatorId: curator.curatorId },
        evidence: { kind: 'curator', note: curator.note ?? null },
        state: 'accepted',
        decidedBy: curator.curatorId,
        undoes: null,
        runId: null,
      }),
    );
    await tx.query(sql`
      update places.place
         set merged_into_place_id = ${placeId}::bigint
       where place_id = ${mergedPlaceId}::bigint
    `);
    await dossiers.relinkDossier(tx, mergedPlaceId, placeId);

    for (const cityId of new Set([kept.city_id, merged.city_id])) {
      if (cityId !== null) await this.territories.assignParents(tx, cityId);
    }
    return { records: written };
  }

  async split(
    tx: Transaction,
    placeId: string,
    links: readonly SourceRecordRef[],
    moveDossier: boolean,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<SplitOutcome> {
    const row = await this.held(tx, placeId);
    const own = await tx.query<{ source_id: string; record_id: string }>(sql`
      select source_id, record_id from places.source_link where place_id = ${placeId}::bigint
    `);
    const ownKeys = new Set(own.rows.map((one) => `${one.source_id} ${one.record_id}`));
    const asked = [...new Map(links.map((link) => [linkKey(link), link])).values()].sort((a, b) =>
      linkKey(a) < linkKey(b) ? -1 : 1,
    );
    const foreign = asked.filter((link) => !ownKeys.has(linkKey(link)));
    if (foreign.length > 0) {
      throw new CuratorRefusalError(
        'console.split-refused',
        `These records are not the Place's: ${foreign.map(linkKey).join(', ')}.`,
      );
    }
    if (asked.length >= ownKeys.size) {
      throw new CuratorRefusalError(
        'console.split-refused',
        'A split leaves the Place at least one record of its own.',
      );
    }

    const { records, store } = this.recordsIn(tx);
    const restored = await this.mergedInWith(tx, placeId, asked);
    let splitPlaceId: string;
    const written: ChangeRecord[] = [];
    if (restored !== null) {
      // The Place merged in before is given back, its identifier and its row as they were.
      await tx.query(sql`
        select place_id from places.place where place_id = ${restored}::bigint for update
      `);
      await tx.query(sql`
        update places.place set merged_into_place_id = null where place_id = ${restored}::bigint
      `);
      splitPlaceId = restored;
    } else {
      splitPlaceId = await this.newPlaceLike(tx, store, records, placeId, curator);
    }

    await tx.query(sql`
      update places.source_link link
         set place_id = ${splitPlaceId}::bigint
        from jsonb_to_recordset(${JSON.stringify(asked)}::jsonb) as given("sourceId" text, "recordId" text)
       where link.place_id = ${placeId}::bigint
         and link.source_id = given."sourceId"
         and link.record_id = given."recordId"
    `);
    written.push(
      await store.add({
        placeId,
        subject: { kind: 'split', off: splitPlaceId, links: asked, restored: restored !== null },
        origin: { kind: 'curator', curatorId: curator.curatorId },
        evidence: { kind: 'curator', note: curator.note ?? null },
        state: 'accepted',
        decidedBy: curator.curatorId,
        undoes: null,
        runId: null,
      }),
    );
    if (moveDossier) await dossiers.relinkDossier(tx, placeId, splitPlaceId);
    if (row.city_id !== null) await this.territories.assignParents(tx, row.city_id);
    return { records: written, splitPlaceId, restored: restored !== null };
  }

  /**
   * The Place merged into this one whose records, as its merge moved them,
   * are exactly those asked for among the records the Place still has; `null`
   * when none is.
   */
  private async mergedInWith(
    tx: Transaction,
    placeId: string,
    asked: readonly SourceRecordRef[],
  ): Promise<string | null> {
    const found = await tx.query<{ place_id: string; links: SourceRecordRef[] | null }>(sql`
      select merged.place_id::text as place_id,
             (select record.subject -> 'links'
                from places.change_record record
               where record.place_id = merged.place_id
                 and record.subject_kind = 'merged'
               order by record.change_record_id desc
               limit 1) as links
        from places.place merged
       where merged.merged_into_place_id = ${placeId}::bigint
       order by merged.place_id
    `);
    const wanted = asked.map(linkKey).join('\n');
    for (const candidate of found.rows) {
      const brought = (candidate.links ?? []).map(linkKey).sort();
      if (brought.length > 0 && brought.join('\n') === wanted) return candidate.place_id;
    }
    return null;
  }

  /**
   * A new Place made as the Place split stands — the Curator corrects what
   * differs on its page, and the next gathering proposes what its records
   * say — with one creation record that is the Curator's.
   */
  private async newPlaceLike(
    tx: Transaction,
    store: SqlChangeStore,
    records: ChangeRecords,
    placeId: string,
    curator: CuratorRef,
  ): Promise<string> {
    const place = await this.base.findPlace(placeId, tx);
    if (place === null)
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    const draft: NewPlace = {
      regionId: place.regionId,
      cityId: place.cityId,
      kindId: place.kindId,
      experience: place.experience,
      status: place.status,
      typicalVisitSeconds: place.typicalVisitSeconds,
      parentTerritoryId: null,
      manual: place.manual,
      triggerRadiusMeters: place.triggerRadiusMeters,
      hidden: place.hidden,
      curatorSelected: place.curatorSelected,
      tags: { ...place.tags },
      themeScores: [],
      location: place.location,
      boundary: null,
      names: place.names.map((name) => ({ ...name })),
      accessRules: place.accessRules,
      parking: [],
    };
    const created = await this.base.createPlace(tx, draft);
    const state = await store.stateOf(created.placeId);
    if (state === null) throw new Error(`The Place ${created.placeId} was not stored.`);
    await records.created(
      created.placeId,
      state,
      { kind: 'curator', curatorId: curator.curatorId },
      { kind: 'curator', note: curator.note ?? null },
      { adopted: false },
    );
    return created.placeId;
  }

  // ── Move ─────────────────────────────────────────────────────────────────────

  async move(
    tx: Transaction,
    placeId: string,
    toPlaceId: string,
    curator: CuratorRef,
    dossiers: DossierRelinker,
  ): Promise<MoveOutcome> {
    if (placeId === toPlaceId) {
      throw new CuratorRefusalError('console.edit-refused', 'A Place does not move onto itself.');
    }
    await this.held(tx, toPlaceId);
    const written = await this.edit(
      tx,
      placeId,
      [{ attribute: 'status', value: 'permanently-closed' }],
      curator,
    );
    const dossierRelinked = await dossiers.relinkDossier(tx, placeId, toPlaceId);
    return { records: written, dossierRelinked };
  }

  // ── Undo ─────────────────────────────────────────────────────────────────────

  async undo(
    tx: Transaction,
    recordId: string,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const { records, store } = this.recordsIn(tx);
    const undone = await store.record(recordId);
    if (undone === null) {
      throw new CuratorRefusalError('console.change-unknown', `No change record "${recordId}".`);
    }
    const row = await this.held(tx, undone.placeId);
    let record: ChangeRecord;
    try {
      record = await records.undo(recordId, curator);
    } catch (error) {
      if (error instanceof ChangeRecordNotFoundError) {
        throw new CuratorRefusalError('console.change-unknown', error.message);
      }
      if (error instanceof UndoRefusedError) {
        const later = error.laterRecordId === null ? null : await store.record(error.laterRecordId);
        throw new CuratorRefusalError(
          'console.undo-refused',
          error.message,
          later === null ? null : { recordId: later.recordId, at: later.createdAt },
        );
      }
      throw error;
    }
    if (SHAPING.has(attributeOf(record)) && row.city_id !== null) {
      await this.territories.assignParents(tx, row.city_id);
    }
    return [record];
  }
}

/** The attribute a record changes, or `''` for one that changes none. */
function attributeOf(record: ChangeRecord): string {
  const subject = record.subject;
  if (subject.kind === 'attribute') return subject.attribute;
  if (subject.kind === 'closed' || subject.kind === 'reopened') return 'status';
  return '';
}

function pointOf(value: AttributeValue): { latitude: number; longitude: number } {
  const point = value as { latitude?: unknown; longitude?: unknown } | null;
  return {
    latitude: typeof point?.latitude === 'number' ? point.latitude : 0,
    longitude: typeof point?.longitude === 'number' ? point.longitude : 0,
  };
}
