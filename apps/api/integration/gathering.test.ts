import type { AttributeValue, Place } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PLACES_API, type PlacesApi, UndoRefusedError } from '../src/modules/places/index.ts';
import {
  sameState,
  sameValue,
  stateOfPlace,
} from '../src/modules/places/internal/changes/attributes.ts';
import { stateFromRecords } from '../src/modules/places/internal/changes/change-records.ts';
import { readSeed } from '../src/modules/places/internal/seed/seed-files.ts';
import { gatheringFiles } from '../src/modules/places/internal/gathering/gathering-files.ts';
import {
  townGatheringFile,
  townSeedDir,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { sql } from '../src/platform/database/index.ts';
import {
  hoursByLocalName,
  rowsOfBase,
  type TownBase,
  townBase,
  townVariant,
} from './gathered-town.ts';

/**
 * The base of Places gathered and matched through change records (S1.3-04),
 * against the Postgres and the object store of the compose environment: the
 * fixed town gathered from the doubles of its Sources — the map and
 * Wikidata recorded in `fixtures/small-fixed-city/sources`, so that nothing
 * leaves the machine — into a base of its own.
 */
const seed = await readSeed(townSeedDir);
/** The regions of the town's country, as its gathering file names them: the town is data. */
const regionIds = (await gatheringFiles.read(townGatheringFile)).file.regions.map(
  (region) => region.regionId,
);
const localOf = (place: Place): string => place.names.find((name) => name.local)?.name ?? '';
const seedByLocal = new Map(
  seed.places.map((place) => [place.names.find((name) => name.local)?.name ?? '', place]),
);

async function stateNow(town: TownBase, place: Place) {
  const entrances = await town.base.listEntrances(place.placeId);
  return stateOfPlace(
    place,
    entrances.map((entrance) => entrance.location),
  );
}

describe('the fixed town gathered from its Source doubles into an empty base', () => {
  let town: TownBase;
  let seeded: TownBase;
  let cityId: string;
  let first: Awaited<ReturnType<TownBase['gather']>>;
  let places: readonly Place[];

  beforeAll(async () => {
    [town, seeded] = await Promise.all([townBase(), townBase()]);
    cityId = await town.loadFrame();
    first = await town.gather();
    await town.decide();
    places = await town.base.placesOfCity(cityId);
    await seeded.loadSeed();
    await seeded.assignParents(cityId);
  }, 180_000);

  afterAll(async () => {
    await Promise.all([town.close(), seeded.close()]);
  });

  it('makes a Place of every named record of a kept kind, and none of the unnamed artwork', () => {
    expect(first.applied).toBe(true);
    expect(first.created).toBe(seed.places.length);
    expect(first.unnamed).toBe(1);
    expect(places.map(localOf).sort()).toEqual([...seedByLocal.keys()].sort());
    expect(places.some((place) => place.tags['artwork_type'] === 'mural')).toBe(false);
  });

  it('holds the Places, Territories and hours of the seed it replaces', async () => {
    const seededPlaces = await seeded.base.placesOfCity(cityId);
    const parentName = (all: readonly Place[], place: Place) =>
      all.find((one) => one.placeId === place.parentTerritoryId)?.names.find((name) => name.local)
        ?.name ?? null;
    const shape = (all: readonly Place[]) =>
      Object.fromEntries(
        all.map((place) => [
          localOf(place),
          {
            kindId: place.kindId,
            territory: place.boundary !== null,
            parent: parentName(all, place),
            status: place.status,
            experience: place.experience,
            typicalVisitSeconds: place.typicalVisitSeconds,
            manual: place.manual,
            hidden: place.hidden,
            curatorSelected: place.curatorSelected,
            triggerRadiusMeters: place.triggerRadiusMeters,
            price: place.accessRules?.price ?? null,
            openingHours: place.accessRules?.openingHours ?? null,
            themeScores: place.themeScores,
            parking: place.parking,
          },
        ]),
      );
    expect(shape(places)).toEqual(shape(seededPlaces));
    for (const place of places.filter((one) => one.boundary !== null)) {
      const twin = seededPlaces.find((one) => localOf(one) === localOf(place));
      // The same ground, whichever corner its ring starts at and whichever way it turns.
      const corners = (boundary: Place['boundary']) =>
        [
          ...new Set(
            (boundary?.coordinates ?? []).flat(2).map(([x, y]) => `${String(x)} ${String(y)}`),
          ),
        ].sort();
      expect(corners(place.boundary)).toEqual(corners(twin?.boundary ?? null));
      expect((await town.base.listEntrances(place.placeId)).length).toBe(
        (await seeded.base.listEntrances(twin?.placeId ?? '')).length,
      );
    }
    expect(Object.fromEntries(await hoursByLocalName(town, cityId))).toEqual(
      Object.fromEntries(await hoursByLocalName(seeded, cityId)),
    );
  });

  it('names every Place in each language of the country, each with its mark', () => {
    const marks = (local: string) =>
      Object.fromEntries(
        (places.find((place) => localOf(place) === local)?.names ?? []).map((name) => [
          name.locale,
          name.origin,
        ]),
      );
    for (const place of places) {
      expect(place.names.map((name) => name.locale).sort()).toEqual(['en', 'ru']);
      expect(place.names.filter((name) => name.local).map((name) => name.locale)).toEqual(['ru']);
    }
    // The map names the well in Russian only, and so does Wikidata: transliterated.
    expect(marks(seed.places.find((one) => one.key === 'old-well')?.names[0]?.name ?? '')).toEqual({
      ru: 'source',
      en: 'transliterated',
    });
    // The map has no English name of the bridge; Wikidata has, and it is taken.
    const bridge = places.find(
      (place) =>
        localOf(place) === seed.places.find((one) => one.key === 'old-bridge')?.names[0]?.name,
    );
    expect(bridge?.names.find((name) => name.locale === 'en')).toMatchObject({
      name: seed.places
        .find((one) => one.key === 'old-bridge')
        ?.names.find((n) => n.locale === 'en')?.name,
      origin: 'source',
    });
  });

  it('writes one creation record per Place, which refers to the snapshot it came from', async () => {
    const mapLine = first.lines.find((line) => line.sourceId === 'invented-extracts');
    for (const place of places) {
      const history = await town.changes.history(place.placeId);
      const created = history?.records.filter((record) => record.subject.kind === 'created');
      expect(created).toHaveLength(1);
      expect(created?.[0]?.evidence).toMatchObject({
        kind: 'source',
        snapshotId: mapLine?.snapshotId,
      });
      expect(history?.records[0]?.subject.kind).toBe('created');
    }
  });

  it("has every Place's state equal its snapshot plus its applied records", async () => {
    for (const place of places) {
      const history = await town.changes.history(place.placeId);
      expect(sameState(stateFromRecords(history?.records ?? []), await stateNow(town, place))).toBe(
        true,
      );
    }
  });

  it('fills the matched and unmatched records of the lines of the ledger', async () => {
    const found = await town.database.query<{
      source_id: string;
      records_matched: number;
      records_unmatched: number;
    }>(sql`
      select source_id, records_matched, records_unmatched
        from places.source_run where run_id = any(${first.lines.map((line) => line.runId)}::bigint[])
       order by source_id
    `);
    expect(found.rows).toEqual([
      { source_id: 'invented-extracts', records_matched: seed.places.length, records_unmatched: 1 },
      // The doubtful item, the street, and the item outside the town's area is not in the run at all.
      { source_id: 'wikidata', records_matched: 5, records_unmatched: 2 },
    ]);
  });

  it('queues the doubtful pair of the area opened to a Curator', async () => {
    expect(first.queued).toBe(1);
    expect(await town.gathering.doubtfulMatches(null)).toEqual([
      expect.objectContaining({ sourceId: 'wikidata', recordId: 'Q900000017', score: 560 }),
    ]);
  });

  it("changes nothing in a second run, and its Curator's decisions are held already", async () => {
    const before = await rowsOfBase(town);
    const again = await town.gather();
    const decided = await town.decide();
    expect(again).toMatchObject({ applied: true, created: 0, adopted: 0, linked: 0, queued: 0 });
    // What the map says of the values its Curator set it said before: nothing is written of it.
    expect(again.changes).toMatchObject({ confirmed: 0, applied: 0, proposed: 0, kept: 0 });
    expect(decided.written).toBe(0);
    expect(await rowsOfBase(town)).toEqual(before);
  });

  it("undoes a Curator's edit made through places/index.ts, leaving the Place as it was, with both in its history", async () => {
    const [place] = places;
    if (place === undefined) throw new Error('No Place.');
    const before = await stateNow(town, place);

    const edit = await town.changes.recordCuratorEdit(place.placeId, 'typicalVisitSeconds', 4321, {
      curatorId: 'curator-1',
      note: 'measured on a walk',
    });
    expect((await town.base.findPlace(place.placeId))?.typicalVisitSeconds).toBe(4321);
    const undo = await town.changes.undoChange(edit.recordId, { curatorId: 'curator-1' });

    const after = await town.base.findPlace(place.placeId);
    if (after === null) throw new Error('The Place is gone.');
    expect(sameState(await stateNow(town, after), before)).toBe(true);
    const history = (await town.changes.history(place.placeId))?.records ?? [];
    expect(history.slice(-2).map((record) => [record.recordId, record.undoes])).toEqual([
      [edit.recordId, null],
      [undo.recordId, edit.recordId],
    ]);
    expect(history.at(-2)?.evidence).toEqual({ kind: 'curator', note: 'measured on a walk' });
  });

  it('puts each kept kind into the version built from the base with its role, leaves out what is no stop, and names each Place in each language with its mark', async () => {
    const kinds = await town.base.listKinds();
    const fountain = places.find(
      (place) =>
        localOf(place) === seed.places.find((one) => one.key === 'fountain')?.names[0]?.name,
    );
    if (fountain === undefined) throw new Error('No fountain.');
    await town.changes.recordCuratorEdit(fountain.placeId, 'hidden', true, { curatorId: 'c' });

    await town.build(cityId);
    const version = await town.app.get<PlacesApi>(PLACES_API).publishedCity(cityId, 'foot');
    if (version === null) throw new Error('No version was published.');
    const inVersion = new Map(version.places.map((place) => [place.placeId, place]));

    for (const kind of kinds) {
      const ofKind = places.filter((place) => place.kindId === kind.kindId);
      // Every kind the base keeps has a Place in the town.
      expect({ kind: kind.kindId, places: ofKind.length > 0 }).toEqual({
        kind: kind.kindId,
        places: true,
      });
      for (const place of ofKind) {
        const held = inVersion.get(place.placeId);
        // Hidden, closed for good, or nested and manual — positioning cannot find it inside its Territory.
        const leftOut =
          place.placeId === fountain.placeId ||
          place.status === 'permanently-closed' ||
          (place.manual && place.parentTerritoryId !== null);
        expect({ place: localOf(place), held: held !== undefined }).toEqual({
          place: localOf(place),
          held: !leftOut,
        });
        if (held === undefined) continue;
        expect(held.role).toBe(kind.role);
        expect(held.breakOnly).toBe(kind.kindId === 'venue' && !place.curatorSelected);
        expect(held.names.map((name) => name.locale).sort()).toEqual(['en', 'ru']);
        for (const name of held.names) {
          expect(name.origin).toBe(place.names.find((one) => one.locale === name.locale)?.origin);
        }
      }
    }
    // The Venues no Curator selected are the place of a Break only, never a stop.
    expect(version.places.filter((place) => place.breakOnly).map((place) => place.kindId)).toEqual([
      'venue',
      'venue',
    ]);
    expect(
      version.places.some((place) => place.names.some((name) => name.origin === 'transliterated')),
    ).toBe(true);
    await town.changes.recordCuratorEdit(fountain.placeId, 'hidden', false, { curatorId: 'c' });
  });

  it("takes a name Preparation proposes over a transliteration, marked as generated, and never over a Curator's name", async () => {
    const named = (key: string) =>
      places.find(
        (place) => localOf(place) === seed.places.find((one) => one.key === key)?.names[0]?.name,
      );
    const well = named('old-well');
    const hall = named('town-hall');
    if (well === undefined || hall === undefined) throw new Error('No such Place.');

    expect(
      await town.changes.proposeGeneratedName(well.placeId, 'en', 'The Old Well', 'dossier-1'),
    ).toBe('applied');
    expect(
      (await town.changes.namesOfPlace(well.placeId))?.find((one) => one.locale === 'en'),
    ).toEqual({
      locale: 'en',
      name: 'The Old Well',
      origin: 'generated',
      local: false,
    });

    await town.changes.recordCuratorEdit(
      hall.placeId,
      'name:en',
      { name: 'City Hall', origin: 'curator', local: false },
      { curatorId: 'c' },
    );
    expect(await town.changes.proposeGeneratedName(hall.placeId, 'en', 'Town House', null)).toBe(
      'kept',
    );
    expect(
      (await town.changes.namesOfPlace(hall.placeId))?.find((one) => one.locale === 'en')?.name,
    ).toBe('City Hall');

    // A gathering again: the Sources still name neither in English, and both names stay.
    await town.gather();
    expect(
      (await town.changes.namesOfPlace(well.placeId))?.find((one) => one.locale === 'en')?.origin,
    ).toBe('generated');
    expect(
      (await town.changes.namesOfPlace(hall.placeId))?.find((one) => one.locale === 'en')?.name,
    ).toBe('City Hall');
  });

  it('writes every kind of attribute through a record, and undoes each, the state its records give all along', async () => {
    const garden = places.find(
      (place) => place.boundary !== null && place.parentTerritoryId === null,
    );
    if (garden === undefined) throw new Error('No Territory.');
    const original = await stateNow(town, garden);
    const point = {
      latitude: garden.location.latitude + 0.0001,
      longitude: garden.location.longitude,
    };
    const edits: [string, AttributeValue][] = [
      ['location', point],
      ['entrances', [point]],
      ['tags', { leisure: 'garden', name: 'Сад' }],
      ['openingHours', { openingHours: 'Mo-Fr 09:00-17:00', hoursConfidence: 'known' }],
      ['price', { amountMinor: 900, currency: 'XTS' }],
      ['ticketRequired', false],
      ['name:en', { name: 'The Garden', origin: 'curator', local: false }],
      ['theme:history', 300],
      ['parking:bicycle', point],
      ['status', 'temporarily-closed'],
      ['experience', 'inside'],
    ];
    const made = [];
    for (const [attribute, value] of edits) {
      made.push(
        await town.changes.recordCuratorEdit(garden.placeId, attribute, value, { curatorId: 'c' }),
      );
      const now = await town.base.findPlace(garden.placeId);
      if (now === null) throw new Error('The Place is gone.');
      expect(sameValue((await stateNow(town, now))[attribute] ?? null, value)).toBe(true);
    }
    for (const record of made.reverse())
      await town.changes.undoChange(record.recordId, { curatorId: 'c' });

    const back = await town.base.findPlace(garden.placeId);
    if (back === null) throw new Error('The Place is gone.');
    expect(sameState(await stateNow(town, back), original)).toBe(true);
    const history = await town.changes.history(garden.placeId);
    expect(sameState(stateFromRecords(history?.records ?? []), original)).toBe(true);
  });

  it('refuses to undo a change once a later record changed the same attribute', async () => {
    const [, place] = places;
    if (place === undefined) throw new Error('No Place.');
    const one = await town.changes.recordCuratorEdit(place.placeId, 'hidden', true, {
      curatorId: 'c',
    });
    await town.changes.recordCuratorEdit(place.placeId, 'hidden', false, { curatorId: 'c' });
    await expect(town.changes.undoChange(one.recordId, { curatorId: 'c' })).rejects.toThrow(
      UndoRefusedError,
    );
  });
});

describe('identifiers, a Curator and a protected Place through later extracts of the map', () => {
  let town: TownBase;
  let idsBefore: ReadonlyMap<string, string>;

  const keyed = (key: string) => seed.places.find((one) => one.key === key);
  const nodeAt = (elements: OsmJsonElement[], key: string) => {
    const place = keyed(key);
    return elements.find(
      (element) => element.type === 'node' && element.tags?.['name'] === place?.names[0]?.name,
    );
  };

  beforeAll(async () => {
    town = await townBase();
    await town.loadFrame();
    await town.gather();
    await town.decide();
    idsBefore = new Map(
      (await town.base.placesOfRegions(regionIds)).map((place) => [localOf(place), place.placeId]),
    );
  }, 180_000);

  afterAll(async () => {
    await town.close();
  });

  it('keeps every identifier when a record is renamed, moved or deleted, and never removes a Place', async () => {
    const tavern = keyed('tavern');
    const variant = await townVariant({
      day: '2026-12-20',
      change: (elements) =>
        elements.flatMap((element) => {
          if (element === nodeAt(elements, 'old-well')) return [];
          if (element === nodeAt(elements, 'tavern')) {
            return [{ ...element, tags: { ...element.tags, name: 'Трактир «Старый мост»' } }];
          }
          if (element === nodeAt(elements, 'fountain') && element.type === 'node') {
            return [{ ...element, lat: element.lat + 0.0001 }];
          }
          return [element];
        }),
    });

    const report = await town.gather(variant);

    expect(report).toMatchObject({ applied: true, created: 0 });
    const after = await town.base.placesOfRegions(regionIds);
    expect(after.map((place) => place.placeId).sort()).toEqual([...idsBefore.values()].sort());
    const tavernNow = after.find(
      (place) => place.placeId === idsBefore.get(tavern?.names[0]?.name ?? ''),
    );
    // A name is no structural attribute: the map that gave it changes it.
    expect(tavernNow?.names.find((name) => name.local)?.name).toBe('Трактир «Старый мост»');
    const gone = await town.database.query<{ record_id: string }>(sql`
      select record_id from places.source_link where gone_since is not null
    `);
    expect(gone.rows.map((row) => row.record_id)).toHaveLength(1);
  });

  it("keeps a Curator's decisions through a run: what the Source says of them is proposed to the Curator", async () => {
    const cafe = keyed('park-cafe');
    const cafeId = idsBefore.get(cafe?.names[0]?.name ?? '') ?? '';
    const before = await town.base.findPlace(cafeId);
    // The Curator set the café's time of a visit (`curator-decisions.json`); the map's rule says another.
    const variant = await townVariant({
      day: '2026-12-21',
      change: (elements) =>
        elements.map((element) =>
          element === nodeAt(elements, 'park-cafe')
            ? { ...element, tags: { ...element.tags, amenity: 'restaurant' } }
            : element,
        ),
    });

    await town.gather(variant);

    const after = await town.base.findPlace(cafeId);
    expect(after?.typicalVisitSeconds).toBe(before?.typicalVisitSeconds);
    expect(after?.curatorSelected).toBe(true);
    const proposed = await town.changes.proposedChanges({ placeId: cafeId });
    expect(proposed.map((one) => one.record.subject)).toContainEqual({
      kind: 'attribute',
      attribute: 'typicalVisitSeconds',
      from: before?.typicalVisitSeconds,
      to: 3600,
    });
  });

  it('never changes the kind or the status of a protected Place without a Curator, and never removes it', async () => {
    const cinema = keyed('cinema');
    const cinemaId = idsBefore.get(cinema?.names[0]?.name ?? '') ?? '';
    const referrers = {
      referredPlaces: (ids: readonly string[]) =>
        Promise.resolve(new Set(ids.filter((id) => id === cinemaId))),
    };
    const variant = await townVariant({
      day: '2026-12-22',
      change: (elements) =>
        elements.map((element) =>
          element === nodeAt(elements, 'cinema')
            ? { ...element, tags: { ...element.tags, amenity: 'theatre', opening_hours: 'off' } }
            : element,
        ),
    });

    await town.gather({ ...variant, referrers });

    const after = await town.base.findPlace(cinemaId);
    expect(after).toMatchObject({ status: 'open', kindId: 'entertainment-by-session' });
    const proposed = (await town.changes.proposedChanges({ placeId: cinemaId })).map(
      (one) => one.record.subject.kind,
    );
    expect(proposed).toContain('closed');
  });

  it('with a Source double failing, changes nothing in the base and leaves the last snapshot in force', async () => {
    const before = await rowsOfBase(town);
    const inForce = await town.database.query<{ source_id: string; snapshot_id: string }>(sql`
      select distinct on (source_id) source_id, snapshot_id
        from places.source_run where state = 'succeeded'
       order by source_id, finished_at desc, run_id desc
    `);

    for (const failing of [
      { day: '2026-12-23', wikidata: 'fails' as const },
      { day: '2026-12-24', mapFails: true },
    ]) {
      const report = await town.gather(await townVariant(failing));
      expect(report.applied).toBe(false);
      expect(report.lines.some((line) => line.state === 'failed')).toBe(true);
    }

    expect(await rowsOfBase(town)).toEqual(before);
    const stillInForce = await town.database.query<{ source_id: string; snapshot_id: string }>(sql`
      select distinct on (source_id) source_id, snapshot_id
        from places.source_run where state = 'succeeded'
       order by source_id, finished_at desc, run_id desc
    `);
    // The map ran on the day Wikidata failed, and its snapshot is that of the run before: the same extract.
    expect(stillInForce.rows.find((row) => row.source_id === 'wikidata')).toEqual(
      inForce.rows.find((row) => row.source_id === 'wikidata'),
    );
  });
});

describe('a base that holds the fixed town loaded from its seed, gathered', () => {
  let town: TownBase;
  let placeIds: Readonly<Record<string, string>>;
  let report: Awaited<ReturnType<TownBase['gather']>>;

  beforeAll(async () => {
    town = await townBase();
    ({ placeIds } = await town.loadSeed());
    report = await town.gather();
  }, 180_000);

  afterAll(async () => {
    await town.close();
  });

  it('adopts every Place of the seed and keeps its identifier: no Place is made twice', async () => {
    expect(report).toMatchObject({ applied: true, created: 0, adopted: seed.places.length });
    const links = await town.database.query<{
      record_id: string;
      place_id: string;
      linked_by: string;
    }>(sql`
      select record_id, place_id::text as place_id, linked_by
        from places.source_link where source_id = 'invented-extracts'
    `);
    expect(links.rows.map((row) => row.place_id).sort()).toEqual(Object.values(placeIds).sort());
    expect(new Set(links.rows.map((row) => row.linked_by))).toEqual(new Set(['adopted']));
  });

  it('changes no value the seed gave: where the map says otherwise the Curator is asked, or the value stays', async () => {
    for (const [key, placeId] of Object.entries(placeIds)) {
      const place = await town.base.findPlace(placeId);
      const loaded = seed.places.find((one) => one.key === key);
      expect({
        key,
        kindId: place?.kindId,
        visit: place?.typicalVisitSeconds,
        status: place?.status,
      }).toEqual({
        key,
        kindId: loaded?.kindId,
        visit: loaded?.typicalVisitSeconds,
        status: loaded?.status,
      });
    }
    // Only a language the seed names no Place in is filled: the old well's English, transliterated.
    const missing = seed.places.reduce((sum, place) => sum + 2 - place.names.length, 0);
    expect(report.changes.applied).toBe(missing);
    const well = await town.base.findPlace(placeIds['old-well'] ?? '');
    expect(well?.names.find((name) => name.locale === 'en')?.origin).toBe('transliterated');
  });
});

describe('a country gathered before its city is loaded', () => {
  let town: TownBase;

  beforeAll(async () => {
    town = await townBase();
  }, 60_000);

  afterAll(async () => {
    await town.close();
  });

  it('puts its Places into the city once the city is there, keeping every identifier', async () => {
    const first = await town.gather();
    expect(first).toMatchObject({ applied: true, created: seed.places.length });
    const before = await town.base.placesOfRegions(regionIds);
    expect(before.every((place) => place.cityId === null)).toBe(true);

    const cityId = await town.loadFrame();
    const again = await town.gather();

    expect(again).toMatchObject({ applied: true, created: 0, linked: 0 });
    const after = await town.base.placesOfCity(cityId);
    expect(after.map((place) => place.placeId).sort()).toEqual(
      before.map((place) => place.placeId).sort(),
    );
    // And the tree is computed within the city.
    expect(after.filter((place) => place.parentTerritoryId !== null).length).toBeGreaterThan(0);
  });
});
