import { currentRouteVersion, type RouteVersion } from '@promenade/contracts';
import { expect, it } from 'vitest';

import type { RouteCollection } from '../collection-type';

/** The page and the version a copy in these tests was taken from. */
export const COPIED_FROM = {
  pageId: '6a0c3e2b-8f1d-4a57-9c3e-2b1d0f8e7a65',
  sourceVersionId: '3f9e2d1c-0b8a-4c7d-9e6f-5a4b3c2d1e0f',
} as const;

/** What a test of saved Routes needs to make versions: `sampleRouteVersions` of `@promenade/contracts/testing`, handed in because only a test file may import it. */
export type SampleVersions = (seed: number, count: number) => RouteVersion[];

export interface Routes {
  /** A version of a new Route: the same seed gives the same one on every machine. */
  readonly newRoute: (seed: number, createdAt?: number) => RouteVersion;
  /** A version made from `parent`, as a second device or an edit would. */
  readonly childOf: (parent: RouteVersion, seed: number, createdAt: number) => RouteVersion;
}

export function routesFrom(sample: SampleVersions): Routes {
  const newRoute = (seed: number, createdAt = 1_700_000_000): RouteVersion => {
    const [version] = sample(seed, 1);
    if (version === undefined) throw new Error('no version sampled');
    return { ...version, parentVersionId: null, createdAt };
  };
  return {
    newRoute,
    childOf: (parent, seed, createdAt) => ({
      ...newRoute(seed, createdAt),
      routeId: parent.routeId,
      parentVersionId: parent.versionId,
    }),
  };
}

/**
 * What every place that keeps saved Routes does the same, whether it is the
 * database of a phone or the storage of a browser. `make` gives a fresh
 * collection, and a way to start a second one over the same place, as the
 * application does when it is opened again.
 */
export function collectionBehaves(
  { newRoute, childOf }: Routes,
  make: () => Promise<{ collection: RouteCollection; reopen: () => Promise<RouteCollection> }>,
): void {
  it('keeps a saved Route, so that it is in the collection and opens', async () => {
    const { collection } = await make();
    const version = newRoute(1);
    await collection.save(version);

    const { routes } = await collection.collection();
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({
      routeId: version.routeId,
      name: null,
      savedAt: version.createdAt,
      currentVersion: { versionId: version.versionId, placeCount: expect.any(Number) as number },
    });
    expect(await collection.open(version.routeId)).toEqual(version);
  });

  it('keeps a copy of a shared Route as a Route of its own, once however often it is taken', async () => {
    const { collection } = await make();
    const version = newRoute(6);
    const from = { pageId: COPIED_FROM.pageId, sourceVersionId: COPIED_FROM.sourceVersionId };
    await collection.copy(version, from);
    await collection.copy(version, from);

    const { routes } = await collection.collection();
    expect(routes.map((route) => route.routeId)).toEqual([version.routeId]);
    expect(await collection.open(version.routeId)).toEqual(version);
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });

  it('opens a saved Route after the application is opened again', async () => {
    const { collection, reopen } = await make();
    const version = newRoute(2);
    await collection.save(version);
    expect(await (await reopen()).open(version.routeId)).toEqual(version);
  });

  it('keeps the same version once however often it is saved', async () => {
    const { collection } = await make();
    const version = newRoute(3);
    await collection.save(version);
    await collection.save(version);
    expect((await collection.collection()).routes).toHaveLength(1);
    expect(await collection.versions(version.routeId)).toHaveLength(1);
  });

  it('lists the Route saved last first', async () => {
    const { collection } = await make();
    const early = newRoute(4, 1_700_000_000);
    const late = newRoute(5, 1_700_000_500);
    await collection.save(early);
    await collection.save(late);
    expect((await collection.collection()).routes.map((route) => route.routeId)).toEqual([
      late.routeId,
      early.routeId,
    ]);
  });

  it('renames a Route, takes its name away, and says when nothing changed', async () => {
    const { collection } = await make();
    const version = newRoute(6);
    await collection.save(version);
    const name = (await collection.collection()).routes[0]?.name;
    expect(name).toBeNull();

    expect(await collection.rename(version.routeId, 'Sunday by the river')).toBe('renamed');
    expect((await collection.collection()).routes[0]?.name).toBe('Sunday by the river');
    expect(await collection.rename(version.routeId, 'Sunday by the river')).toBe('unchanged');
    expect(await collection.rename(version.routeId, null)).toBe('renamed');
    expect((await collection.collection()).routes[0]?.name).toBeNull();
    expect(await collection.rename('00000000-0000-4000-8000-000000000000', 'x')).toBe('unknown');
  });

  it('deleting a Route removes it from the collection and keeps its versions', async () => {
    const { collection } = await make();
    const first = newRoute(7);
    const second = childOf(first, 8, first.createdAt + 60);
    await collection.save(first);
    await collection.save(second);

    expect(await collection.remove(first.routeId)).toBe('deleted');

    expect((await collection.collection()).routes).toEqual([]);
    expect(await collection.open(first.routeId)).toBeNull();
    // Outings are bound to versions: they stay readable.
    expect((await collection.versions(first.routeId)).map((one) => one.versionId)).toEqual([
      first.versionId,
      second.versionId,
    ]);
    expect(await collection.remove(first.routeId)).toBe('unknown');
    expect(await collection.rename(first.routeId, 'back')).toBe('unknown');
  });

  it('opens the later of two versions made from the same one, and keeps both', async () => {
    const { collection } = await make();
    const base = newRoute(9);
    const here = childOf(base, 10, base.createdAt + 100);
    const there = childOf(base, 11, base.createdAt + 200);
    await collection.save(base);
    await collection.save(here);
    await collection.save(there);

    const versions = await collection.versions(base.routeId);
    expect(versions).toHaveLength(3);
    expect((await collection.open(base.routeId))?.versionId).toBe(there.versionId);
    expect(currentRouteVersion(versions)?.versionId).toBe(there.versionId);
    expect((await collection.collection()).routes[0]?.currentVersion.versionId).toBe(
      there.versionId,
    );
  });
}
