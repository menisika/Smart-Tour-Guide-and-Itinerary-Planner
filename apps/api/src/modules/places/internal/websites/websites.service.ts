import type {
  ChangeRecord,
  ChangeRef,
  ConsoleWebsites,
  InPersonPlace,
  ListedPlace,
  PlaceRef,
  WebsiteFragment,
} from '@promenade/contracts';

import { type Database, sql, type Transaction } from '../../../../platform/database/index.ts';
import { type CuratorRef, CuratorRefusalError, type WebsitesApi } from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { ChangeRecords } from '../changes/change-records.ts';
import { recordOf, type RecordRow, SqlChangeStore } from '../changes/sql-change-store.ts';
import { canonicalRule } from '../hours/rule-parser.ts';
import { inPersonList } from './in-person.ts';
import { WEBSITE_CHECK_ID } from './website-check.ts';
import type { WebsiteHosts } from './website-data.ts';
import type { WatchedPlace, WebsiteStore } from './website-store.ts';

function listed(place: WatchedPlace): ListedPlace {
  return {
    placeId: place.placeId,
    kindId: place.kindId,
    names: place.names.map((name) => ({ ...name })),
    keyPlace: place.keyPlace === null ? null : { how: place.keyPlace },
    views: place.views,
  };
}

function perMille(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part * 1000) / whole);
}

/** The day a record's word was read, as the console's provenance says it. */
function checkedOnOf(record: ChangeRecord): string {
  const evidence = record.evidence;
  if (evidence.kind === 'source') return evidence.retrievedOn;
  if (evidence.kind === 'freshness-check') return evidence.checkedAt.slice(0, 10);
  return new Date(record.createdAt).toISOString().slice(0, 10);
}

/** The hours a Place holds, with the record that set them. */
interface HeldHours {
  readonly openingHours: string | null;
  readonly setBy: ChangeRef | null;
}

/** What the check and the list ask of the rest of the module. */
export interface WebsitesParts {
  readonly database: Database;
  readonly base: PlacesBase;
  readonly store: WebsiteStore;
  readonly hosts: () => Promise<WebsiteHosts>;
}

/**
 * What the website Freshness Check found, and the list of Places to check in
 * person, for the console (ADR-0031, points 17, 19, 21): the readings a
 * Curator answers — enter the hours a fragment shows, or dismiss it — and the
 * Places a Curator confirms from the list.
 */
export class WebsitesService implements WebsitesApi {
  constructor(private readonly parts: WebsitesParts) {}

  async websites(cityId: string): Promise<ConsoleWebsites | null> {
    if ((await this.parts.base.findCity(cityId)) === null) return null;
    const watched = await this.parts.store.watchedPlaces(cityId);
    const ids = watched.map((place) => place.placeId);
    const last = await this.parts.store.lastReadings(ids);

    const readings = [...last.values()];
    const answering = readings.filter(
      (one) => one.outcome === 'read' || one.outcome === 'not-evidence',
    ).length;
    const inMarkup = readings.filter((one) => one.markupHours !== null).length;
    const inText = readings.filter(
      (one) => one.markupHours === null && one.fragment !== null,
    ).length;

    const byId = new Map(watched.map((place) => [place.placeId, place]));
    const open = await this.parts.store.openReadings(ids);
    const hours = await this.hoursOf(open.map((one) => one.placeId));
    const fragments: WebsiteFragment[] = [];
    for (const reading of open) {
      const place = byId.get(reading.placeId);
      if (place === undefined || reading.sha256 === null || reading.fragment === null) continue;
      const held = hours.get(reading.placeId) ?? { openingHours: null, setBy: null };
      fragments.push({
        readingId: reading.readingId,
        place: listed(place),
        address: reading.address,
        checkedAt: reading.checkedAt.toISOString(),
        sha256: reading.sha256,
        fragment: reading.fragment,
        markupHours: reading.markupHours,
        current: {
          openingHours: held.openingHours,
          setBy: held.setBy,
          readable: held.openingHours !== null && canonicalRule(held.openingHours) !== null,
        },
      });
    }

    const inPerson: InPersonPlace[] = inPersonList(
      watched,
      await this.parts.store.placesWithWebsites(),
      last,
      await this.parts.hosts(),
    ).map((entry) => ({
      place: listed(entry.place),
      reason: entry.reason,
      lastConfirmedAt: entry.place.lastConfirmedAt?.toISOString() ?? null,
    }));

    return {
      cityId,
      figures: {
        read: readings.length,
        answering: perMille(answering, readings.length),
        notAnswering: perMille(readings.length - answering, readings.length),
        hoursInMarkup: perMille(inMarkup, readings.length),
        hoursInText: perMille(inText, readings.length),
      },
      fragments,
      inPerson,
    };
  }

