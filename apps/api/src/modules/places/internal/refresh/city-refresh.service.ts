import type { CityRefreshApi, CityRefreshReport, CityVersionReferrers } from '../../places.api.ts';
import type { CityBuild } from '../city-version/city-build.ts';
import type { CityVersionBlobs } from '../city-version/city-version-blobs.ts';
import type { CityVersionRegister } from '../city-version/city-version-register.ts';
import { differencesForThePlanner } from './planner-reads.ts';
import type { VersionRetention } from './version-retention.ts';

/** What the refresh asks of the rest of the module. */
export interface CityRefreshParts {
  readonly build: Pick<CityBuild, 'assemble' | 'partKeysOf' | 'finish' | 'publish'>;
  readonly register: Pick<CityVersionRegister, 'publishedVersion' | 'listCities'>;
  readonly blobs: Pick<CityVersionBlobs, 'readPlaces'>;
  readonly retention: Pick<VersionRetention, 'apply'>;
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((one, index) => one === b[index]);

/**
 * The daily refresh of the cities (ADR-0029, points 2 and 7; ADR-0031,
 * point 9; S1.3-07), the job `city-refresh` the hourly tick launches once a
 * day.
 *
 * For each city with a published version: the Places it would have now, over
 * a horizon from today, are compared with the version in force by what the
 * planner reads (`planner-reads.ts`). Nothing differs, and the parts would be
 * made of the same inputs — the version in force stays, and nothing is built,
 * cut or written. Otherwise a version is built that takes from the one in
 * force every part whose inputs are unchanged — a change of hours alone cuts
 * no map and builds no graph — and is published. A closure applied today so
 * reaches Routes by tomorrow.
 *
 * Then the versions that nothing refers to and that are not published are
 * removed (`version-retention.ts`).
 */
export class CityRefresh implements CityRefreshApi {
  constructor(private readonly parts: CityRefreshParts) {}

  async refresh(request: {
    readonly cityId?: string;
    readonly now: Date;
    readonly referrers: CityVersionReferrers;
  }): Promise<readonly CityRefreshReport[]> {
    const cities =
      request.cityId === undefined
        ? (await this.parts.register.listCities())
            .filter((city) => city.versionId !== null)
            .map((city) => city.cityId)
        : [request.cityId];
    const reports: CityRefreshReport[] = [];
    for (const cityId of cities) {
      const refreshed = await this.refreshCity(cityId, request.now);
      const retained = await this.parts.retention.apply(
        cityId,
        await request.referrers.referredVersions(cityId),
        request.now,
      );
      const report: CityRefreshReport = {
        ...refreshed,
        removedVersions: retained.removed,
        removedBlobs: retained.removedBlobs,
      };
      reports.push(report);
    }
    return reports;
  }

  private async refreshCity(
    cityId: string,
    now: Date,
  ): Promise<Omit<CityRefreshReport, 'removedVersions' | 'removedBlobs'>> {
    const { build } = this.parts;
    const inForce = await this.parts.register.publishedVersion(cityId);
    const assembled = await build.assemble({ cityId, now });
    if (inForce === null) {
      const finished = await build.finish(assembled, null);
      await build.publish(assembled, finished);
      return {
        cityId,
        outcome: 'first',
        versionId: finished.manifest.versionId,
        reasons: ['the city had no version'],
        reused: [],
      };
    }

    const reasons = differencesForThePlanner(
      {
        manifest: inForce.manifest,
        places: await this.parts.blobs.readPlaces(inForce.manifest.places),
      },
      { horizon: assembled.horizon, places: assembled.places },
    );
    if (!sameList(inForce.manifest.scoreVersions, assembled.scoreVersions)) {
      reasons.push('the Places are scored by another rule');
    }
    const keys = await build.partKeysOf(assembled);
    const changedParts = Object.keys(keys).filter(
      (part) => inForce.partKeys?.[part] !== keys[part],
    );
    const unchanged = {
      cityId,
      outcome: 'unchanged' as const,
      versionId: inForce.manifest.versionId,
    };
    if (reasons.length === 0 && changedParts.length === 0)
      return { ...unchanged, reasons: [], reused: [] };

    const finished = await build.finish(assembled, inForce);
    // A part made of other inputs may still come out the same: the same streets
    // in another extract. Only what the planner or a person would see counts.
    const before = inForce.manifest;
    const after = finished.manifest;
    const networkOf = (manifest: typeof before, mode: string) =>
      manifest.networks.find((one) => one.travelMode === mode);
    for (const network of after.networks) {
      const was = networkOf(before, network.travelMode);
      if (
        was?.graph.sha256 !== network.graph.sha256 ||
        was.nodes.sha256 !== network.nodes.sha256 ||
        was.matrix.sha256 !== network.matrix.sha256
      ) {
        reasons.push(`the network ${network.travelMode} changed`);
      }
    }
    if (before.networks.length !== after.networks.length) reasons.push('a network came or went');
    if (before.map.archive.sha256 !== after.map.archive.sha256) reasons.push('the map changed');
    if (reasons.length === 0) return { ...unchanged, reasons: [], reused: finished.reused };

    const outcome = await build.publish(assembled, finished);
    return {
      cityId,
      outcome: outcome === 'already-published' ? 'unchanged' : 'published',
      versionId: after.versionId,
      reasons,
      reused: finished.reused,
    };
  }
}
