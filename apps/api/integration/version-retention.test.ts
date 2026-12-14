import { randomUUID } from 'node:crypto';

import { type CityBlob, cityVersionManifestSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CITY_BUILD_API,
  CITY_REFRESH_API,
  type CityBuildApi,
  type CityRefreshApi,
  type CityRefreshReport,
  type CityVersionReferrers,
  PLACES_API,
  type PlacesApi,
} from '../src/modules/places/index.ts';
import { ROUTE_VERSION_REFERENCES } from '../src/modules/planning/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../src/ports/object-store/index.ts';
import { type FixedTown, publishFixedTown, type RunningPlanning } from './planning-fixed-town.ts';

/**
 * The retention of the versions of a city (S1.3-07), against the Postgres and
 * the object store of the compose environment: seven versions of the fixed
 * town, built on seven days, each named by one of the things that keep a
 * version — a saved Route version, a copy, an edit kept for a device, the
 * stored request of a Route Page — or by nothing, or by a Route only offered;
 * the last one published. The rows of the planning module are written here
 * as the module writes them, with only what names a version filled in.
 */
let fixed: FixedTown;
let api: RunningPlanning;
let versions: string[];
let report: CityRefreshReport;
const DAYS = [
  '2030-01-07',
  '2030-01-08',
  '2030-01-09',
  '2030-01-10',
  '2030-01-11',
  '2030-01-12',
  '2030-01-13',
];

const cityId = () => fixed.town.manifest.cityId;

/** A Route request of the planning module, planned on a version. */
async function requestOn(versionId: string): Promise<string> {
  const requestId = randomUUID();
  await fixed.database.query(
    `insert into planning.route_request
       (request_id, city_id, city_version_id, score_versions, planner_config_id, request, settings,
        start_at, outcome)
     values ($1, $2, $3, '[]', 'planner-2', '{}', '{}', 0, 'options')`,
    [requestId, cityId(), versionId],
  );
  return requestId;
}

/** A version of a Route of a person: what it names of the city, and the request it was planned from. */
async function routeVersion(options: {
  readonly requestId: string;
  readonly versionId: string | null;
}): Promise<void> {
  const person = `person-${randomUUID()}`;
  const routeId = randomUUID();
  await fixed.database.query(
    `insert into planning.route (person_id, route_id, saved_at) values ($1, $2, 0)`,
    [person, routeId],
  );
  const named =
    options.versionId === null
      ? {}
      : { versions: { cityVersion: { cityId: cityId(), versionId: options.versionId } } };
  await fixed.database.query(
    `insert into planning.route_version
       (person_id, version_id, route_id, created_at, request_id, summary, version)
     values ($1, $2, $3, 0, $4, '{}', $5)`,
    [person, randomUUID(), routeId, options.requestId, JSON.stringify(named)],
  );
}

/** Every file a version names. */
function blobsOf(manifest: unknown): CityBlob[] {
  const parsed = cityVersionManifestSchema.parse(manifest);
  return [
    parsed.places,
    parsed.map.archive,
    ...parsed.networks.flatMap((network) => [network.graph, network.nodes, network.matrix]),
  ];
}

async function manifestOf(versionId: string): Promise<unknown> {
  const { rows } = await fixed.database.query<{ manifest: unknown }>(
    'select manifest from places.city_version where version_id = $1',
    [versionId],
  );
  return rows[0]?.manifest;
}

beforeAll(async () => {
  fixed = await publishFixedTown();
  api = await fixed.start();
  const build = api.app.get<CityBuildApi>(CITY_BUILD_API);
  versions = [];
  for (const day of DAYS) {
    const built = await build.buildCity({
      cityId: cityId(),
      firstDay: day,
      now: new Date(`${day}T08:00:00Z`),
    });
    versions.push(built.manifest.versionId);
  }
  const [saved, copied, edit, paged, offered] = versions;
  if (
    saved === undefined ||
    copied === undefined ||
    edit === undefined ||
    paged === undefined ||
    offered === undefined
  ) {
    throw new Error('Seven versions.');
  }

  // A saved Route version names the version it was planned on.
  await routeVersion({ requestId: await requestOn(saved), versionId: saved });
  // A copy is a version of its own, under a request of its own.
  await routeVersion({ requestId: await requestOn(copied), versionId: copied });
  // An edit the server computed and keeps for a device names the version in what it computed with.
  await fixed.database.query(
    `insert into planning.route_edit (edit_id, base_version_id, base_route, edit, edited)
     values ($1, $2, '{}', '{}', $3)`,
    [
      randomUUID(),
      randomUUID(),
      JSON.stringify({
        travel: { problem: { versions: { cityVersion: { cityId: cityId(), versionId: edit } } } },
      }),
    ],
  );
  // A Route Page shows a version whose stored request names the version: the request alone keeps it.
  await routeVersion({ requestId: await requestOn(paged), versionId: null });
  // A Route only offered keeps nothing.
  await requestOn(offered);

  const [refreshed] = await api.app.get<CityRefreshApi>(CITY_REFRESH_API).refresh({
    cityId: cityId(),
    now: new Date(`${DAYS.at(-1) ?? ''}T09:00:00Z`),
    referrers: api.app.get<CityVersionReferrers>(ROUTE_VERSION_REFERENCES),
  });
  if (refreshed === undefined) throw new Error('The town was not refreshed.');
  report = refreshed;
}, 240_000);

afterAll(async () => {
  await fixed.close();
});

describe('the retention of the versions of a city', () => {
  it('keeps every version a saved Route version, a copy, an edit kept or the stored request of a Route Page names, and the published one', async () => {
    const [, saved, copied, edit, paged, offered, nothing, published] = [undefined, ...versions];
    expect(report.outcome).toBe('unchanged');
    expect(report.versionId).toBe(published);
    // The first version, which the town was published with, is named by nothing either.
    expect(report.removedVersions).toEqual(
      [fixed.town.manifest.versionId, offered, nothing].filter((one) => one !== saved).sort(),
    );
    const places = api.app.get<PlacesApi>(PLACES_API);
    for (const kept of [saved, copied, edit, paged, published]) {
      expect(await places.cityVersion(cityId(), kept ?? '', 'foot'), kept).not.toBeNull();
    }
    for (const removed of [offered, nothing]) {
      expect(await places.cityVersion(cityId(), removed ?? '', 'foot'), removed).toBeNull();
    }
  });

  it('removes a file only when no kept version lists it, and keeps the row of a version it removed', async () => {
    const [, , , , , offered, nothing, published] = [undefined, ...versions];
    const files = api.app.get<ObjectStore>(OBJECT_STORE);
    // One query after another: the second connection is one client.
    const keptManifests: unknown[] = [];
    for (const one of [published, ...versions.slice(0, 4)]) {
      keptManifests.push(await manifestOf(one ?? ''));
    }
    const keptBlobs = new Set(
      keptManifests.flatMap(blobsOf).map((blob) => `${blob.bucket} ${blob.key}`),
    );
    for (const removed of [offered, nothing]) {
      const manifest = await manifestOf(removed ?? '');
      expect(manifest, 'the row stays').toBeDefined();
      for (const blob of blobsOf(manifest)) {
        const there = await files.head({ bucket: blob.bucket, key: blob.key });
        expect(there !== null, blob.key).toBe(keptBlobs.has(`${blob.bucket} ${blob.key}`));
      }
    }
    // A version of a day of its own has Places of its own, which left; its map is every version's.
    expect(report.removedBlobs).toBeGreaterThan(0);
  });
});