  async enterHours(
    tx: Transaction,
    readingId: string,
    openingHours: string,
    curator: CuratorRef,
  ): Promise<readonly ChangeRecord[]> {
    const reading = await this.openReading(tx, readingId);
    const rule = canonicalRule(openingHours.trim());
    if (rule === null) {
      throw new CuratorRefusalError(
        'console.hours-unreadable',
        `The hours "${openingHours}" cannot be read.`,
      );
    }
    await this.placeToChange(tx, reading.placeId);
    if (reading.sha256 === null) {
      throw new CuratorRefusalError('console.reading-decided', 'The reading read no page.');
    }
    const record = await new ChangeRecords(new SqlChangeStore(tx, this.parts.base)).acceptRead(
      reading.placeId,
      'openingHours',
      { openingHours: rule, hoursConfidence: 'known' },
      { kind: 'freshness-check', checkId: WEBSITE_CHECK_ID },
      {
        kind: 'freshness-check',
        address: reading.address,
        checkedAt: reading.checkedAt.toISOString(),
        sha256: reading.sha256,
        fragment: (reading.fragment ?? '').slice(0, 2000),
      },
      { curatorId: curator.curatorId, note: curator.note ?? null },
    );
    await this.parts.store.decide(
      readingId,
      { state: 'entered', recordId: record.recordId, curatorId: curator.curatorId },
      tx,
    );
    return [record];
  }

  async dismissReading(tx: Transaction, readingId: string, curator: CuratorRef): Promise<void> {
    await this.openReading(tx, readingId);
    await this.parts.store.decide(
      readingId,
      { state: 'dismissed', recordId: null, curatorId: curator.curatorId },
      tx,
    );
  }

  async confirmPlace(
    tx: Transaction,
    placeId: string,
    curator: CuratorRef,
  ): Promise<{ readonly place: PlaceRef; readonly records: readonly ChangeRecord[] }> {
    const place = await this.placeToChange(tx, placeId);
    const store = new SqlChangeStore(tx, this.parts.base);
    const records = new ChangeRecords(store);
    const origin = { kind: 'curator', curatorId: curator.curatorId } as const;
    const evidence = { kind: 'curator', note: curator.note ?? null } as const;
    const written: ChangeRecord[] = [];
    for (const attribute of ['status', 'openingHours']) {
      const value = (await store.holding(placeId, attribute))?.value ?? null;
      if (value === null) continue;
      const record = await records.confirm(placeId, attribute, value, origin, evidence);
      if (record !== null) written.push(record);
    }
    return {
      place: {
        placeId: place.placeId,
        kindId: place.kindId,
        names: place.names.map((name) => ({ ...name })),
        location: { latitude: place.location.latitude, longitude: place.location.longitude },
      },
      records: written,
    };
  }

  private async openReading(tx: Transaction, readingId: string) {
    const reading = await this.parts.store.readingForUpdate(readingId, tx);
    if (reading === null) {
      throw new CuratorRefusalError('console.reading-unknown', `No reading "${readingId}".`);
    }
    if (reading.state !== 'open') {
      throw new CuratorRefusalError(
        'console.reading-decided',
        `The reading ${readingId} was answered already: it is ${reading.state}.`,
      );
    }
    return reading;
  }

  /** The Place to change: there, and not merged into another. */
  private async placeToChange(tx: Transaction, placeId: string) {
    if (issuedKeyOf(placeId) === null) {
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    }
    const merged = await tx.query<{ merged_into: string | null }>(sql`
      select merged_into_place_id::text as merged_into
        from places.place where place_id = ${placeId}::bigint
    `);
    const [row] = merged.rows;
    if (row === undefined) {
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    }
    if (row.merged_into !== null) {
      throw new CuratorRefusalError(
        'console.place-merged',
        `The Place ${placeId} was merged into ${row.merged_into}.`,
      );
    }
    const place = await this.parts.base.findPlace(placeId, tx);
    if (place === null) {
      throw new CuratorRefusalError('console.place-unknown', `No Place "${placeId}".`);
    }
    return place;
  }

  /** The hours each Place holds, with the record that set them and the licence of its Source. */
  private async hoursOf(placeIds: readonly string[]): Promise<ReadonlyMap<string, HeldHours>> {
    if (placeIds.length === 0) return new Map();
    const found = await this.parts.database.query<
      RecordRow & { owner: string; opening_hours: string | null; licence: string | null }
    >(sql`
      select rules.place_id::text as owner, rules.opening_hours,
             record.change_record_id::text as change_record_id,
             record.place_id::text as place_id, record.subject, record.origin, record.evidence,
             record.state, record.created_at, record.decided_at, record.decided_by,
             record.undoes::text as undoes, record.superseded_by::text as superseded_by,
             record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence
                 from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId'
                  and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc
                limit 1)) as licence
        from places.place_access_rules rules
        left join places.change_record record
          on record.change_record_id = rules.opening_hours_set_by
        left join places.source_run run on run.run_id = record.run_id
       where rules.place_id = any(${[...placeIds]}::bigint[])
    `);
    return new Map(
      found.rows.map((row): [string, HeldHours] => {
        if ((row.change_record_id as string | null) === null) {
          return [row.owner, { openingHours: row.opening_hours, setBy: null }];
        }
        const record = recordOf(row);
        const setBy: ChangeRef = {
          recordId: record.recordId,
          origin: record.origin,
          state: record.state,
          at: record.createdAt,
          sourceRecord: record.evidence.kind === 'source' ? record.evidence.recordId : null,
          licence: record.origin.kind === 'source' ? row.licence : null,
          checkedOn: checkedOnOf(record),
        };
        return [row.owner, { openingHours: row.opening_hours, setBy }];
      }),
    );
  }
}
