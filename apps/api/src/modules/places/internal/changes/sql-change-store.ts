import {
  type AttributeValue,
  type ChangeRecord,
  changeRecordSchema,
  type GeoPoint,
  isPlaceAttributeKey,
  type KeyPlaceHow,
} from '@promenade/contracts';

import { sql, type Transaction } from '../../../../platform/database/index.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import type { AttributeReferences, PlaceReferences } from '../base/provenance.ts';
import { originKeyOf, type PlaceState, stateOfPlace, valueIn } from './attributes.ts';
import type { AttributeHolding, ChangeStore, Decision, NewChangeRecord } from './change-store.ts';

export interface RecordRow {
  change_record_id: string;
  place_id: string;
  subject: unknown;
  origin: unknown;
  evidence: unknown;
  state: string;
  created_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  undoes: string | null;
  superseded_by: string | null;
  run_id: string | null;
}

export function recordOf(row: RecordRow): ChangeRecord {
  return changeRecordSchema.parse({
    recordId: row.change_record_id,
    placeId: row.place_id,
    subject: row.subject,
    origin: row.origin,
    evidence: row.evidence,
    state: row.state,
    createdAt: row.created_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
    decidedBy: row.decided_by,
    undoes: row.undoes,
    supersededBy: row.superseded_by,
    runId: row.run_id,
  });
}

/** The attribute a record changes or confirms, kept beside its subject so that an index finds it. */
function attributeOf(record: NewChangeRecord): string | null {
  const subject = record.subject;
  if (subject.kind === 'attribute' || subject.kind === 'confirmed') return subject.attribute;
  if (subject.kind === 'closed' || subject.kind === 'reopened') return 'status';
  return null;
}

const NO_REFERENCES: AttributeReferences = { setBy: null, confirmedBy: null };

/** The references of one attribute among all of a Place's. */
export function referencesIn(references: PlaceReferences, attribute: string): AttributeReferences {
  const [family, member] = attribute.includes(':')
    ? [attribute.slice(0, attribute.indexOf(':')), attribute.slice(attribute.indexOf(':') + 1)]
    : [attribute, ''];
  switch (family) {
    case 'name':
      return references.names[member] ?? NO_REFERENCES;
    case 'theme':
      return references.themeScores[member] ?? NO_REFERENCES;
    case 'parking':
      return (
        (references.parking as Readonly<Record<string, AttributeReferences>>)[member] ??
        NO_REFERENCES
      );
    case 'openingHours':
    case 'price':
    case 'ticketRequired':
      return references.accessRules?.[family] ?? NO_REFERENCES;
    default:
      return (
        (references.attributes as Readonly<Record<string, AttributeReferences>>)[family] ??
        NO_REFERENCES
      );
  }
}

/** A value of an attribute as JSON text for a statement: `null` is the JSON `null`. */
function json(value: AttributeValue): string {
  return JSON.stringify(value);
}

/**
 * Change records in the tables of the base, in the caller's unit of work
 * (S1.3-04): `places.change_record`, and the attributes they write with their
 * references — the columns `<attribute>_set_by` and `<attribute>_confirmed_by`
 * of the Place, and `set_by`, `confirmed_by` of a row that is one attribute.
 */
export class SqlChangeStore implements ChangeStore {
  constructor(
    private readonly tx: Transaction,
    private readonly base: Pick<PlacesBase, 'findPlace' | 'referencesOfPlace' | 'listEntrances'>,
  ) {}

