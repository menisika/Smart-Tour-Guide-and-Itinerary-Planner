import type {
  ConsoleCheckRuns,
  ConsoleCheckStartAnswer,
  ConsoleDoubtfulAnswer,
  ConsoleFreshnessCheck,
  ConsoleFreshnessChecks,
  ConsoleSources,
  LocalizedName,
} from '@promenade/contracts';
import {
  consoleChangeCheckEndpoint,
  consoleCheckRunsEndpoint,
  consoleDecideDoubtfulEndpoint,
  consoleFreshnessChecksEndpoint,
  consoleSourcesEndpoint,
  consoleStartCheckEndpoint,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { townGatheringFile } from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { gatheringFiles } from '../src/modules/places/internal/gathering/gathering-files.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { type ConsoleTown, consoleTown } from './console-town.ts';

/**
 * The Sources tab of the console (S1.3-08; Done when 5 and the lane's line),
 * through the console's API over the fixed town gathered as `job fixed-city`
 * gathers it — its doubtful pair in the old town queued for the Curator. The
 * jobs the API launches are recorded, not started. Every action writes one
 * entry of the audit log; a refusal writes none. The town is data: its Sources
 * and the names of its regions are read from its files, never written here.
 */
const gathering = (await gatheringFiles.read(townGatheringFile)).file;
const byLocale = (names: readonly LocalizedName[]) =>
  [...names].sort((a, b) => a.locale.localeCompare(b.locale));

let at: ConsoleTown;
const executor = new RecordingJobExecutor();

beforeAll(async () => {
  at = await consoleTown({ executor });
}, 240_000);

afterAll(async () => {
  await at.close();
});

/** Every entry of the audit log about a thing. */
const entries = async (type: string, id: string) =>
  (
    await at.observer.query<{ action: string; actor_person_id: string; changes: unknown }>(
      `select action, actor_person_id, changes from identity.audit_entry
        where entity_type = $1 and entity_id = $2 order by audit_id`,
      [type, id],
    )
  ).rows;

const allEntries = async () =>
  Number(
    (
      await at.observer.query<{ count: string }>(
        'select count(*) as count from identity.audit_entry',
      )
    ).rows[0]?.count,
  );

async function sources(): Promise<ConsoleSources> {
  const answer = await at.ask(consoleSourcesEndpoint, { params: { cityId: at.cityId } });
  expect(answer.status).toBe(200);
  return answer.body as ConsoleSources;
}

async function checks(): Promise<ConsoleFreshnessChecks> {
  const answer = await at.ask(consoleFreshnessChecksEndpoint);
  expect(answer.status).toBe(200);
  return answer.body as ConsoleFreshnessChecks;
}

describe('the Sources tab of the console (S1.3-08)', () => {
  it('names each Source of the town with its role, its licence and its last run, and counts its Places by country, region and city with their names in both languages', async () => {
    const tab = await sources();

    const map = tab.sources.find((source) => source.role === 'map');
    const wikidata = tab.sources.find((source) => source.role === 'wikidata');
    expect(map).toMatchObject({
      sourceId: gathering.extract.sourceId,
      checkId: 'map',
      scope: 'country',
      matching: { kind: 'base' },
      lastRun: { state: 'succeeded' },
    });
    expect(map?.licence).not.toBeNull();
    expect(map?.lastRun?.records).toBeGreaterThan(0);
    expect(wikidata).toMatchObject({
      sourceId: gathering.wikidata.sourceId,
      checkId: 'wikidata',
      matching: { kind: 'share' },
      lastRun: { state: 'succeeded' },
    });
    expect(wikidata?.matching.kind === 'share' && wikidata.matching.perMille).toBeGreaterThan(0);
    // The town's popularity is composed again from the Sources recorded beside its seed.
    expect(tab.sources.filter((source) => source.role === 'popularity').length).toBeGreaterThan(0);

    const [country, region] = gathering.regions;
    expect(tab.coverage.country?.id).toBe(country?.regionId);
    expect(tab.coverage.country?.names).toEqual(byLocale(country?.names ?? []));
    expect(tab.coverage.region?.id).toBe(region?.regionId);
    expect(tab.coverage.region?.names).toEqual(byLocale(region?.names ?? []));
    for (const line of [tab.coverage.country, tab.coverage.region]) {
      expect(line?.names.map((name) => name.locale)).toEqual(['en', 'ru']);
    }
    expect(tab.coverage.city.places).toBeGreaterThan(0);
    expect(tab.coverage.country?.places).toBeGreaterThanOrEqual(tab.coverage.city.places);
    // The Places its Curator decided are reviewed; the others are counted as exactly that.
    expect(tab.coverage.city.unreviewed).toBeGreaterThan(0);
    expect(tab.coverage.city.unreviewed).toBeLessThan(tab.coverage.city.places);

    expect(tab.doubtful.pairs).toHaveLength(1);
    const [pair] = tab.doubtful.pairs;
    expect(pair).toMatchObject({ sourceRole: 'wikidata', score: 560 });
    // The two records stand on a map: the record where its Source puts it, beside the Place.
    expect(pair?.record.location).not.toBeNull();
    expect(pair?.distanceMeters).toBeGreaterThan(0);
  });

  it('refuses the Sources to a Moderator and a Guest, and does not know a city it does not hold', async () => {
    expect(
      (await at.ask(consoleSourcesEndpoint, { params: { cityId: at.cityId } }, at.moderator.token))
        .status,
    ).toBe(403);
    expect(
      (await at.ask(consoleSourcesEndpoint, { params: { cityId: at.cityId } }, at.guest.token))
        .status,
    ).toBe(403);
    expect(
      (await at.ask(consoleSourcesEndpoint, { params: { cityId: 'city-nowhere' } })).body,
    ).toMatchObject({ error: { code: 'console.city-unknown' } });
  });

  it('decides the doubtful match as one Place, links the record to it, and writes one entry; the pair is then gone', async () => {
    const [pair] = (await sources()).doubtful.pairs;
    if (pair === undefined) throw new Error('The town queues one doubtful pair.');
    const total = await allEntries();
    const body = {
      sourceId: pair.sourceId,
      recordId: pair.recordId,
      placeId: pair.place.placeId,
      decision: 'same',
    };

    const unknown = await at.ask(consoleDecideDoubtfulEndpoint, {
      body: { ...body, placeId: '999999999' },
    });
    expect(unknown.body).toMatchObject({ error: { code: 'console.place-unknown' } });
    const refused = await at.ask(consoleDecideDoubtfulEndpoint, { body }, at.moderator.token);
    expect(refused.status).toBe(403);
    expect(await allEntries()).toBe(total);

    const decided = await at.ask(consoleDecideDoubtfulEndpoint, { body });
    expect(decided.status).toBe(200);
    expect(decided.body as ConsoleDoubtfulAnswer).toEqual({ decided: true });

    const linked = await at.observer.query<{ place_id: string; linked_by: string }>(
      `select place_id::text as place_id, linked_by from places.source_link
        where source_id = $1 and record_id = $2`,
      [pair.sourceId, pair.recordId],
    );
    expect(linked.rows).toEqual([{ place_id: pair.place.placeId, linked_by: 'curator' }]);
    const written = await entries('doubtful-match', `${pair.sourceId}:${pair.recordId}`);
    expect(written).toEqual([
      {
        action: 'match.same',
        actor_person_id: at.curator.personId,
        changes: { place: { before: null, after: pair.place.placeId } },
      },
    ]);

    // Decided once: a second answer finds no open pair, and writes nothing.
    const again = await at.ask(consoleDecideDoubtfulEndpoint, { body });
    expect(again.body as ConsoleDoubtfulAnswer).toEqual({ decided: false });
    expect(await allEntries()).toBe(total + 1);
    const after = await sources();
    expect(after.doubtful.pairs).toEqual([]);
    expect(after.doubtful.decided).toBe(1);
  });

  it('switches a Freshness Check off and on, each with one entry, and says it is off while it is', async () => {
    const off = await at.ask(consoleChangeCheckEndpoint, {
      params: { checkId: 'map' },
      body: { enabled: false },
    });
    expect(off.status).toBe(200);
    expect(off.body as ConsoleFreshnessCheck).toMatchObject({
      checkId: 'map',
      enabled: false,
      found: { kind: 'off' },
    });
    expect((await checks()).checks.find((check) => check.checkId === 'map')?.enabled).toBe(false);

    const on = await at.ask(consoleChangeCheckEndpoint, {
      params: { checkId: 'map' },
      body: { enabled: true },
    });
    expect(on.body as ConsoleFreshnessCheck).toMatchObject({ checkId: 'map', enabled: true });
    expect((await entries('freshness-check', 'map')).map((entry) => entry.action)).toEqual([
      'check.switch-off',
      'check.switch-on',
    ]);
    expect((await entries('freshness-check', 'map'))[0]?.changes).toEqual({
      enabled: { before: true, after: false },
    });
  });

  it('changes how often a check runs: one interval after its last launch, or sooner for one never launched', async () => {
    const before = (await checks()).checks.find((check) => check.checkId === 'wikidata');
    if (before === undefined) throw new Error('The table holds the check of Wikidata.');
    expect(before.lastRunAt).toBeNull();

    // Never launched: its next run stays as it was, since that is sooner than a month from now.
    const monthly = await at.ask(consoleChangeCheckEndpoint, {
      params: { checkId: 'wikidata' },
      body: { everyDays: 30 },
    });
    expect(monthly.body as ConsoleFreshnessCheck).toMatchObject({
      everyDays: 30,
      nextRunAt: before.nextRunAt,
    });

    // Launched: the next run is one new interval after the last launch.
    await at.observer.query(
      `update places.freshness_check set last_launched_at = '2030-01-07T10:05:00Z'
        where check_id = 'popularity'`,
    );
    const quarterly = await at.ask(consoleChangeCheckEndpoint, {
      params: { checkId: 'popularity' },
      body: { everyDays: 91 },
    });
    expect(quarterly.body as ConsoleFreshnessCheck).toMatchObject({
      everyDays: 91,
      nextRunAt: '2030-04-08T10:05:00.000Z',
    });

    expect(await entries('freshness-check', 'wikidata')).toEqual([
      {
        action: 'check.interval',
        actor_person_id: at.curator.personId,
        changes: {
          everyDays: { before: before.everyDays, after: 30 },
          nextRunAt: { before: before.nextRunAt, after: before.nextRunAt },
        },
      },
    ]);
    expect((await entries('freshness-check', 'popularity')).map((entry) => entry.action)).toEqual([
      'check.interval',
    ]);
  });

  it('refuses a check the table does not hold, and an interval out of range, writing nothing', async () => {
    const total = await allEntries();
    expect(
      (
        await at.ask(consoleChangeCheckEndpoint, {
          params: { checkId: 'nowhere' },
          body: { enabled: false },
        })
      ).body,
    ).toMatchObject({ error: { code: 'console.check-unknown' } });
    expect(
      (
        await at.ask(consoleChangeCheckEndpoint, {
          params: { checkId: 'map' },
          body: { everyDays: 400 },
        })
      ).status,
    ).toBe(400);
    expect(
      (await at.ask(consoleStartCheckEndpoint, { params: { checkId: 'nowhere' }, body: {} })).body,
    ).toMatchObject({ error: { code: 'console.check-unknown' } });
    expect(
      (await at.ask(consoleCheckRunsEndpoint, { params: { checkId: 'nowhere' } })).body,
    ).toMatchObject({ error: { code: 'console.check-unknown' } });
    expect(await allEntries()).toBe(total);
  });

  it('starts a check by hand through the launcher, once a minute, with one entry for each start', async () => {
    const started = await at.ask(consoleStartCheckEndpoint, {
      params: { checkId: 'map' },
      body: {},
    });
    expect(started.status).toBe(202);
    const answer = started.body as ConsoleCheckStartAnswer;
    expect(answer).toMatchObject({ checkId: 'map', launch: { launched: true } });
    expect(executor.started).toEqual([
      {
        launchId: answer.launch.launchId,
        target: { kind: 'job', name: 'freshness-check', args: ['map'] },
      },
    ]);

    const again = await at.ask(consoleStartCheckEndpoint, { params: { checkId: 'map' }, body: {} });
    expect((again.body as ConsoleCheckStartAnswer).launch).toEqual({
      launchId: answer.launch.launchId,
      launched: false,
    });
    expect(executor.started).toHaveLength(1);
    expect(
      (await entries('freshness-check', 'map')).filter((entry) => entry.action === 'check.start'),
    ).toEqual([
      {
        action: 'check.start',
        actor_person_id: at.curator.personId,
        changes: { launch: { before: null, after: answer.launch.launchId } },
      },
      {
        action: 'check.start',
        actor_person_id: at.curator.personId,
        changes: { launch: { before: null, after: answer.launch.launchId } },
      },
    ]);
  });

  it('shows the runs of the map check: what each read, proposed and applied', async () => {
    const answer = await at.ask(consoleCheckRunsEndpoint, { params: { checkId: 'map' } });
    expect(answer.status).toBe(200);
    const { runs } = answer.body as ConsoleCheckRuns;
    // The town was gathered once, as `job fixed-city` gathers it: that run made its Places.
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ outcome: 'succeeded', proposed: 0 });
    expect(runs[0]?.read).toBeGreaterThan(0);
    expect(runs[0]?.applied).toBeGreaterThan(0);
  });
});
