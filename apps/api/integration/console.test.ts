import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type AuditAction,
  auditActions,
  consoleChangeAnswerSchema,
  consoleEditsEndpoint,
  consoleHistoryEndpoint,
  consoleHistorySchema,
  consoleHoursEndpoint,
  consoleHoursSchema,
  consoleMeEndpoint,
  consoleMergeEndpoint,
  consoleMoveEndpoint,
  type ConsolePlace,
  consolePlaceEndpoint,
  consolePlaceSchema,
  consolePlacesEndpoint,
  consolePlacesSchema,
  consoleSplitEndpoint,
  consoleSplitAnswerSchema,
  consoleUndoEndpoint,
  type CuratorEdit,
  type Endpoint,
  endpoints,
  errorEnvelopeSchema,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Place } from '../src/modules/places/index.ts';
import { townSeedDir } from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { type ConsoleTown, consoleTown } from './console-town.ts';
import { type ConsoleSources, consoleSourcesEndpoint } from '@promenade/contracts';

/**
 * The console's endpoints over the fixed town, against the Postgres and the
 * object store of the compose environment (S1.3-05): who may call them, the
 * list of Places, the Place with every attribute traced to its Source, each
 * attribute edited, merge, split, hide and undo with the history of each, the
 * Key Places, the hours over two weeks, what reaches a city version, the
 * audit log — one entry per action, in its transaction, never changed —, and
 * the walk of every console route that changes something.
 */
let at: ConsoleTown;

beforeAll(async () => {
  // A start by hand launches nothing on the machine: the launcher's executor only records it.
  at = await consoleTown({ executor: new RecordingJobExecutor() });
}, 240_000);

afterAll(async () => {
  await at.close();
});

const errorOf = (body: unknown) => errorEnvelopeSchema.parse(body).error.code;

/**
 * An open Proposed Change of new hours for a Place, as a run of the map with
 * no line writes one — written straight into the table, for the walk of the
 * routes: the queue's own tests make them through the gathering
 * (`proposed-changes.test.ts`).
 */
async function proposeHours(key: string, openingHours: string): Promise<string> {
  const place = await at.place(key);
  const from =
    place.accessRules?.openingHours == null
      ? null
      : {
          openingHours: place.accessRules.openingHours,
          hoursConfidence: place.accessRules.hoursConfidence,
        };
  const subject = {
    kind: 'attribute',
    attribute: 'openingHours',
    from,
    to: { openingHours, hoursConfidence: 'known' },
  };
  const evidence = {
    kind: 'source',
    recordId: 'node/1',
    snapshotId: null,
    revision: null,
    upstreamDate: null,
    retrievedOn: '2026-12-14',
  };
  const written = await at.observer.query<{ change_record_id: string }>(
    `insert into places.change_record
       (place_id, subject_kind, attribute, subject, origin, origin_key, evidence, state)
     values ($1::bigint, 'attribute', 'openingHours', $2::jsonb, $3::jsonb,
             'source:invented-extracts', $4::jsonb, 'proposed')
     returning change_record_id::text as change_record_id`,
    [
      place.placeId,
      JSON.stringify(subject),
      JSON.stringify({ kind: 'source', sourceId: 'invented-extracts' }),
      JSON.stringify(evidence),
    ],
  );
  return written.rows[0]?.change_record_id ?? '';
}

/** A run held over the town's country, as a run of the map that would close too much leaves it (`held-runs.test.ts`). */
async function holdRun(): Promise<string> {
  const written = await at.observer.query<{ held_run_id: string }>(
    `insert into places.held_run
       (region_id, check_id, read, held_at, closures, closure_limit, share_limit_per_mille,
        share_minimum_places, over_closures, over_share, would)
     select region_id, 'map', 'map', now(), 25, 20, 50, 10, true, false,
            '{"closures":25,"kinds":0,"moves":0,"hours":0,"names":0,"other":0,"created":0}'::jsonb
       from places.region where parent_region_id is null
     returning held_run_id::text as held_run_id`,
  );
  return written.rows[0]?.held_run_id ?? '';
}

/**
 * An open reading of a Place's website with a fragment for the Curator, as
 * the website Freshness Check writes one — written straight into the table,
 * for the walk of the routes: the check's own test reads recorded pages
 * (`website-check.test.ts`).
 */
async function openReading(key: string): Promise<string> {
  const written = await at.observer.query<{ reading_id: string }>(
    `insert into places.website_reading
       (run_key, place_id, address, checked_at, outcome, sha256, fragment, names_place, state)
     values ($1, $2::bigint, 'https://site.example.test/', now(), 'read', $3,
             'Часы работы: ежедневно 10:00–18:00', true, 'open')
     returning reading_id::text as reading_id`,
    [`walk-${key}`, (await at.place(key)).placeId, 'a'.repeat(64)],
  );
  return written.rows[0]?.reading_id ?? '';
}

async function placeOf(placeId: string) {
  const answer = await at.ask(consolePlaceEndpoint, { params: { placeId } });
  expect(answer.status).toBe(200);
  return consolePlaceSchema.parse(answer.body);
}