  async add(record: NewChangeRecord): Promise<ChangeRecord> {
    const added = await this.tx.query<RecordRow>(sql`
      insert into places.change_record
        (place_id, subject_kind, attribute, subject, origin, origin_key, evidence, state,
         decided_at, decided_by, undoes, run_id)
      values (
        ${record.placeId}::bigint,
        ${record.subject.kind},
        ${attributeOf(record)},
        ${JSON.stringify(record.subject)}::jsonb,
        ${JSON.stringify(record.origin)}::jsonb,
        ${originKeyOf(record.origin)},
        ${JSON.stringify(record.evidence)}::jsonb,
        ${record.state},
        case when ${record.decidedBy}::text is null then null else now() end,
        ${record.decidedBy},
        ${record.undoes}::bigint,
        ${record.runId}::bigint
      )
      returning change_record_id::text as change_record_id, place_id::text as place_id, subject,
                origin, evidence, state, created_at, decided_at, decided_by,
                undoes::text as undoes, superseded_by::text as superseded_by, run_id::text as run_id
    `);
    const [row] = added.rows;
    if (row === undefined) throw new Error('The change record was not written.');
    return recordOf(row);
  }

  async decide(recordId: string, decision: Decision): Promise<void> {
    await this.tx.query(sql`
      update places.change_record
         set state = ${decision.state},
             decided_at = now(),
             decided_by = ${decision.decidedBy},
             superseded_by = ${decision.supersededBy}::bigint
       where change_record_id = ${recordId}::bigint
         and state = 'proposed'
    `);
  }

  async record(recordId: string): Promise<ChangeRecord | null> {
    if (issuedKeyOf(recordId) === null) return null;
    const found = await this.tx.query<RecordRow>(sql`
      select change_record_id::text as change_record_id, place_id::text as place_id, subject,
             origin, evidence, state, created_at, decided_at, decided_by,
             undoes::text as undoes, superseded_by::text as superseded_by, run_id::text as run_id
        from places.change_record
       where change_record_id = ${recordId}::bigint
         and subject is not null
    `);
    const [row] = found.rows;
    return row === undefined ? null : recordOf(row);
  }

  async records(placeId: string): Promise<readonly ChangeRecord[]> {
    if (issuedKeyOf(placeId) === null) return [];
    const found = await this.tx.query<RecordRow>(sql`
      select record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id
        from places.change_record record
       where record.place_id = ${placeId}::bigint
       order by record.change_record_id
    `);
    return found.rows.map(recordOf);
  }

  /** The Places that have an open Proposed Change, in ascending order of identifier. */
  async placesWithProposals(): Promise<string[]> {
    const found = await this.tx.query<{ place_id: string }>(sql`
      select distinct record.place_id
        from places.change_record record
       where record.state = 'proposed'
       order by record.place_id
    `);
    return found.rows.map((row) => row.place_id);
  }

  async holding(placeId: string, attribute: string): Promise<AttributeHolding | null> {
    const state = await this.stateOf(placeId);
    if (state === null) return null;
    const references = await this.base.referencesOfPlace(placeId, this.tx);
    if (references === null) return null;
    return { value: valueIn(state, attribute), ...referencesIn(references, attribute) };
  }

  /** What a Place holds now, every attribute, as change records see it; `null` when there is no such Place. */
  async stateOf(placeId: string): Promise<PlaceState | null> {
    const place = await this.base.findPlace(placeId, this.tx);
    if (place === null) return null;
    const entrances = await this.base.listEntrances(placeId, this.tx);
    const key = await this.tx.query<{ key_place: KeyPlaceHow | null }>(sql`
      select key_place from places.place where place_id = ${placeId}::bigint
    `);
    const how = key.rows[0]?.key_place ?? null;
    return stateOfPlace(
      place,
      entrances.map((entrance) => entrance.location),
      how === null ? null : { how },
    );
  }

