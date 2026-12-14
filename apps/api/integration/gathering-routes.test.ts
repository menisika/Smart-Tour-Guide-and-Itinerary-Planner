import type { RouteRequest } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CITY_BUILD_API,
  type CityBuildApi,
  PLACE_CHANGES_API,
  type PlaceChangesApi,
  type PlaceReferrers,
  PLACES_API,
  PLACES_GATHERING_API,
  type PlacesApi,
  type PlacesGatheringApi,
} from '../src/modules/places/index.ts';
import {
  townGatheringFile,
  townRecordings,
  townSeedDir,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { readSeed } from '../src/modules/places/internal/seed/seed-files.ts';
import { ROUTE_PLACE_REFERENCES } from '../src/modules/planning/index.ts';
import {
  answered,
  ask,
  FIRST_DAY,
  type FixedTown,
  publishFixedTown,
  routesOf,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * Gathering over a base that holds the fixed town loaded from its seed keeps
 * every Place's identifier, and a Route planned on the seeded town still
 * resolves and plans the same afterwards (S1.3-04, "Done when"; `PLC-11`,
 * `NFR-2`): the seed's keys are not in the base, so this is matching's work.
 */
const seed = await readSeed(townSeedDir);

describe('a Route of the seeded town, after its base is gathered', () => {
  let fixed: FixedTown;
  let running: RunningPlanning;
  let request: RouteRequest;
  let before: Awaited<ReturnType<typeof answered>>;

  beforeAll(async () => {
    fixed = await publishFixedTown();
    running = await fixed.start();
    request = townRequest(fixed.town);
    before = await answered(await ask(running, request));
  }, 180_000);

  afterAll(async () => {
    await fixed.close();
  });

  it('resolves every Place of the Route, and the gathering adopted them all', async () => {
    const gathering = running.app.get<PlacesGatheringApi>(PLACES_GATHERING_API);
    const report = await gathering.gather({
      gatheringFile: townGatheringFile,
      recordings: townRecordings,
      referrers: running.app.get<PlaceReferrers>(ROUTE_PLACE_REFERENCES),
    });
    expect(report).toMatchObject({ applied: true, created: 0, adopted: seed.places.length });

    const changes = running.app.get<PlaceChangesApi>(PLACE_CHANGES_API);
    for (const offered of routesOf(before)) {
      for (const stop of offered.route.stops) {
        if (stop.type !== 'place') continue;
        expect(await changes.resolvePlaceId(stop.placeId)).toBe(stop.placeId);
      }
    }
  });

  it('plans the same Routes on the version built after the gathering', async () => {
    const cityId = fixed.town.manifest.cityId;
    const built = await running.app
      .get<CityBuildApi>(CITY_BUILD_API)
      .buildCity({ cityId, firstDay: FIRST_DAY, now: new Date(`${FIRST_DAY}T08:00:00Z`) });
    // The town's streets now come from the extract its map Source keeps: another input, another version.
    expect(built.manifest.versionId).not.toBe(fixed.town.manifest.versionId);
    const published = await running.app.get<PlacesApi>(PLACES_API).publishedCityVersion(cityId);
    expect(published?.versionId).toBe(built.manifest.versionId);

    const after = await answered(await ask(running, request));

    // The Routes as the planner returned them: their stops, times, legs and reasons.
    expect(routesOf(after).map((offered) => offered.route)).toEqual(
      routesOf(before).map((offered) => offered.route),
    );
    expect(routesOf(before).length).toBeGreaterThan(0);
  });
});