async function historyOf(placeId: string) {
  const answer = await at.ask(consoleHistoryEndpoint, { params: { placeId } });
  expect(answer.status).toBe(200);
  return consoleHistorySchema.parse(answer.body);
}

async function edit(placeId: string, edits: readonly CuratorEdit[]) {
  const answer = await at.ask(consoleEditsEndpoint, { params: { placeId }, body: { edits } });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return consoleChangeAnswerSchema.parse(answer.body);
}

async function list(query: Record<string, string>) {
  const answer = await at.ask(consolePlacesEndpoint, { params: { cityId: at.cityId }, query });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return consolePlacesSchema.parse(answer.body);
}

const entriesOf = (placeId: string) => at.audit.entriesAbout('place', placeId);
const entriesByCurator = () =>
  at.audit.entriesBy({ kind: 'person', personId: at.curator.personId });

describe('who may call the console', () => {
  it('tells a person with no internal role nothing of the base: refused, from the database', async () => {
    const answer = await at.ask(consoleMeEndpoint, {}, at.guest.token);
    expect(answer.status).toBe(403);
    expect(errorOf(answer.body)).toBe('access.refused');

    const places = await at.ask(
      consolePlacesEndpoint,
      { params: { cityId: at.cityId } },
      at.guest.token,
    );
    expect(places.status).toBe(403);
  });

  it('lets a Moderator in, and refuses the Places, which are the Curator’s', async () => {
    const me = await at.ask(consoleMeEndpoint, {}, at.moderator.token);
    expect(me.body).toEqual({ roles: ['moderator'] });

    const places = await at.ask(
      consolePlacesEndpoint,
      { params: { cityId: at.cityId } },
      at.moderator.token,
    );
    expect(places.status).toBe(403);
    expect(errorOf(places.body)).toBe('access.refused');
  });

  it('serves the Curator, and mirrors the roles granted into the claims of the person’s tokens', async () => {
    const me = await at.ask(consoleMeEndpoint);
    expect(me.body).toEqual({ roles: ['curator'] });
    expect(at.identities.claimedRolesOf(at.curator.personId)).toEqual(['curator']);
  });

  it('refuses a person whose role was taken away, from the next request on', async () => {
    const leaving = at.identities.signInWithAddress('leaving@example.test');
    await at.grant(leaving, 'curator');
    expect((await at.ask(consoleMeEndpoint, {}, leaving.token)).status).toBe(200);

    await at.unitOfWork.run((tx) =>
      at.roles.revokeRoles(tx, leaving.personId, ['curator'], { kind: 'job', job: 'console-test' }),
    );

    expect((await at.ask(consoleMeEndpoint, {}, leaving.token)).status).toBe(403);
    expect(at.identities.claimedRolesOf(leaving.personId)).toEqual([]);
    const written = await at.audit.entriesAbout('person', leaving.personId);
    expect(written.map((entry) => entry.action)).toEqual(['role.grant', 'role.revoke']);
  });
});

describe('the list of Places', () => {
  it('finds a Place by a part of its name in either language', async () => {
    const hall = await at.place('town-hall');
    for (const name of Object.values(await at.namesOf('town-hall'))) {
      const part = name.slice(1, -1);
      const found = await list({ q: part });
      expect(
        found.places.map((row) => row.placeId),
        part,
      ).toContain(hall.placeId);
    }
  });

  it('narrows the list by each filter as the same question asked of the base does', async () => {
    const all = await at.town.base.placesOfCity(at.cityId);
    const ids = (rows: { placeId: string }[]) => rows.map((row) => row.placeId).sort();
    const of = (places: readonly Place[]) => places.map((place) => place.placeId).sort();

    for (const kind of ['sight', 'venue', 'nature']) {
      expect(ids((await list({ kind, limit: '500' })).places)).toEqual(
        of(all.filter((place) => place.kindId === kind)),
      );
    }
    for (const status of ['open', 'temporarily-closed', 'permanently-closed'] as const) {
      expect(ids((await list({ status, limit: '500' })).places)).toEqual(
        of(all.filter((place) => place.status === status)),
      );
    }
    const inAreas = await at.observer.query<{ area_id: string; place_id: string }>(
      `select area.area_id, place.place_id::text as place_id
         from places.area area join places.place place on ST_Covers(area.boundary, place.location)
        where area.city_id = $1 and place.city_id = $1 and place.merged_into_place_id is null`,
      [at.cityId],
    );
    const areaIds = [...new Set(inAreas.rows.map((row) => row.area_id))];
    expect(areaIds.length).toBeGreaterThan(0);
    for (const area of areaIds) {
      expect(ids((await list({ area, limit: '500' })).places)).toEqual(
        inAreas.rows
          .filter((row) => row.area_id === area)
          .map((row) => row.place_id)
          .sort(),
      );
    }
    const flaggedRows = await at.observer.query<{ place_id: string }>(
      `select place.place_id::text as place_id from places.place place
        where place.city_id = $1 and place.boundary is not null and place.merged_into_place_id is null
          and not exists (select from places.entrance gate where gate.territory_id = place.place_id)`,
      [at.cityId],
    );
    const shown = await list({ show: 'flagged' });
    expect(ids(shown.places)).toEqual(flaggedRows.rows.map((row) => row.place_id).sort());
    expect(shown.counts.territoriesWithoutEntrance).toBe(flaggedRows.rows.length);
    expect(shown.places.every((row) => row.flaggedNoEntrance)).toBe(true);
  });

  it('says when nothing is found, and counts the whole city whatever the search', async () => {
    const found = await list({ q: 'no place is called this' });
    expect(found.matching).toBe(0);
    expect(found.places).toEqual([]);
    expect(found.counts.places).toBe((await at.town.base.placesOfCity(at.cityId)).length);
  });

  it('answers an unknown city by its code', async () => {
    const answer = await at.ask(consolePlacesEndpoint, { params: { cityId: 'no-such-city' } });
    expect(answer.status).toBe(404);
    expect(errorOf(answer.body)).toBe('console.city-unknown');
  });
});