  async write(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    if (!isPlaceAttributeKey(attribute))
      throw new Error(`"${attribute}" is no attribute of a Place.`);
    const family = attribute.includes(':') ? attribute.slice(0, attribute.indexOf(':')) : attribute;
    const member = attribute.slice(family.length + 1);
    switch (family) {
      case 'name':
        await this.writeName(placeId, member, value, recordId);
        return;
      case 'theme':
        await this.writeTheme(placeId, member, value, recordId);
        return;
      case 'parking':
        await this.writeParking(placeId, member, value, recordId);
        return;
      case 'entrances':
        await this.writeEntrances(placeId, value, recordId);
        return;
      case 'openingHours':
      case 'price':
      case 'ticketRequired':
        await this.writeAccessRule(placeId, family, value, recordId);
        return;
      default:
        await this.writeRow(placeId, attribute, value, recordId);
    }
  }

  async confirm(placeId: string, attribute: string, recordId: string): Promise<void> {
    const family = attribute.includes(':') ? attribute.slice(0, attribute.indexOf(':')) : attribute;
    const member = attribute.slice(family.length + 1);
    switch (family) {
      case 'name':
        await this.tx.query(sql`
          update places.place_name set confirmed_by = ${recordId}::bigint
           where place_id = ${placeId}::bigint and locale = ${member}
        `);
        return;
      case 'theme':
        await this.tx.query(sql`
          update places.place_theme_score set confirmed_by = ${recordId}::bigint
           where place_id = ${placeId}::bigint and theme_id = ${member}
        `);
        return;
      case 'parking':
        await this.tx.query(sql`
          update places.place_parking set confirmed_by = ${recordId}::bigint
           where place_id = ${placeId}::bigint and travel_mode = ${member}
        `);
        return;
      case 'entrances':
        await this.tx.query(sql`
          update places.entrance set confirmed_by = ${recordId}::bigint
           where territory_id = ${placeId}::bigint
        `);
        return;
      default:
        await this.tx.query(sql`
          update places.place_access_rules rules
             set opening_hours_confirmed_by = case when ${family} = 'openingHours'
                   then ${recordId}::bigint else rules.opening_hours_confirmed_by end,
                 price_confirmed_by = case when ${family} = 'price'
                   then ${recordId}::bigint else rules.price_confirmed_by end,
                 ticket_required_confirmed_by = case when ${family} = 'ticketRequired'
                   then ${recordId}::bigint else rules.ticket_required_confirmed_by end
           where rules.place_id = ${placeId}::bigint
        `);
        await this.tx.query(sql`
          update places.place place
             set kind_confirmed_by = case when ${family} = 'kindId'
                   then ${recordId}::bigint else place.kind_confirmed_by end,
                 experience_confirmed_by = case when ${family} = 'experience'
                   then ${recordId}::bigint else place.experience_confirmed_by end,
                 typical_visit_confirmed_by = case when ${family} = 'typicalVisitSeconds'
                   then ${recordId}::bigint else place.typical_visit_confirmed_by end,
                 status_confirmed_by = case when ${family} = 'status'
                   then ${recordId}::bigint else place.status_confirmed_by end,
                 parent_territory_confirmed_by = case when ${family} = 'parentTerritoryId'
                   then ${recordId}::bigint else place.parent_territory_confirmed_by end,
                 manual_confirmed_by = case when ${family} = 'manual'
                   then ${recordId}::bigint else place.manual_confirmed_by end,
                 trigger_radius_confirmed_by = case when ${family} = 'triggerRadiusMeters'
                   then ${recordId}::bigint else place.trigger_radius_confirmed_by end,
                 hidden_confirmed_by = case when ${family} = 'hidden'
                   then ${recordId}::bigint else place.hidden_confirmed_by end,
                 curator_selected_confirmed_by = case when ${family} = 'curatorSelected'
                   then ${recordId}::bigint else place.curator_selected_confirmed_by end,
                 location_confirmed_by = case when ${family} = 'location'
                   then ${recordId}::bigint else place.location_confirmed_by end,
                 boundary_confirmed_by = case when ${family} = 'boundary'
                   then ${recordId}::bigint else place.boundary_confirmed_by end,
                 tags_confirmed_by = case when ${family} = 'tags'
                   then ${recordId}::bigint else place.tags_confirmed_by end,
                 key_place_confirmed_by = case when ${family} = 'keyPlace'
                   then ${recordId}::bigint else place.key_place_confirmed_by end
           where place.place_id = ${placeId}::bigint
        `);
    }
  }

