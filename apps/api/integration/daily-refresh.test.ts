import type { CityVersionManifest } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';

import {
  CITY_REFRESH_API,
  type CityRefreshApi,
  type CityRefreshReport,
  PLACE_CHANGES_API,
  type PlaceChangesApi,
  PLACES_API,
  type PlacesApi,
} from '../src/modules/places/index.ts';
import {
  CITY_MAP_CUTTER,
  CITY_NETWORK_BUILDER,
  type CityMapCutter,
  type CityNetworkBuilder,
} from '../src/modules/places/internal/city-build/city-build.api.ts';
import {
  answered,
  ask,
  type FixedTown,
  FIRST_DAY,
  placeThat,
  publishFixedTown,
  routesOf,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * The daily refresh of the fixed town (S1.3-07; ADR-0029, points 2 and 7;
 * ADR-0031, point 9), against the Postgres and the object store of the
 * compose environment, with a fake clock: the town published on its first
 * day, then refreshed on the days after it, as the job `city-refresh` the
 * hourly tick launches once a day refreshes it.
 */
const CURATOR = { curatorId: 'curator-of-the-town' };
/**
 * Nothing refers to a version of the town but its first one, which every
 * file of the integration tests publishes alike: their files, named by their
 * content, are shared in the buckets of the compose environment, so the
 * retention here must not take them from the others.
 */
const FIRST_ONLY = {
  referredVersions: () => Promise.resolve(new Set<string>([fixed.town.manifest.versionId])),
};

let fixed: FixedTown;
let api: RunningPlanning;
let refresh: CityRefreshApi;
let places: PlacesApi;
let changes: PlaceChangesApi;
let cuts: MockInstance<CityMapCutter['cutMap']>;
let builds: MockInstance<CityNetworkBuilder['buildNetwork']>;

/** The refresh of the town at an instant, which must come out as one report. */
async function refreshedAt(instant: string): Promise<CityRefreshReport> {
  const [report] = await refresh.refresh({
    cityId: fixed.town.manifest.cityId,
    now: new Date(instant),
    referrers: FIRST_ONLY,
  });
  if (report === undefined) throw new Error('The town was not refreshed.');
  return report;
}

async function publishedManifest(): Promise<CityVersionManifest> {
  const town = await places.publishedCity(fixed.town.manifest.cityId, 'foot');
  if (town === null) throw new Error('The town has no published version.');
  return town.manifest;
}

/** How many versions of the town were ever built, and how many of them the retention removed. */
async function versionsBuilt(): Promise<{ readonly built: number; readonly removed: number }> {
  const { rows } = await fixed.database.query<{ built: string; removed: string }>(
    'select count(*) as built, count(removed_at) as removed from places.city_version',
  );
  return { built: Number(rows[0]?.built), removed: Number(rows[0]?.removed) };
}

beforeAll(async () => {
  fixed = await publishFixedTown();
  api = await fixed.start();
  refresh = api.app.get<CityRefreshApi>(CITY_REFRESH_API);
  places = api.app.get<PlacesApi>(PLACES_API);
  changes = api.app.get<PlaceChangesApi>(PLACE_CHANGES_API);
  cuts = vi.spyOn(api.app.get<CityMapCutter>(CITY_MAP_CUTTER), 'cutMap');
  builds = vi.spyOn(api.app.get<CityNetworkBuilder>(CITY_NETWORK_BUILDER), 'buildNetwork');
}, 180_000);

afterAll(async () => {
  await fixed.close();
});

describe('the daily refresh of the fixed town', () => {
  it('publishes nothing when nothing changed, on a day when only the horizon moved', async () => {
    const before = await publishedManifest();
    const versions = await versionsBuilt();

    // The next morning, and a month on: the horizon has moved, and beyond the
    // first one the version in force answers by its weekly pattern.
    const nextDay = await refreshedAt('2030-01-08T00:30:00Z');
    const monthOn = await refreshedAt('2030-02-05T00:30:00Z');

    expect(nextDay).toMatchObject({
      outcome: 'unchanged',
      versionId: before.versionId,
      reasons: [],
    });
    expect(monthOn).toMatchObject({
      outcome: 'unchanged',
      versionId: before.versionId,
      reasons: [],
    });
    expect((await publishedManifest()).horizon.firstDay).toBe(FIRST_DAY);
    expect(await versionsBuilt()).toEqual(versions);
    expect(cuts).not.toHaveBeenCalled();
    expect(builds).not.toHaveBeenCalled();
  });

  it('after a change of hours alone, publishes a version with the map, the graph and the matrix of the one it follows, asking the map’s source nothing', async () => {
    const before = await publishedManifest();
    const museum = placeThat(
      fixed.town,
      (place) => place.experience === 'inside' && place.role === 'stop' && place.intervals !== null,
    );
    await changes.recordCuratorEdit(
      museum.placeId,
      'openingHours',
      { openingHours: 'Mo-Su 09:00-21:00', hoursConfidence: 'known' },
      CURATOR,
    );

    const report = await refreshedAt('2030-01-08T00:30:00Z');

    expect(report.outcome).toBe('published');
    expect(report.reasons).toEqual([
      expect.stringMatching(`Place ${museum.placeId} keeps other hours`),
    ]);
    expect([...report.reused].sort()).toEqual(['map', 'network foot']);
    const after = await publishedManifest();
    expect(after.versionId).toBe(report.versionId);
    expect(after.versionId).not.toBe(before.versionId);
    expect(after.networks).toEqual(before.networks);
    expect(after.map).toEqual(before.map);
    expect(after.places.sha256).not.toBe(before.places.sha256);
    expect(cuts).not.toHaveBeenCalled();
    expect(builds).not.toHaveBeenCalled();
  });

  it('drops a Place closed by an applied change from the version of the next daily run, once, and a Route no longer includes it', async () => {
    const asked = routesOf(await answered(await ask(api, townRequest(fixed.town))));
    const stop = asked[0]?.route.stops.find((one) => one.type === 'place');
    if (stop?.type !== 'place') throw new Error('The first Route of the town stops at a Place.');
    const versions = await versionsBuilt();

    const closure = await changes.recordCuratorEdit(
      stop.placeId,
      'status',
      'permanently-closed',
      CURATOR,
    );
    expect(closure.state).toBe('accepted');

    const closed = await refreshedAt('2030-01-09T00:30:00Z');
    const again = await refreshedAt('2030-01-09T09:30:00Z');

    expect(closed.outcome).toBe('published');
    expect(closed.reasons).toContain(`Place ${stop.placeId} is no longer in the version`);
    // The Places changed, so did the graph that joins them to the streets; the map did not.
    expect(closed.reused).toEqual(['map']);
    expect(again).toMatchObject({ outcome: 'unchanged', versionId: closed.versionId });
    // Exactly one version more; the one it follows, which nothing refers to, removed.
    expect(await versionsBuilt()).toEqual({
      built: versions.built + 1,
      removed: versions.removed + 1,
    });
    const town = await places.publishedCity(fixed.town.manifest.cityId, 'foot');
    expect(town?.places.map((place) => place.placeId)).not.toContain(stop.placeId);
    expect(cuts).not.toHaveBeenCalled();

    for (const optionNumber of [0, 1, 2]) {
      const response = await answered(await ask(api, townRequest(fixed.town, { optionNumber })));
      if (response.answer.outcome !== 'options') continue;
      for (const route of response.answer.routes) {
        expect(
          route.route.stops.map((one) => (one.type === 'place' ? one.placeId : null)),
        ).not.toContain(stop.placeId);
      }
    }
  });
});