describe('a Place traced to its Sources', () => {
  it('gives every attribute the record that set it and the one that last confirmed it, with the Source, its record, licence and day', async () => {
    const garden = await at.place('botanical-garden');
    const read = await placeOf(garden.placeId);

    const attributes = Object.entries(read.attributes).filter(([, held]) => held.value !== null);
    expect(attributes.length).toBeGreaterThan(10);
    for (const [attribute, held] of attributes) {
      expect(held.setBy, attribute).not.toBeNull();
      expect(held.confirmedBy, attribute).not.toBeNull();
      if (held.setBy?.origin.kind === 'source') {
        expect(held.setBy.licence, attribute).toMatch(/\S/);
        expect(held.setBy.sourceRecord, attribute).toMatch(/\S/);
      }
      expect(held.confirmedBy?.checkedOn, attribute).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // What the map said, and what the Curator decided, side by side.
    expect(read.attributes['kindId']?.setBy?.origin.kind).toBe('source');
    expect(read.attributes['parking:car']?.setBy?.origin.kind).toBe('curator');
    expect(read.isTerritory).toBe(true);
    expect(read.links.length).toBeGreaterThan(0);
    expect(read.protection.curatorDecided).toBe(true);
  });

  it('answers a Place that is none by its code', async () => {
    const answer = await at.ask(consolePlaceEndpoint, { params: { placeId: '999999999' } });
    expect(answer.status).toBe(404);
    expect(errorOf(answer.body)).toBe('console.place-unknown');
  });
});

describe('every attribute edited through the console', () => {
  const editsOf = async (): Promise<[string, CuratorEdit, AuditAction][]> => {
    const rose = await at.place('rose-garden');
    const tower = await at.place('clock-tower');
    const [lon, lat] = [rose.location.longitude, rose.location.latitude];
    const square = (half: number) => ({
      type: 'MultiPolygon' as const,
      coordinates: [
        [
          [
            [lon - half, lat - half] as [number, number],
            [lon + half, lat - half] as [number, number],
            [lon + half, lat + half] as [number, number],
            [lon - half, lat + half] as [number, number],
            [lon - half, lat - half] as [number, number],
          ],
        ],
      ],
    });
    return [
      // A Place no Source of popularity names: the town's recorded popularity finds the others by their kind.
      ['memorial-plaque', { attribute: 'kindId', value: 'sight' }, 'place.edit'],
      ['clock-tower', { attribute: 'experience', value: 'inside' }, 'place.edit'],
      ['clock-tower', { attribute: 'status', value: 'temporarily-closed' }, 'place.edit'],
      ['clock-tower', { attribute: 'typicalVisitSeconds', value: 2400 }, 'place.edit'],
      ['clock-tower', { attribute: 'manual', value: true }, 'place.edit'],
      ['clock-tower', { attribute: 'triggerRadiusMeters', value: 45 }, 'place.edit'],
      ['clock-tower', { attribute: 'hidden', value: true }, 'place.hide'],
      ['tavern', { attribute: 'curatorSelected', value: true }, 'place.venue-select'],
      ['clock-tower', { attribute: 'keyPlace', value: false }, 'place.key-remove'],
      [
        'clock-tower',
        {
          attribute: 'location',
          value: {
            latitude: tower.location.latitude + 0.0001,
            longitude: tower.location.longitude,
          },
        },
        'place.edit',
      ],
      ['rose-garden', { attribute: 'boundary', value: square(0.0004) }, 'place.edit'],
      [
        'rose-garden',
        { attribute: 'entrances', value: [{ latitude: lat - 0.0004, longitude: lon }] },
        'place.edit',
      ],
      [
        'clock-tower',
        {
          attribute: 'openingHours',
          value: { openingHours: 'Mo-Fr 09:00-17:00', hoursConfidence: 'known' },
        },
        'place.edit',
      ],
      [
        'clock-tower',
        { attribute: 'price', value: { amountMinor: 300, currency: 'XTS' } },
        'place.edit',
      ],
      ['clock-tower', { attribute: 'ticketRequired', value: true }, 'place.edit'],
      [
        'clock-tower',
        {
          attribute: 'parking',
          travelMode: 'car',
          value: {
            latitude: tower.location.latitude,
            longitude: tower.location.longitude + 0.0002,
          },
        },
        'place.edit',
      ],
      [
        'clock-tower',
        {
          attribute: 'parking',
          travelMode: 'bicycle',
          value: {
            latitude: tower.location.latitude,
            longitude: tower.location.longitude - 0.0002,
          },
        },
        'place.edit',
      ],
      ['clock-tower', { attribute: 'name', locale: 'en', value: 'The Clock Tower' }, 'place.edit'],
    ];
  };

  it('writes for each an accepted change record of the Curator, which then sets it, and one entry of the audit log', async () => {
    for (const [key, change, action] of await editsOf()) {
      const placeId = (await at.place(key)).placeId;
      const before = await entriesOf(placeId);

      const answer = await edit(placeId, [change]);

      const attribute =
        change.attribute === 'name'
          ? `name:${change.locale}`
          : change.attribute === 'parking'
            ? `parking:${change.travelMode}`
            : change.attribute;
      const label = `${key} ${attribute}`;
      const [record, ...rest] = answer.records;
      expect(rest, label).toEqual([]);
      expect(record?.state, label).toBe('accepted');
      expect(record?.origin, label).toEqual({ kind: 'curator', curatorId: at.curator.personId });
      expect(answer.place.attributes[attribute]?.setBy?.recordId, label).toBe(record?.recordId);

      const after = await entriesOf(placeId);
      expect(after.length - before.length, label).toBe(1);
      const entry = after.at(-1);
      expect(entry?.action, label).toBe(action);
      expect(entry?.actor, label).toEqual({ kind: 'person', personId: at.curator.personId });
      expect(Object.keys(entry?.changes ?? {}), label).toContain(
        change.attribute === 'status' ? 'status' : attribute,
      );
    }
  });

  it('refuses an edit that does not fit, and writes nothing', async () => {
    const hall = await at.place('history-museum');
    const before = await entriesOf(hall.placeId);

    const answer = await at.ask(consoleEditsEndpoint, {
      params: { placeId: hall.placeId },
      body: { edits: [{ attribute: 'curatorSelected', value: true }] },
    });

    expect(answer.status).toBe(422);
    expect(errorOf(answer.body)).toBe('console.edit-refused');
    expect(await entriesOf(hall.placeId)).toEqual(before);
    expect((await placeOf(hall.placeId)).attributes['curatorSelected']?.value).toBe(false);
  });

  it('leaves the edited attribute as the Curator set it after the gathering runs again', async () => {
    const market = await at.place('covered-market');
    await edit(market.placeId, [
      {
        attribute: 'openingHours',
        value: { openingHours: 'Tu-Su 07:00-14:00', hoursConfidence: 'known' },
      },
      { attribute: 'name', locale: 'en', value: 'The Covered Market' },
    ]);

    await at.town.gather();

    const after = await placeOf(market.placeId);
    expect(after.attributes['openingHours']?.value).toEqual({
      openingHours: 'Tu-Su 07:00-14:00',
      hoursConfidence: 'known',
    });
    expect(after.attributes['openingHours']?.setBy?.origin.kind).toBe('curator');
    expect((after.attributes['name:en']?.value as { name: string }).name).toBe(
      'The Covered Market',
    );
  });
});

describe('the hours over two weeks', () => {
  it('previews hours before they are saved, and saving them shows the same intervals', async () => {
    const bakery = await at.place('bakery');
    const firstDay = '2030-01-07';
    const now = consoleHoursSchema.parse(
      (
        await at.ask(consoleHoursEndpoint, {
          params: { placeId: bakery.placeId },
          query: { firstDay },
        })
      ).body,
    );
    const tried = consoleHoursSchema.parse(
      (
        await at.ask(consoleHoursEndpoint, {
          params: { placeId: bakery.placeId },
          query: { firstDay, openingHours: 'Mo-Su 06:00-09:00' },
        })
      ).body,
    );
    expect(now.proposed).toBe(false);
    expect(tried.proposed).toBe(true);
    expect(tried.intervals).not.toEqual(now.intervals);
    expect(tried.intervals).toHaveLength(14);

    await edit(bakery.placeId, [
      {
        attribute: 'openingHours',
        value: { openingHours: 'Mo-Su 06:00-09:00', hoursConfidence: 'known' },
      },
    ]);
    const saved = consoleHoursSchema.parse(
      (
        await at.ask(consoleHoursEndpoint, {
          params: { placeId: bakery.placeId },
          query: { firstDay },
        })
      ).body,
    );
    expect(saved.intervals).toEqual(tried.intervals);
    // A preview writes nothing.
    const previews = (await entriesOf(bakery.placeId)).length;
    expect(previews).toBe(1);
  });
});

describe('merge, split, hide and undo, each in the history and the audit log', () => {
  it('merges two Places and splits them back to what they were; the old identifier resolves meanwhile', async () => {
    const kept = await at.place('arcade-mosaic');
    const merged = await at.place('old-well');
    const before = { kept: await placeOf(kept.placeId), merged: await placeOf(merged.placeId) };
    const auditBefore = (await entriesByCurator()).length;

    const merging = await at.ask(consoleMergeEndpoint, {
      params: { placeId: kept.placeId },
      body: { mergedPlaceId: merged.placeId, take: [] },
    });
    expect(merging.status, JSON.stringify(merging.body)).toBe(200);
    const afterMerge = consoleChangeAnswerSchema.parse(merging.body).place;
    expect(afterMerge.mergedFrom.map((one) => one.place.placeId)).toEqual([merged.placeId]);
    expect(await at.changes.resolvePlaceId(merged.placeId)).toBe(kept.placeId);
    expect((await list({ limit: '500' })).places.map((row) => row.placeId)).not.toContain(
      merged.placeId,
    );
    expect((await placeOf(merged.placeId)).mergedInto?.placeId).toBe(kept.placeId);

    // A Place merged into another is changed there.
    const refused = await at.ask(consoleEditsEndpoint, {
      params: { placeId: merged.placeId },
      body: { edits: [{ attribute: 'manual', value: true }] },
    });
    expect(errorOf(refused.body)).toBe('console.place-merged');

    const links = afterMerge.mergedFrom[0]?.links ?? [];
    const splitting = await at.ask(consoleSplitEndpoint, {
      params: { placeId: kept.placeId },
      body: { links, dossier: 'stays' },
    });
    expect(splitting.status, JSON.stringify(splitting.body)).toBe(201);
    const split = consoleSplitAnswerSchema.parse(splitting.body);
    expect(split.split.placeId).toBe(merged.placeId);

    const after = { kept: await placeOf(kept.placeId), merged: await placeOf(merged.placeId) };
    expect(after.kept.attributes).toEqual(before.kept.attributes);
    expect(after.merged.attributes).toEqual(before.merged.attributes);
    expect(after.kept.links).toEqual(before.kept.links);
    expect(after.merged.links).toEqual(before.merged.links);
    expect(after.merged.mergedInto).toBeNull();
    expect(await at.changes.resolvePlaceId(merged.placeId)).toBe(merged.placeId);

    for (const placeId of [kept.placeId, merged.placeId]) {
      const kinds = (await historyOf(placeId)).entries.map((entry) => entry.record.subject.kind);
      expect(kinds.slice(-2), placeId).toEqual(['merged', 'split']);
    }
    const written = (await entriesByCurator()).slice(auditBefore);
    expect(written.map((entry) => entry.action)).toEqual(['place.merge', 'place.split']);
  });

  it('hides a Place and gives it back by undoing the hiding; the history shows both and what can still be undone', async () => {
    const mosaic = await at.place('arcade-mosaic');
    const hiding = await edit(mosaic.placeId, [{ attribute: 'hidden', value: true }]);
    const [hid] = hiding.records;
    expect(hiding.place.attributes['hidden']?.value).toBe(true);

    const undoing = await at.ask(consoleUndoEndpoint, {
      params: { recordId: hid?.recordId ?? '' },
      body: {},
    });
    expect(undoing.status, JSON.stringify(undoing.body)).toBe(200);
    const undone = consoleChangeAnswerSchema.parse(undoing.body);
    expect(undone.place.attributes['hidden']?.value).toBe(false);
    expect(undone.records[0]?.undoes).toBe(hid?.recordId);

    const history = await historyOf(mosaic.placeId);
    const last = history.entries.slice(-2);
    expect(last.map((entry) => entry.record.recordId)).toEqual([
      hid?.recordId,
      undone.records[0]?.recordId,
    ]);
    expect(last[0]?.undo).toEqual({
      allowed: false,
      reason: 'changed-since',
      later: { recordId: undone.records[0]?.recordId, at: undone.records[0]?.createdAt },
    });
    expect(last[1]?.undo).toEqual({ allowed: true });

    const refused = await at.ask(consoleUndoEndpoint, {
      params: { recordId: hid?.recordId ?? '' },
      body: {},
    });
    expect(refused.status).toBe(409);
    expect(errorOf(refused.body)).toBe('console.undo-refused');

    const actions = (await entriesOf(mosaic.placeId)).slice(-2).map((entry) => entry.action);
    expect(actions).toEqual(['place.hide', 'place.undo']);
  });

  it('writes no entry of the audit log for an action that was refused: the entry is in the transaction of the change', async () => {
    const mosaic = await at.place('arcade-mosaic');
    const before = (await entriesByCurator()).length;

    const refused = await at.ask(consoleMergeEndpoint, {
      params: { placeId: mosaic.placeId },
      body: { mergedPlaceId: mosaic.placeId, take: [] },
    });

    expect(errorOf(refused.body)).toBe('console.merge-refused');
    expect((await entriesByCurator()).length).toBe(before);
  });

  it('refuses a split that would leave the Place no record of its own, and the undoing of a record that is none', async () => {
    const mosaic = await at.place('arcade-mosaic');
    const read = await at.ask(consolePlaceEndpoint, { params: { placeId: mosaic.placeId } });
    const links = (read.body as ConsolePlace).links.map(({ sourceId, recordId }) => ({
      sourceId,
      recordId,
    }));
    const before = (await entriesByCurator()).length;

    const splitting = await at.ask(consoleSplitEndpoint, {
      params: { placeId: mosaic.placeId },
      body: { links, dossier: 'stays' },
    });
    const undoing = await at.ask(consoleUndoEndpoint, {
      params: { recordId: '999999999' },
      body: {},
    });

    expect([splitting.status, errorOf(splitting.body)]).toEqual([409, 'console.split-refused']);
    expect([undoing.status, errorOf(undoing.body)]).toEqual([404, 'console.change-unknown']);
    expect((await entriesByCurator()).length).toBe(before);
  });
});

describe('the Key Places of the town', () => {
  const qrank = JSON.parse(readFileSync(join(townSeedDir, 'popularity/qrank.json'), 'utf8')) as {
    answers: Record<string, number | 'not-found'>;
  };

  it('are the ones seeded from page views and heritage categories, each with how it got on the list', async () => {
    const fresh = await list({ show: 'key', limit: '500' });
    const mostRead = Object.entries(qrank.answers)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([key]) => key);
    const expected: string[] = [];
    for (const key of mostRead) {
      // The clock tower was taken off by the Curator in an edit above.
      if (key !== 'clock-tower') expected.push((await at.place(key)).placeId);
    }
    expect(fresh.places.map((row) => row.placeId).sort()).toEqual(expected.sort());
    // The town hall is read most and of national heritage: it is on the list by its heritage.
    const heritage = JSON.parse(
      readFileSync(join(townSeedDir, 'popularity/wikidata-heritage.json'), 'utf8'),
    ) as { answers: Record<string, number> };
    const national = Object.keys(heritage.answers).filter(
      (key) => (heritage.answers[key] ?? 0) >= 3,
    );
    const byHeritage = await Promise.all(
      national.map(async (key) => (await at.place(key)).placeId),
    );
    for (const row of fresh.places) {
      expect([row.placeId, row.keyPlace?.how]).toEqual([
        row.placeId,
        byHeritage.includes(row.placeId) ? 'heritage' : 'views',
      ]);
    }
    expect(byHeritage.length).toBeGreaterThan(0);
    expect(fresh.keyPlaces).toEqual({
      views: 4 - byHeritage.length,
      heritage: byHeritage.length,
      curator: 0,
      removedByCurator: 1,
    });
  });

  it('show a Curator’s addition in the list and in the Place’s history, and a new seeding keeps the Curator’s decisions', async () => {
    const fountain = await at.place('fountain');
    const added = await edit(fountain.placeId, [{ attribute: 'keyPlace', value: true }]);
    expect(added.place.attributes['keyPlace']?.value).toEqual({ how: 'curator' });

    const listed = await list({ show: 'key', limit: '500' });
    expect(listed.places.find((row) => row.placeId === fountain.placeId)?.keyPlace).toEqual({
      how: 'curator',
    });
    const last = (await historyOf(fountain.placeId)).entries.at(-1)?.record;
    expect(last?.subject).toEqual({
      kind: 'attribute',
      attribute: 'keyPlace',
      from: null,
      to: { how: 'curator' },
    });
    expect(last?.origin.kind).toBe('curator');

    // The clock tower, hidden above, is no stop any more: the next most read Place takes its turn.
    const report = await at.keyPlaces.seedKeyPlaces(at.cityId);
    expect(report.keptForCurator).toBeGreaterThanOrEqual(1);
    // Seeded again from the same readings, nothing moves.
    expect((await at.keyPlaces.seedKeyPlaces(at.cityId)).changed).toBe(0);
    const again = await list({ show: 'key', limit: '500' });
    expect(again.places.find((row) => row.placeId === fountain.placeId)?.keyPlace).toEqual({
      how: 'curator',
    });
    expect(again.places.map((row) => row.placeId)).toContain(fountain.placeId);
    expect(again.places.map((row) => row.placeId)).not.toContain(
      (await at.place('clock-tower')).placeId,
    );
  });
});