  /** An attribute of the row of the Place: its value, set and confirmed by the record. */
  private async writeRow(
    placeId: string,
    attribute: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    const given = json(value);
    await this.tx.query(sql`
      update places.place place
         set kind_id = case when ${attribute} = 'kindId'
               then ${given}::jsonb #>> '{}' else place.kind_id end,
             kind_set_by = case when ${attribute} = 'kindId'
               then ${recordId}::bigint else place.kind_set_by end,
             kind_confirmed_by = case when ${attribute} = 'kindId'
               then ${recordId}::bigint else place.kind_confirmed_by end,
             experience = case when ${attribute} = 'experience'
               then ${given}::jsonb #>> '{}' else place.experience end,
             experience_set_by = case when ${attribute} = 'experience'
               then ${recordId}::bigint else place.experience_set_by end,
             experience_confirmed_by = case when ${attribute} = 'experience'
               then ${recordId}::bigint else place.experience_confirmed_by end,
             typical_visit_seconds = case when ${attribute} = 'typicalVisitSeconds'
               then (${given}::jsonb #>> '{}')::integer else place.typical_visit_seconds end,
             typical_visit_set_by = case when ${attribute} = 'typicalVisitSeconds'
               then ${recordId}::bigint else place.typical_visit_set_by end,
             typical_visit_confirmed_by = case when ${attribute} = 'typicalVisitSeconds'
               then ${recordId}::bigint else place.typical_visit_confirmed_by end,
             status = case when ${attribute} = 'status'
               then ${given}::jsonb #>> '{}' else place.status end,
             status_set_by = case when ${attribute} = 'status'
               then ${recordId}::bigint else place.status_set_by end,
             status_confirmed_by = case when ${attribute} = 'status'
               then ${recordId}::bigint else place.status_confirmed_by end,
             parent_territory_id = case when ${attribute} = 'parentTerritoryId'
               then (${given}::jsonb #>> '{}')::bigint else place.parent_territory_id end,
             parent_territory_set_by = case when ${attribute} = 'parentTerritoryId'
               then ${recordId}::bigint else place.parent_territory_set_by end,
             parent_territory_confirmed_by = case when ${attribute} = 'parentTerritoryId'
               then ${recordId}::bigint else place.parent_territory_confirmed_by end,
             manual = case when ${attribute} = 'manual'
               then (${given}::jsonb #>> '{}')::boolean else place.manual end,
             manual_set_by = case when ${attribute} = 'manual'
               then ${recordId}::bigint else place.manual_set_by end,
             manual_confirmed_by = case when ${attribute} = 'manual'
               then ${recordId}::bigint else place.manual_confirmed_by end,
             trigger_radius_meters = case when ${attribute} = 'triggerRadiusMeters'
               then (${given}::jsonb #>> '{}')::integer else place.trigger_radius_meters end,
             trigger_radius_set_by = case when ${attribute} = 'triggerRadiusMeters'
               then ${recordId}::bigint else place.trigger_radius_set_by end,
             trigger_radius_confirmed_by = case when ${attribute} = 'triggerRadiusMeters'
               then ${recordId}::bigint else place.trigger_radius_confirmed_by end,
             hidden = case when ${attribute} = 'hidden'
               then (${given}::jsonb #>> '{}')::boolean else place.hidden end,
             hidden_set_by = case when ${attribute} = 'hidden'
               then ${recordId}::bigint else place.hidden_set_by end,
             hidden_confirmed_by = case when ${attribute} = 'hidden'
               then ${recordId}::bigint else place.hidden_confirmed_by end,
             curator_selected = case when ${attribute} = 'curatorSelected'
               then (${given}::jsonb #>> '{}')::boolean else place.curator_selected end,
             curator_selected_set_by = case when ${attribute} = 'curatorSelected'
               then ${recordId}::bigint else place.curator_selected_set_by end,
             curator_selected_confirmed_by = case when ${attribute} = 'curatorSelected'
               then ${recordId}::bigint else place.curator_selected_confirmed_by end,
             location = case when ${attribute} = 'location'
               then ST_SetSRID(ST_MakePoint((${given}::jsonb ->> 'longitude')::float8,
                                            (${given}::jsonb ->> 'latitude')::float8), 4326)
               else place.location end,
             location_set_by = case when ${attribute} = 'location'
               then ${recordId}::bigint else place.location_set_by end,
             location_confirmed_by = case when ${attribute} = 'location'
               then ${recordId}::bigint else place.location_confirmed_by end,
             boundary = case when ${attribute} = 'boundary'
               then case when ${given}::jsonb = 'null'::jsonb then null
                         else ST_GeomFromGeoJSON(${given}) end
               else place.boundary end,
             boundary_set_by = case when ${attribute} = 'boundary'
               then ${recordId}::bigint else place.boundary_set_by end,
             boundary_confirmed_by = case when ${attribute} = 'boundary'
               then ${recordId}::bigint else place.boundary_confirmed_by end,
             tags = case when ${attribute} = 'tags'
               then coalesce(nullif(${given}::jsonb, 'null'::jsonb), '{}'::jsonb) else place.tags end,
             tags_set_by = case when ${attribute} = 'tags'
               then ${recordId}::bigint else place.tags_set_by end,
             tags_confirmed_by = case when ${attribute} = 'tags'
               then ${recordId}::bigint else place.tags_confirmed_by end,
             key_place = case when ${attribute} = 'keyPlace'
               then ${given}::jsonb ->> 'how' else place.key_place end,
             key_place_set_by = case when ${attribute} = 'keyPlace'
               then ${recordId}::bigint else place.key_place_set_by end,
             key_place_confirmed_by = case when ${attribute} = 'keyPlace'
               then ${recordId}::bigint else place.key_place_confirmed_by end
       where place.place_id = ${placeId}::bigint
    `);
  }

