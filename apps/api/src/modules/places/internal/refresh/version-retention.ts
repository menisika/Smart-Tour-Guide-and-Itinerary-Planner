import { type CityBlob, cityVersionManifestSchema } from '@promenade/contracts';

import { Database, sql } from '../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../ports/object-store/index.ts';

/** What the retention of the versions of a city did. */
export interface VersionRetentionReport {
  /** The versions removed, by identifier, in ascending order. */
  readonly removed: readonly string[];
  /** How many files left the buckets. */
  readonly removedBlobs: number;
}

/** Every file a manifest names. */
function blobsOf(manifest: unknown): CityBlob[] {
  const parsed = cityVersionManifestSchema.parse(manifest);
  return [
    parsed.places,
    parsed.map.archive,
    ...parsed.networks.flatMap((network) => [network.graph, network.nodes, network.matrix]),
  ];
}

const blobKey = (blob: CityBlob) => `${blob.bucket} ${blob.key}`;

/**
 * The retention of the versions of a city (S1.3-07; ADR-0010, points 4 and
 * 5). A version is kept while it is the published one or something refers to
 * it — a saved Route version, a copy, an edit computed and kept for a device,
 * the stored request of a Route Page, as the planning module answers — so
 * that a Route saved or copied on it stays editable. Any other version is
 * removed: its row is marked and stays, so that what names it still reads,
 * and its files leave the buckets — each only when no kept version of any
 * city lists it, since a file is named by its content and two versions may
 * share it.
 */
export class VersionRetention {
  constructor(
    private readonly database: Pick<Database, 'query'>,
    private readonly files: Pick<ObjectStore, 'delete'>,
  ) {}

  async apply(
    cityId: string,
    referred: ReadonlySet<string>,
    now: Date,
  ): Promise<VersionRetentionReport> {
    const found = await this.database.query<{
      city_id: string;
      version_id: string;
      manifest: unknown;
      published: boolean;
    }>(sql`
      select version.city_id, version.version_id, version.manifest,
             published.version_id is not null as published
        from places.city_version version
        left join places.published_city_version published
          on published.city_id = version.city_id
         and published.version_id = version.version_id
       where version.removed_at is null
       order by version.city_id, version.version_id
    `);
    const removing = found.rows.filter(
      (row) => row.city_id === cityId && !row.published && !referred.has(row.version_id),
    );
    if (removing.length === 0) return { removed: [], removedBlobs: 0 };

    const removed = new Set(removing.map((row) => row.version_id));
    const kept = new Set(
      found.rows
        .filter((row) => row.city_id !== cityId || !removed.has(row.version_id))
        .flatMap((row) => blobsOf(row.manifest).map(blobKey)),
    );
    const leaving = new Map<string, CityBlob>();
    for (const row of removing) {
      for (const blob of blobsOf(row.manifest)) {
        if (!kept.has(blobKey(blob))) leaving.set(blobKey(blob), blob);
      }
    }

    // The rows first: a version marked and its files still there is a version
    // that only takes room, never one that is named and cannot be read.
    await this.database.query(sql`
      update places.city_version
         set removed_at = ${now}
       where city_id = ${cityId}
         and version_id = any(${[...removed]}::text[])
         and removed_at is null
    `);
    for (const blob of [...leaving.values()].sort((a, b) => (blobKey(a) < blobKey(b) ? -1 : 1))) {
      await this.files.delete({ bucket: blob.bucket, key: blob.key });
    }
    return { removed: [...removed].sort(), removedBlobs: leaving.size };
  }
}
