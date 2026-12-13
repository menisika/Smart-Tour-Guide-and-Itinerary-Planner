import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import type { HttpGet } from '../source-snapshots-store.ts';
import {
  type CityInput,
  type SnapshotFetch,
  type SnapshotKeep,
  SnapshotObjectMissingError,
  type SnapshotReference,
  type SourceSnapshot,
  type SourceSnapshots,
} from '../source-snapshots.ts';

/**
 * `SourceSnapshots` in memory, for the tests of what calls it. A fetch does
 * not go to the network: it answers the content a test registered for the
 * address with `serve`, and fails for an address with none.
 *
 * Given an object store — a `FaultyObjectStore` — it keeps every file there
 * as the real store does and reads it back from there, so that a test sees
 * what a failing store does to a run.
 */
export class InMemorySourceSnapshots implements SourceSnapshots {
  private readonly snapshots = new Map<string, SourceSnapshot>();
  private readonly contents = new Map<string, Uint8Array>();
  private readonly served = new Map<string, Uint8Array>();
  private readonly inputs = new Map<string, Map<string, string>>();
  /** Every address fetched, in order: what a test checks to see that nothing was downloaded twice. */
  readonly downloads: string[] = [];
  private network: HttpGet | null = null;

  constructor(
    private readonly cacheDir: string,
    private readonly objects?: Pick<ObjectStore, 'put' | 'get'>,
  ) {}

  /** What a fetch of the address answers. */
  serve(address: string, content: Uint8Array | string): void {
    this.served.set(
      address,
      typeof content === 'string' ? new TextEncoder().encode(content) : content,
    );
  }

  /**
   * Fetches the files from the network from now on — a double of the network
   * of the Sources, through the client of every Source — instead of from what
   * `serve` registered: a test of a connector's faults goes through it.
   */
  throughNetwork(get: HttpGet): this {
    this.network = get;
    return this;
  }

  async fetch(request: SnapshotFetch): Promise<SourceSnapshot> {
    const content =
      this.network === null
        ? this.served.get(request.address)
        : await this.download(request.sourceId, request.address);
    if (content === undefined) throw new Error(`Nothing is served at ${request.address}.`);
    this.downloads.push(request.address);
    return this.record({
      sourceId: request.sourceId,
      address: request.address,
      mediaType: request.mediaType,
      content,
      upstreamDate: request.upstream?.date ?? null,
      licence: request.licence ?? 'open',
    });
  }

  async keep(request: SnapshotKeep): Promise<SourceSnapshot> {
    return this.record({
      sourceId: request.sourceId,
      address: request.address,
      mediaType: request.mediaType,
      content:
        'content' in request.file
          ? request.file.content
          : new Uint8Array(await readFile(request.file.path)),
      upstreamDate: request.upstreamDate ?? null,
      licence: request.licence ?? 'open',
    });
  }

  reference(request: SnapshotReference): Promise<SourceSnapshot> {
    const snapshotId = `${request.sourceId}/${request.upstreamDate}`;
    const snapshot: SourceSnapshot = this.snapshots.get(snapshotId) ?? {
      snapshotId,
      sourceId: request.sourceId,
      address: request.address,
      upstreamDate: request.upstreamDate,
      upstreamChecksum: null,
      kept: null,
      licence: request.licence ?? 'open',
      fetchedAt: new Date(),
    };
    this.snapshots.set(snapshotId, snapshot);
    return Promise.resolve(snapshot);
  }

  async localFile(snapshot: SourceSnapshot): Promise<string> {
    const content = await this.content(snapshot);
    if (snapshot.kept === null) throw new Error(`The snapshot ${snapshot.snapshotId} is not kept.`);
    const path = join(this.cacheDir, snapshot.kept.sha256);
    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(path, content);
    return path;
  }

  async content(snapshot: SourceSnapshot): Promise<Uint8Array> {
    const content = this.contents.get(snapshot.snapshotId);
    if (snapshot.kept === null || content === undefined) {
      throw new Error(`The snapshot ${snapshot.snapshotId} is not kept.`);
    }
    if (this.objects !== undefined) {
      const stored = await this.objects.get({ bucket: 'private', key: snapshot.kept.key });
      if (stored === null) {
        throw new SnapshotObjectMissingError(snapshot, 'the bucket holds no such object');
      }
      return stored.content;
    }
    return content.slice();
  }

  latest(sourceId: string): Promise<SourceSnapshot | null> {
    const ofSource = [...this.snapshots.values()].filter((one) => one.sourceId === sourceId);
    return Promise.resolve(ofSource.at(-1) ?? null);
  }

  byId(snapshotId: string): Promise<SourceSnapshot | null> {
    return Promise.resolve(this.snapshots.get(snapshotId) ?? null);
  }

  recordCityInput(cityId: string, role: string, snapshotId: string): Promise<void> {
    if (!this.snapshots.has(snapshotId)) {
      return Promise.reject(new Error(`No snapshot ${snapshotId}.`));
    }
    const ofCity = this.inputs.get(cityId) ?? new Map<string, string>();
    ofCity.set(role, snapshotId);
    this.inputs.set(cityId, ofCity);
    return Promise.resolve();
  }

  cityInputs(cityId: string): Promise<readonly CityInput[]> {
    const ofCity = [...(this.inputs.get(cityId) ?? new Map<string, string>()).entries()].sort(
      ([a], [b]) => (a < b ? -1 : 1),
    );
    return Promise.resolve(
      ofCity.flatMap(([role, snapshotId]) => {
        const snapshot = this.snapshots.get(snapshotId);
        return snapshot === undefined ? [] : [{ role, snapshot }];
      }),
    );
  }

  private async download(sourceId: string, address: string): Promise<Uint8Array> {
    const answer = await this.network?.(address, { sourceId, headers: {} });
    if (answer?.ok !== true) {
      throw new Error(`The Source answered ${String(answer?.status)} at ${address}.`);
    }
    return new Uint8Array(await answer.arrayBuffer());
  }

  private async record(file: {
    readonly sourceId: string;
    readonly address: string;
    readonly mediaType: string;
    readonly content: Uint8Array;
    readonly upstreamDate: string | null;
    readonly licence: SourceSnapshot['licence'];
  }): Promise<SourceSnapshot> {
    const sha256 = createHash('sha256').update(file.content).digest('hex');
    const snapshotId = `${file.sourceId}/${sha256}`;
    let key = `sources/${file.sourceId}/${sha256}`;
    if (this.objects !== undefined) {
      const stored = await this.objects.put({
        bucket: 'private',
        prefix: `sources/${file.sourceId}`,
        content: file.content,
        mediaType: file.mediaType,
      });
      key = stored.key;
    }
    const known = this.snapshots.get(snapshotId);
    if (known !== undefined) return known;

    const snapshot: SourceSnapshot = {
      snapshotId,
      sourceId: file.sourceId,
      address: file.address,
      upstreamDate: file.upstreamDate,
      upstreamChecksum: null,
      kept: {
        sha256,
        bucket: 'private',
        key,
        size: file.content.byteLength,
        mediaType: file.mediaType,
      },
      licence: file.licence,
      fetchedAt: new Date(),
    };
    this.snapshots.set(snapshotId, snapshot);
    this.contents.set(snapshotId, file.content.slice());
    return snapshot;
  }
}