  /** One of the three Access Rules: the row is made when the Place has none. */
  private async writeAccessRule(
    placeId: string,
    rule: 'openingHours' | 'price' | 'ticketRequired',
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    const given = json(value);
    await this.tx.query(sql`
      insert into places.place_access_rules (place_id)
      values (${placeId}::bigint)
      on conflict (place_id) do nothing
    `);
    await this.tx.query(sql`
      update places.place_access_rules rules
         set opening_hours = case when ${rule} = 'openingHours'
               then ${given}::jsonb ->> 'openingHours' else rules.opening_hours end,
             hours_confidence = case when ${rule} = 'openingHours'
               then coalesce(${given}::jsonb ->> 'hoursConfidence', 'unknown')
               else rules.hours_confidence end,
             opening_hours_set_by = case when ${rule} = 'openingHours'
               then ${recordId}::bigint else rules.opening_hours_set_by end,
             opening_hours_confirmed_by = case when ${rule} = 'openingHours'
               then ${recordId}::bigint else rules.opening_hours_confirmed_by end,
             price_amount_minor = case when ${rule} = 'price'
               then (${given}::jsonb ->> 'amountMinor')::integer else rules.price_amount_minor end,
             price_currency = case when ${rule} = 'price'
               then ${given}::jsonb ->> 'currency' else rules.price_currency end,
             price_set_by = case when ${rule} = 'price'
               then ${recordId}::bigint else rules.price_set_by end,
             price_confirmed_by = case when ${rule} = 'price'
               then ${recordId}::bigint else rules.price_confirmed_by end,
             ticket_required = case when ${rule} = 'ticketRequired'
               then (${given}::jsonb #>> '{}')::boolean else rules.ticket_required end,
             ticket_required_set_by = case when ${rule} = 'ticketRequired'
               then ${recordId}::bigint else rules.ticket_required_set_by end,
             ticket_required_confirmed_by = case when ${rule} = 'ticketRequired'
               then ${recordId}::bigint else rules.ticket_required_confirmed_by end
       where rules.place_id = ${placeId}::bigint
    `);
  }