describe('what reaches a city version', () => {
  it('a Venue no Curator selected is only the place of a Break, a selected one is a stop, and a hidden Place is in none', async () => {
    const tea = await at.place('tea-room');
    const sundial = await at.place('sundial');
    const breakOnly = async () =>
      (await at.build())?.places.find((place) => place.placeId === tea.placeId)?.breakOnly;

    expect(await breakOnly()).toBe(true);
    await edit(tea.placeId, [{ attribute: 'curatorSelected', value: true }]);
    await edit(sundial.placeId, [{ attribute: 'hidden', value: true }]);
    expect(await breakOnly()).toBe(false);
    expect((await at.build())?.places.some((place) => place.placeId === sundial.placeId)).toBe(
      false,
    );

    await edit(tea.placeId, [{ attribute: 'curatorSelected', value: false }]);
    expect(await breakOnly()).toBe(true);
  }, 120_000);
});

describe('the audit log', () => {
  it('refuses to change or remove an entry, from the application’s own database role', async () => {
    const [entry] = await entriesByCurator();
    expect(entry).toBeDefined();
    const id = entry?.auditId ?? '';

    await expect(
      at.observer.query(
        `update identity.audit_entry set action = 'place.edit' where audit_id = $1`,
        [id],
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      at.observer.query(`delete from identity.audit_entry where audit_id = $1`, [id]),
    ).rejects.toThrow(/append-only/);
    await expect(at.observer.query('truncate identity.audit_entry')).rejects.toThrow(/append-only/);
    expect((await entriesByCurator())[0]).toEqual(entry);
  });

  it('has a test here that performs each action the console knows and reads it back', () => {
    const performed = new Set<AuditAction>([
      'role.grant',
      'role.revoke',
      'place.edit',
      'place.hide',
      'place.unhide',
      'place.venue-select',
      'place.venue-deselect',
      'place.key-add',
      'place.key-remove',
      'place.merge',
      'place.split',
      'place.move',
      'place.undo',
      // The queue of Proposed Changes and the held runs: `proposed-changes.test.ts` and
      // `held-runs.test.ts` perform each and read it back.
      'change.accept',
      'change.reject',
      'change.edit-accept',
      'change.accept-group',
      'run.release',
      'run.discard',
      // The Sources tab: `sources-tab.test.ts` performs each and reads it back.
      'match.same',
      'match.different',
      'check.switch-on',
      'check.switch-off',
      'check.interval',
      'check.start',
      // What the website check found, and the list to check in person:
      // `website-check.test.ts` performs each and reads it back.
      'website.enter-hours',
      'website.dismiss',
      'place.confirm',
    ]);
    expect([...performed].sort()).toEqual([...auditActions].sort());
  });

  it.each([
    [
      'place.unhide',
      'watchtower',
      [{ attribute: 'hidden', value: true }],
      [{ attribute: 'hidden', value: false }],
    ],
    ['place.venue-deselect', 'park-cafe', null, [{ attribute: 'curatorSelected', value: false }]],
    ['place.key-add', 'planetarium', null, [{ attribute: 'keyPlace', value: true }]],
  ] as const)('writes %s when the Curator does it', async (action, key, first, then) => {
    const placeId = (await at.place(key)).placeId;
    if (first !== null) await edit(placeId, first);
    await edit(placeId, then);
    expect((await entriesOf(placeId)).at(-1)?.action).toBe(action);
  });

  it('writes place.move when a Place that moved is closed and its Dossier re-linked', async () => {
    const from = await at.place('old-bathhouse');
    const to = await at.place('watchtower');
    const answer = await at.ask(consoleMoveEndpoint, {
      params: { placeId: from.placeId },
      body: { toPlaceId: to.placeId },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect((await entriesOf(from.placeId)).at(-1)?.action).toBe('place.move');
  });
});

describe('the walk of every console route', () => {
  /**
   * A request for every console endpoint that changes something, in an order
   * in which each can be served: an endpoint added without one here fails
   * the walk, so no console action can come without its entry of the audit
   * log.
   */
  const samples: Record<string, () => Promise<Parameters<ConsoleTown['ask']>[1]>> = {
    consoleEditPlace: async () => ({
      params: { placeId: (await at.place('planetarium')).placeId },
      body: { edits: [{ attribute: 'typicalVisitSeconds', value: 4200 }] },
    }),
    consoleUndoChange: async () => {
      const history = await historyOf((await at.place('planetarium')).placeId);
      return { params: { recordId: history.entries.at(-1)?.record.recordId ?? '' }, body: {} };
    },
    consoleMergePlaces: async () => ({
      params: { placeId: (await at.place('hotel')).placeId },
      body: { mergedPlaceId: (await at.place('hostel')).placeId, take: [] },
    }),
    consoleSplitPlace: async () => {
      const hotel = await placeOf((await at.place('hotel')).placeId);
      return {
        params: { placeId: hotel.placeId },
        body: { links: hotel.mergedFrom[0]?.links ?? [], dossier: 'moves' },
      };
    },
    consoleMovePlace: async () => ({
      params: { placeId: (await at.place('cinema')).placeId },
      body: { toPlaceId: (await at.place('planetarium')).placeId },
    }),
    consoleAcceptChange: async () => ({
      params: { recordId: await proposeHours('old-well', 'Mo-Su 09:00-18:00') },
      body: {},
    }),
    consoleRejectChange: async () => ({
      params: { recordId: await proposeHours('sundial', 'Mo-Su 09:00-18:00') },
      body: {},
    }),
    consoleEditAcceptChange: async () => ({
      params: { recordId: await proposeHours('arcade-mosaic', 'Mo-Su 09:00-18:00') },
      body: { value: { openingHours: 'Mo-Su 10:00-18:00', hoursConfidence: 'known' } },
    }),
    consoleAcceptChangeGroup: async () => ({
      body: {
        groupId: 'source:invented-extracts:hours',
        recordIds: [
          await proposeHours('rose-garden', 'Mo-Su 08:00-20:00'),
          await proposeHours('viewpoint', 'Mo-Su 08:00-20:00'),
        ],
      },
    }),
    consoleReleaseHeldRun: async () => ({ params: { heldRunId: await holdRun() }, body: {} }),
    consoleDiscardHeldRun: async () => ({ params: { heldRunId: await holdRun() }, body: {} }),
    consoleDecideDoubtfulMatch: async () => {
      const tab = (await at.ask(consoleSourcesEndpoint, { params: { cityId: at.cityId } }))
        .body as ConsoleSources;
      const [pair] = tab.doubtful.pairs;
      return {
        body: {
          sourceId: pair?.sourceId ?? '',
          recordId: pair?.recordId ?? '',
          placeId: pair?.place.placeId ?? '',
          decision: 'different',
        },
      };
    },
    consoleChangeFreshnessCheck: () =>
      Promise.resolve({ params: { checkId: 'map' }, body: { everyDays: 14 } }),
    consoleStartFreshnessCheck: () => Promise.resolve({ params: { checkId: 'map' }, body: {} }),
    consoleEnterWebsiteHours: async () => ({
      params: { readingId: await openReading('clock-tower') },
      body: { openingHours: 'Mo-Su 10:00-18:00' },
    }),
    consoleDismissWebsiteReading: async () => ({
      params: { readingId: await openReading('old-bridge') },
      body: {},
    }),
    consoleConfirmPlace: async () => ({
      params: { placeId: (await at.place('town-hall')).placeId },
      body: {},
    }),
  };
  const readSamples: Record<string, () => Promise<Parameters<ConsoleTown['ask']>[1]>> = {
    consoleMe: () => Promise.resolve({}),
    consolePlaces: () => Promise.resolve({ params: { cityId: at.cityId } }),
    consolePlace: async () => ({ params: { placeId: (await at.place('hotel')).placeId } }),
    consolePlaceHistory: async () => ({ params: { placeId: (await at.place('hotel')).placeId } }),
    consolePlaceHours: async () => ({ params: { placeId: (await at.place('hotel')).placeId } }),
    consoleChanges: () => Promise.resolve({ params: { cityId: at.cityId } }),
    consoleChange: async () => {
      const history = await historyOf((await at.place('old-well')).placeId);
      return { params: { recordId: history.entries.at(-1)?.record.recordId ?? '' } };
    },
    consoleHeldRun: async () => {
      const held = await at.observer.query<{ held_run_id: string }>(
        'select max(held_run_id)::text as held_run_id from places.held_run',
      );
      return { params: { heldRunId: held.rows[0]?.held_run_id ?? '' } };
    },
    consoleSources: () => Promise.resolve({ params: { cityId: at.cityId } }),
    consoleFreshnessChecks: () => Promise.resolve({}),
    consoleFreshnessCheckRuns: () => Promise.resolve({ params: { checkId: 'map' } }),
    consoleWebsites: () => Promise.resolve({ params: { cityId: at.cityId } }),
  };
  const internal = endpoints.filter((endpoint) => endpoint.access === 'internal');
  const changing = internal.filter((endpoint) => endpoint.method !== 'GET');
  const reading = internal.filter((endpoint) => endpoint.method === 'GET');

  it('knows a request for every console endpoint', () => {
    expect(changing.map((endpoint) => endpoint.operationId).sort()).toEqual(
      Object.keys(samples).sort(),
    );
    expect(reading.map((endpoint) => endpoint.operationId).sort()).toEqual(
      Object.keys(readSamples).sort(),
    );
  });

  it('finds every console action writing exactly one entry of the audit log, and every read writing none', async () => {
    const walk = async (
      endpoint: Endpoint,
      sample: () => Promise<Parameters<ConsoleTown['ask']>[1]>,
    ) => {
      const before = (await entriesByCurator()).length;
      const answer = await at.ask(endpoint, await sample());
      expect(answer.status, `${endpoint.operationId}: ${JSON.stringify(answer.body)}`).toBe(
        endpoint.status,
      );
      return (await entriesByCurator()).length - before;
    };
    for (const endpoint of changing) {
      const sample = samples[endpoint.operationId];
      if (sample === undefined) throw new Error(`No request for ${endpoint.operationId}.`);
      expect(await walk(endpoint, sample), endpoint.operationId).toBe(1);
    }
    for (const endpoint of reading) {
      const sample = readSamples[endpoint.operationId];
      if (sample === undefined) throw new Error(`No request for ${endpoint.operationId}.`);
      expect(await walk(endpoint, sample), endpoint.operationId).toBe(0);
    }
  });
});
