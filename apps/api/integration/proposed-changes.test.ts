import {
  type ChangeGroup,
  type ChangeRecord,
  consoleAcceptChangeEndpoint,
  consoleAcceptGroupEndpoint,
  consoleChangeEndpoint,
  consoleChangesEndpoint,
  consoleChangeSchema,
  consoleChangesSchema,
  type ConsoleChanges,
  consoleDecisionAnswerSchema,
  consoleEditAcceptChangeEndpoint,
  consoleEditsEndpoint,
  consoleRejectChangeEndpoint,
  type QueueChange,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Place,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../src/modules/places/index.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { consoleTown, type ConsoleTown } from './console-town.ts';
import { NO_REFERRERS, townVariant } from './gathered-town.ts';

/**
 * The queue of Proposed Changes through the console's API (S1.3-08; `PLC-13`,
 * `CUR-12`; ADR-0031, point 13): the fixed town gathered as `job fixed-city`
 * gathers it, a Curator's own hours on three Places of the old town — the
 * area opened to a Curator —, then the map Freshness Check reading a later
 * extract in which those three keep other hours and two Places closed. The
 * queue holds a group of closures and a group of hours of low risk; the
 * Curator accepts, rejects, edits and accepts, and accepts a group at once,
 * each with the change records expected and one entry of the audit log.
 */
let at: ConsoleTown;
let bakery: Place;
let tavern: Place;
let market: Place;
let teaRoom: Place;
let fountain: Place;

const CURATOR_HOURS = { openingHours: 'Mo-Sa 10:00-16:00', hoursConfidence: 'known' } as const;
const MAP_HOURS = 'Mo-Su 07:00-22:00';

/** The later extract: three Places with other hours, two closed for a time. */
function laterExtract(names: ReadonlyMap<string, 'hours' | 'closed'>) {
  return (elements: OsmJsonElement[]): OsmJsonElement[] =>
    elements.map((element) => {
      const tags = element.tags;
      const change = tags?.['name'] === undefined ? undefined : names.get(tags['name']);
      if (tags === undefined || change === undefined) return element;
      if (change === 'hours') return { ...element, tags: { ...tags, opening_hours: MAP_HOURS } };
      const { amenity, ...rest } = tags;
      return { ...element, tags: { ...rest, 'disused:amenity': amenity ?? 'yes' } };
    });
}

async function changes(query: Record<string, string> = {}): Promise<ConsoleChanges> {
  const answer = await at.ask(consoleChangesEndpoint, { params: { cityId: at.cityId }, query });
  expect(answer.status).toBe(200);
  return consoleChangesSchema.parse(answer.body);
}

/** The group of a sort that the map's run wrote: the town's first gathering left others. */
function groupOf(page: ConsoleChanges, sort: ChangeGroup['sort']): ChangeGroup {
  const found = page.groups.find((group) => group.sort === sort && group.run?.checkId === 'map');
  if (found === undefined) throw new Error(`No group of ${sort} of the map in the queue.`);
  return found;
}

function changeOf(group: ChangeGroup, place: Place): QueueChange {
  const found = group.places.find((one) => one.place.placeId === place.placeId)?.changes[0];
  if (found === undefined) throw new Error(`No change of ${place.placeId} in ${group.groupId}.`);
  return found;
}

const localOf = (place: Place) => place.names.find((name) => name.local)?.name ?? '';

async function recordsOf(place: Place): Promise<readonly ChangeRecord[]> {
  return (await at.changes.history(place.placeId))?.records ?? [];
}

const entriesOf = (type: 'place' | 'change-group', id: string) => at.audit.entriesAbout(type, id);

beforeAll(async () => {
  at = await consoleTown();
  bakery = await at.place('bakery');
  tavern = await at.place('tavern');
  market = await at.place('covered-market');
  teaRoom = await at.place('tea-room');
  fountain = await at.place('fountain');
  // The Curator's own hours on three Places: what a Source says of them later is the Curator's.
  for (const place of [bakery, tavern, market]) {
    const edited = await at.ask(consoleEditsEndpoint, {
      params: { placeId: place.placeId },
      body: { edits: [{ attribute: 'openingHours', value: CURATOR_HOURS }], note: null },
    });
    expect(edited.status).toBe(200);
  }
  const variant = await townVariant({
    day: '2026-12-21',
    change: laterExtract(
      new Map([
        [localOf(bakery), 'hours'],
        [localOf(tavern), 'hours'],
        [localOf(market), 'hours'],
        [localOf(teaRoom), 'closed'],
        [localOf(fountain), 'closed'],
      ]),
    ),
  });
  const report = await at.app
    .get<PlacesGatheringApi>(PLACES_GATHERING_API, { strict: false })
    .gather({
      gatheringFile: variant.gatheringFile,
      recordings: variant.recordings,
      referrers: NO_REFERRERS,
      read: 'map',
    });
  expect(report.heldRun ?? null).toBeNull();
}, 300_000);

afterAll(async () => {
  await at.close();
});

describe('the queue of the city, grouped and ordered (ADR-0031, point 13)', () => {
  it('groups the closures and the hours of the run, the closures first and the hours of low risk', async () => {
    const page = await changes();
    const closures = groupOf(page, 'closure');
    const hours = groupOf(page, 'hours');
    expect(page.groups.indexOf(closures)).toBeLessThan(page.groups.indexOf(hours));
    expect(closures.lowRisk).toBe(false);
    expect(hours.lowRisk).toBe(true);
    expect(closures.run?.checkId).toBe('map');
    expect(hours.places.map((one) => one.place.placeId).sort()).toEqual(
      [bakery, tavern, market].map((place) => place.placeId).sort(),
    );
    expect(closures.places.map((one) => one.place.placeId).sort()).toEqual(
      [teaRoom, fountain].map((place) => place.placeId).sort(),
    );
    // Each beside the value the Place holds now, and why it waits.
    expect(changeOf(hours, bakery)).toMatchObject({
      current: CURATOR_HOURS,
      waiting: 'set-by-curator',
    });
    expect(changeOf(hours, bakery).licence).not.toBeNull();
    expect(changeOf(closures, teaRoom).current).toBe('open');
    expect(page.figures.waiting).toBeGreaterThanOrEqual(5);
  });

  it('filters by origin and kind of Place, and reads one change with its evidence', async () => {
    expect((await changes({ origin: 'correction' })).groups).toEqual([]);
    const venues = await changes({ kind: 'venue' });
    expect(
      venues.groups.flatMap((group) => group.places.map((one) => one.place.kindId)),
    ).not.toContain('sight');
    const page = await changes();
    const { record } = changeOf(groupOf(page, 'hours'), tavern);
    const answer = await at.ask(consoleChangeEndpoint, { params: { recordId: record.recordId } });
    expect(answer.status).toBe(200);
    const one = consoleChangeSchema.parse(answer.body);
    expect(one).toMatchObject({
      change: { sort: 'hours', waiting: 'set-by-curator', current: CURATOR_HOURS },
      place: { placeId: tavern.placeId },
      undo: null,
    });
  });
});

describe("the Curator's answers through the console, each with its records and one entry", () => {
  let page: ConsoleChanges;

  beforeAll(async () => {
    page = await changes();
  });

  it('accepts a closure: the record accepted, the Place closed, one entry', async () => {
    const proposal = changeOf(groupOf(page, 'closure'), teaRoom).record;
    const before = (await entriesOf('place', teaRoom.placeId)).length;
    const answer = await at.ask(consoleAcceptChangeEndpoint, {
      params: { recordId: proposal.recordId },
      body: {},
    });
    expect(answer.status).toBe(200);
    const { records } = consoleDecisionAnswerSchema.parse(answer.body);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      recordId: proposal.recordId,
      state: 'accepted',
      decidedBy: at.curator.personId,
      subject: { kind: 'closed', to: 'temporarily-closed' },
    });
    expect((await at.place('tea-room')).status).toBe('temporarily-closed');
    const entries = (await entriesOf('place', teaRoom.placeId)).slice(before);
    expect(entries.map((entry) => entry.action)).toEqual(['change.accept']);
  });

  it('rejects a closure: the record rejected, the Place as it was, one entry', async () => {
    const proposal = changeOf(groupOf(page, 'closure'), fountain).record;
    const before = (await entriesOf('place', fountain.placeId)).length;
    const answer = await at.ask(consoleRejectChangeEndpoint, {
      params: { recordId: proposal.recordId },
      body: {},
    });
    expect(answer.status).toBe(200);
    expect(consoleDecisionAnswerSchema.parse(answer.body).records[0]).toMatchObject({
      recordId: proposal.recordId,
      state: 'rejected',
    });
    expect((await at.place('fountain')).status).toBe('open');
    expect(
      (await entriesOf('place', fountain.placeId)).slice(before).map((entry) => entry.action),
    ).toEqual(['change.reject']);
  });

  it("edits and accepts hours: the Curator's record accepted, the proposal rejected for it, one entry", async () => {
    const proposal = changeOf(groupOf(page, 'hours'), bakery).record;
    const before = (await entriesOf('place', bakery.placeId)).length;
    const mine = { openingHours: 'Mo-Su 08:00-20:00', hoursConfidence: 'known' };
    const answer = await at.ask(consoleEditAcceptChangeEndpoint, {
      params: { recordId: proposal.recordId },
      body: { value: mine },
    });
    expect(answer.status).toBe(200);
    const [edited] = consoleDecisionAnswerSchema.parse(answer.body).records;
    expect(edited).toMatchObject({
      state: 'accepted',
      origin: { kind: 'curator', curatorId: at.curator.personId },
      subject: { kind: 'attribute', attribute: 'openingHours', to: mine },
    });
    const history = await recordsOf(bakery);
    expect(history.find((record) => record.recordId === proposal.recordId)).toMatchObject({
      state: 'rejected',
      supersededBy: edited?.recordId,
    });
    const now = await at.place('bakery');
    expect(now.accessRules?.openingHours).toBe('Mo-Su 08:00-20:00');
    expect(
      (await entriesOf('place', bakery.placeId)).slice(before).map((entry) => entry.action),
    ).toEqual(['change.edit-accept']);
  });

  it('refuses a value that does not fit, and writes no entry', async () => {
    const proposal = changeOf(groupOf(page, 'hours'), tavern).record;
    const before = (await entriesOf('place', tavern.placeId)).length;
    const answer = await at.ask(consoleEditAcceptChangeEndpoint, {
      params: { recordId: proposal.recordId },
      body: { value: 'open' },
    });
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({ error: { code: 'console.edit-refused' } });
    expect(await entriesOf('place', tavern.placeId)).toHaveLength(before);
  });

  it('refuses a group that mixes sorts, and one that names a decided record; no entry', async () => {
    const hours = groupOf(await changes(), 'hours');
    const closure = changeOf(groupOf(page, 'closure'), teaRoom).record;
    const decided = await at.ask(consoleAcceptChangeEndpoint, {
      params: { recordId: closure.recordId },
      body: {},
    });
    expect(decided.status).toBe(409);
    expect(decided.body).toMatchObject({ error: { code: 'console.change-decided' } });
    const mixed = await at.ask(consoleAcceptGroupEndpoint, {
      body: {
        groupId: hours.groupId,
        recordIds: [
          ...hours.places.map((one) => one.changes[0]?.record.recordId ?? ''),
          closure.recordId,
        ],
      },
    });
    expect(mixed.status).toBe(409);
    expect(mixed.body).toMatchObject({ error: { code: 'console.group-refused' } });
    expect(await entriesOf('change-group', hours.groupId)).toEqual([]);
  });

  it('accepts the rest of the low-risk group at once: each record accepted, one entry for the group', async () => {
    const hours = groupOf(await changes(), 'hours');
    expect(hours.places.map((one) => one.place.placeId).sort()).toEqual(
      [tavern, market].map((place) => place.placeId).sort(),
    );
    const recordIds = hours.places.flatMap((one) =>
      one.changes.map((change) => change.record.recordId),
    );
    const answer = await at.ask(consoleAcceptGroupEndpoint, {
      body: { groupId: hours.groupId, recordIds },
    });
    expect(answer.status).toBe(200);
    const { records } = consoleDecisionAnswerSchema.parse(answer.body);
    expect(records.map((record) => record.recordId).sort()).toEqual([...recordIds].sort());
    expect(records.every((record) => record.state === 'accepted')).toBe(true);
    for (const key of ['tavern', 'covered-market']) {
      expect((await at.place(key)).accessRules?.openingHours).toBe(MAP_HOURS);
    }
    const entries = await entriesOf('change-group', hours.groupId);
    expect(entries.map((entry) => entry.action)).toEqual(['change.accept-group']);
    expect(Object.keys(entries[0]?.changes ?? {}).sort()).toEqual(
      [`${market.placeId}:openingHours`, `${tavern.placeId}:openingHours`].sort(),
    );
    // Nothing of the run waits any more.
    expect(
      (await changes()).groups.filter(
        (group) => group.sort === 'hours' && group.run?.checkId === 'map',
      ),
    ).toEqual([]);
  });
});