  /**
   * The name of a Place in a language. `null` takes the name away. A name
   * marked local takes the mark from any other name of the Place: one name
   * is the local one (`I18N-2`).
   */
  private async writeName(
    placeId: string,
    locale: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    if (value === null) {
      await this.tx.query(sql`
        delete from places.place_name where place_id = ${placeId}::bigint and locale = ${locale}
      `);
      return;
    }
    const name = value as { name: string; origin: string; local: boolean };
    if (name.local) {
      await this.tx.query(sql`
        update places.place_name set is_local = false
         where place_id = ${placeId}::bigint and locale <> ${locale} and is_local
      `);
    }
    await this.tx.query(sql`
      insert into places.place_name (place_id, locale, name, origin, is_local, set_by, confirmed_by)
      values (${placeId}::bigint, ${locale}, ${name.name}, ${name.origin}, ${name.local},
              ${recordId}::bigint, ${recordId}::bigint)
      on conflict (place_id, locale) do update
         set name = excluded.name,
             origin = excluded.origin,
             is_local = excluded.is_local,
             set_by = excluded.set_by,
             confirmed_by = excluded.confirmed_by
    `);
  }

  private async writeTheme(
    placeId: string,
    themeId: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    if (value === null) {
      await this.tx.query(sql`
        delete from places.place_theme_score
         where place_id = ${placeId}::bigint and theme_id = ${themeId}
      `);
      return;
    }
    await this.tx.query(sql`
      insert into places.place_theme_score (place_id, theme_id, score, set_by, confirmed_by)
      values (${placeId}::bigint, ${themeId}, ${value as number}::integer,
              ${recordId}::bigint, ${recordId}::bigint)
      on conflict (place_id, theme_id) do update
         set score = excluded.score, set_by = excluded.set_by, confirmed_by = excluded.confirmed_by
    `);
  }

  private async writeParking(
    placeId: string,
    travelMode: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    if (value === null) {
      await this.tx.query(sql`
        delete from places.place_parking
         where place_id = ${placeId}::bigint and travel_mode = ${travelMode}
      `);
      return;
    }
    const point = value as unknown as GeoPoint;
    await this.tx.query(sql`
      insert into places.place_parking (place_id, travel_mode, location, set_by, confirmed_by)
      values (${placeId}::bigint, ${travelMode},
              ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326),
              ${recordId}::bigint, ${recordId}::bigint)
      on conflict (place_id, travel_mode) do update
         set location = excluded.location, set_by = excluded.set_by,
             confirmed_by = excluded.confirmed_by
    `);
  }

  /** The Entrances of a Territory, all of them at once: one record sets them together. */
  private async writeEntrances(
    placeId: string,
    value: AttributeValue,
    recordId: string,
  ): Promise<void> {
    await this.tx.query(sql`delete from places.entrance where territory_id = ${placeId}::bigint`);
    const points = (value ?? []) as unknown as readonly GeoPoint[];
    if (points.length === 0) return;
    await this.tx.query(sql`
      insert into places.entrance (territory_id, location, set_by, confirmed_by)
      select ${placeId}::bigint,
             ST_SetSRID(ST_MakePoint((given.point ->> 'longitude')::float8,
                                     (given.point ->> 'latitude')::float8), 4326),
             ${recordId}::bigint,
             ${recordId}::bigint
        from jsonb_array_elements(${JSON.stringify(points)}::jsonb)
             with ordinality as given(point, position)
       order by given.position
    `);
  }
}
