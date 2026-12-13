import type { LicenceClass } from '@promenade/contracts';

import { type Queryable, sql } from '../../../../platform/database/index.ts';
import type { ObjectStore, PutOutcome } from '../../../../ports/object-store/index.ts';
import type { SnapshotCache } from './snapshot-cache.ts';
import type {
  CityInput,
  SnapshotFetch,
  SnapshotKeep,
  SnapshotReference,
  SourceSnapshot,
  SourceSnapshots,
} from './source-snapshots.ts';

/**
 * Fetches an address for a Source: through the client of every Source
 * (`source-client.ts`), which names the client, keeps the Source's limit and
 * counts the request; a double in tests, which never reach the network.
 */
export type HttpGet = (
  address: string,
  init: {
    readonly headers: Readonly<Record<string, string>>;
    readonly signal?: AbortSignal;
    /** The Source the address belongs to. */
    readonly sourceId: string;
  },
) => Promise<Response>;

export interface SourceSnapshotsSettings {
  /** What every request says it comes from (`AppConfig.cityData.sourcesUserAgent`). */
  readonly userAgent: string;
  /** How long a checksum file may take to arrive. A file itself takes as long as it takes. */
  readonly checksumTimeoutMs?: number;
}

/** An address that carries what must travel in a header, or that is not one this store fetches. */
export class SnapshotAddressError extends Error {
  constructor(address: string, problem: string) {
    super(`The address "${shown(address)}" of a snapshot ${problem}.`);
    this.name = 'SnapshotAddressError';
  }
}

/** A Source did not give a file. */
export class SnapshotDownloadError extends Error {
  constructor(address: string, problem: string) {
    super(`Could not fetch ${address}: ${problem}.`);
    this.name = 'SnapshotDownloadError';
  }
}

/** What was downloaded is not the file the Source says it publishes. */
export class SnapshotChecksumError extends Error {
  constructor(address: string, expected: string, md5: string, sha256: string) {
    super(
      `The file at ${address} does not match the checksum its Source publishes: expected ${expected}, got MD5 ${md5}, SHA-256 ${sha256}. Nothing was kept.`,
    );
    this.name = 'SnapshotChecksumError';
  }
}

/** A kept snapshot whose object the private bucket no longer holds, or holds altered. */
export class SnapshotObjectMissingError extends Error {
  constructor(snapshot: SourceSnapshot, problem: string) {
    super(
      `The snapshot ${snapshot.snapshotId} cannot be brought back from the bucket: ${problem}.`,
    );
    this.name = 'SnapshotObjectMissingError';
  }
}

const SECRET_PARAMETER =
  /(^|[_-])(key|apikey|token|secret|password|passwd|signature|sig|auth|authorization|credential|credentials|session)$/i;
const MAX_ADDRESS_LENGTH = 2048;
const MAX_SNAPSHOT_ID_LENGTH = 128;
const SOURCE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXTENSION = /^[a-z0-9]+(\.[a-z0-9]+)*$/;
const CHECKSUM = /^([0-9a-f]{64}|[0-9a-f]{32})$/;
const DEFAULT_CHECKSUM_TIMEOUT_MS = 30_000;

/** An address with its query left out: what an error may print. */
function shown(address: string): string {
  const query = address.indexOf('?');
  return query < 0 ? address : `${address.slice(0, query)}?…`;
}

/** Why one URL may not be recorded, or `null` when it may. */
function problemOfUrl(url: URL): string | null {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'is not an HTTP address';
  if (url.username !== '' || url.password !== '') return 'carries credentials';
  for (const name of url.searchParams.keys()) {
    if (SECRET_PARAMETER.test(name)) return `carries "${name}", which travels in a header`;
  }
  return null;
}

/**
 * Checks the address of a file to fetch or of a build to reference: one
 * HTTP address with no key, token or credentials in it. Those travel in a
 * header, from the configuration, and are never recorded.
 */
export function checkFetchAddress(address: string): void {
  if (address.length > MAX_ADDRESS_LENGTH) {
    throw new SnapshotAddressError(address, `is longer than ${MAX_ADDRESS_LENGTH} characters`);
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new SnapshotAddressError(address, 'is not an address');
  }
  const problem = problemOfUrl(url);
  if (problem !== null) throw new SnapshotAddressError(address, problem);
}

/**
 * Checks what a file made here says it came from: `derived:<snapshot id>`,
 * or the addresses it was read at, separated by spaces. None of them may
 * carry a key or a token.
 */
export function checkKeptAddress(address: string): void {
  if (address.length === 0 || address.length > MAX_ADDRESS_LENGTH) {
    throw new SnapshotAddressError(
      address,
      `is empty or longer than ${MAX_ADDRESS_LENGTH} characters`,
    );
  }
  for (const part of address.split(/\s+/)) {
    if (!URL.canParse(part)) continue;
    const url = new URL(part);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    const problem = problemOfUrl(url);
    if (problem !== null) throw new SnapshotAddressError(address, problem);
  }
}

function checkSourceId(sourceId: string): void {
  if (!SOURCE_ID.test(sourceId) || sourceId.length > 63) {
    throw new Error(
      `A Source is named by lower-case letters and digits in words joined by hyphens, at most 63 characters; got "${sourceId}".`,
    );
  }
}

/**
 * The extension of the object: the last part of the one asked for, since a
 * key takes one part only — `csv.gz` is kept as `.gz`, which is what tells a
 * reader that the file is compressed.
 */
function objectExtension(extension: string | undefined): string | undefined {
  if (extension === undefined) return undefined;
  if (!EXTENSION.test(extension)) {
    throw new Error(
      `An extension is lower-case letters and digits, parts joined by dots; got "${extension}".`,
    );
  }
  return extension.split('.').at(-1);
}

/** The checksum a checksum file states: its first word, when that is an MD5 or a SHA-256. */
export function checksumOf(text: string): string | null {
  const first = text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return CHECKSUM.test(first) ? first : null;
}

async function* chunksOf(body: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

interface SnapshotRow {
  readonly snapshot_id: string;
  readonly source_id: string;
  readonly address: string;
  readonly upstream_date: string | null;
  readonly upstream_checksum: string | null;
  readonly sha256: string | null;
  readonly bucket: string | null;
  readonly object_key: string | null;
  readonly size: string | null;
  readonly media_type: string | null;
  readonly licence_class: string;
  readonly fetched_at: Date;
}

interface CityInputRow extends SnapshotRow {
  readonly role: string;
}

function snapshotOf(row: SnapshotRow): SourceSnapshot {
  const kept =
    row.sha256 === null || row.object_key === null || row.size === null || row.media_type === null
      ? null
      : {
          sha256: row.sha256,
          bucket: 'private' as const,
          key: row.object_key,
          size: Number(row.size),
          mediaType: row.media_type,
        };
  return {
    snapshotId: row.snapshot_id,
    sourceId: row.source_id,
    address: row.address,
    upstreamDate: row.upstream_date,
    upstreamChecksum: row.upstream_checksum,
    kept,
    licence: row.licence_class === 'restricted' ? 'restricted' : 'open',
    fetchedAt: row.fetched_at,
  };
}

function snapshotIdOf(sourceId: string, pin: string): string {
  const snapshotId = `${sourceId}/${pin}`;
  if (snapshotId.length > MAX_SNAPSHOT_ID_LENGTH) {
    throw new Error(
      `The snapshot identifier "${snapshotId}" is longer than ${MAX_SNAPSHOT_ID_LENGTH} characters.`,
    );
  }
  return snapshotId;
}

/**
 * `SourceSnapshots` over the records of `places.source_snapshot` and
 * `places.city_input`, the private bucket of the `ObjectStore` port, and the
 * cache of this machine (S1.1-10; ADR-0031, point 16; ADR-0010, point 5).
 *
 * - A file is fetched once. A file of an address and an upstream date that
 *   is kept is answered without asking the Source. When the Source publishes
 *   a checksum, a fetch reads only the checksum and answers the snapshot that
 *   has it. Otherwise the file is downloaded and its hash decides: a known
 *   hash answers the known snapshot and keeps nothing new.
 * - A file is kept in the private bucket under the hash of its content, at
 *   `sources/<Source>/<SHA-256>[.<extension>]`, and recorded with where and
 *   when it was fetched, its upstream date and checksum, and its licence.
 * - The cache is only a cache: `localFile` brings a file back from the
 *   bucket when the cache lacks it or holds it altered.
 * - An address never carries a key or a token, and a request names nothing
 *   of the person who runs it: only the User-Agent of the configuration.
 *
 * Statements go through `Database`, so that inside a unit of work they join
 * its transaction: recording the inputs of a city commits with the city.
 */
export class SourceSnapshotsStore implements SourceSnapshots {
  constructor(
    private readonly database: Queryable,
    private readonly objects: Pick<ObjectStore, 'put' | 'putFile' | 'download'>,
    private readonly cache: SnapshotCache,
    private readonly settings: SourceSnapshotsSettings,
    private readonly get: HttpGet = (address, init) => fetch(address, init),
  ) {}

  async fetch(request: SnapshotFetch): Promise<SourceSnapshot> {
    checkSourceId(request.sourceId);
    checkFetchAddress(request.address);
    const extension = objectExtension(request.extension);
    const checksumAddress = request.upstream?.checksumAddress;
    const upstreamDate = request.upstream?.date ?? null;

    // A file of a dated address that is kept is that file: the Source is not
    // asked again, and need not still offer it — dated extracts and builds are
    // taken down within days.
    if (upstreamDate !== null) {
      const known = await this.ofUpstreamDate(request.sourceId, request.address, upstreamDate);
      if (known !== null) return known;
    }
    let checksum: string | null = null;
    if (checksumAddress !== undefined) {
      checksum = await this.checksumAt(request.sourceId, checksumAddress);
      const known = await this.withChecksum(request.sourceId, checksum);
      if (known !== null) return known;
    }

    const incoming = await this.download(request.sourceId, request.address);
    try {
      if (checksum !== null && checksum !== incoming.md5 && checksum !== incoming.sha256) {
        throw new SnapshotChecksumError(request.address, checksum, incoming.md5, incoming.sha256);
      }

      const snapshotId = snapshotIdOf(request.sourceId, incoming.sha256);
      const known = await this.byId(snapshotId);
      if (known?.kept != null && !(await this.removed(snapshotId))) {
        await this.cache.settle(incoming.path, known.kept.key);
        return await this.noteUpstream(known, checksum, upstreamDate);
      }

      const stored = await this.objects.putFile({
        bucket: 'private',
        prefix: `sources/${request.sourceId}`,
        path: incoming.path,
        mediaType: request.mediaType,
        ...(extension === undefined ? {} : { extension }),
      });
      this.checkStored(request.address, stored, incoming.sha256);
      await this.cache.settle(incoming.path, stored.key);
      return await this.record({
        snapshotId,
        sourceId: request.sourceId,
        address: request.address,
        upstreamDate,
        upstreamChecksum: checksum,
        stored,
        mediaType: request.mediaType,
        licence: request.licence ?? 'open',
      });
    } finally {
      await this.cache.discard(incoming.path);
    }
  }

  async keep(request: SnapshotKeep): Promise<SourceSnapshot> {
    checkSourceId(request.sourceId);
    checkKeptAddress(request.address);
    const extension = objectExtension(request.extension);
    const target = {
      bucket: 'private' as const,
      prefix: `sources/${request.sourceId}`,
      mediaType: request.mediaType,
      ...(extension === undefined ? {} : { extension }),
    };
    const stored =
      'content' in request.file
        ? await this.objects.put({ ...target, content: request.file.content })
        : await this.objects.putFile({ ...target, path: request.file.path });

    return this.record({
      snapshotId: snapshotIdOf(request.sourceId, stored.sha256),
      sourceId: request.sourceId,
      address: request.address,
      upstreamDate: request.upstreamDate ?? null,
      upstreamChecksum: null,
      stored,
      mediaType: request.mediaType,
      licence: request.licence ?? 'open',
    });
  }

  async reference(request: SnapshotReference): Promise<SourceSnapshot> {
    checkSourceId(request.sourceId);
    checkFetchAddress(request.address);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(request.upstreamDate)) {
      throw new Error(`An upstream date is YYYY-MM-DD; got "${request.upstreamDate}".`);
    }
    const snapshotId = snapshotIdOf(request.sourceId, request.upstreamDate);
    await this.database.query(sql`
      INSERT INTO places.source_snapshot
        (snapshot_id, source_id, address, upstream_date, licence_class)
      VALUES (${snapshotId}, ${request.sourceId}, ${request.address},
        ${request.upstreamDate}::date, ${request.licence ?? 'open'})
      ON CONFLICT (snapshot_id) DO NOTHING`);
    const recorded = await this.byId(snapshotId);
    if (recorded === null) throw new Error(`The snapshot ${snapshotId} was not recorded.`);
    if (recorded.address !== request.address) {
      throw new SnapshotAddressError(
        request.address,
        `pins ${snapshotId}, which is recorded at ${recorded.address}`,
      );
    }
    return recorded;
  }

  async localFile(snapshot: SourceSnapshot): Promise<string> {
    const { kept } = snapshot;
    if (kept === null) {
      throw new Error(`The snapshot ${snapshot.snapshotId} is read where it is and not kept.`);
    }
    const cached = await this.cache.copyOf(kept.key, kept.sha256);
    if (cached !== null) return cached;

    const incoming = await this.cache.incomingPath();
    try {
      const found = await this.objects.download({ bucket: kept.bucket, key: kept.key }, incoming);
      if (found === null)
        throw new SnapshotObjectMissingError(snapshot, 'the bucket holds no such object');
      const { sha256 } = await this.cache.hashesOf(incoming);
      if (sha256 !== kept.sha256) {
        throw new SnapshotObjectMissingError(snapshot, `its content has the hash ${sha256}`);
      }
      return await this.cache.settle(incoming, kept.key);
    } finally {
      await this.cache.discard(incoming);
    }
  }

  async content(snapshot: SourceSnapshot): Promise<Uint8Array> {
    return this.cache.read(await this.localFile(snapshot));
  }

  async latest(sourceId: string): Promise<SourceSnapshot | null> {
    const { rows } = await this.database.query<SnapshotRow>(sql`
      SELECT snapshot_id, source_id, address, to_char(upstream_date, 'YYYY-MM-DD') AS upstream_date,
        upstream_checksum, sha256, bucket, object_key, size::text AS size, media_type,
        licence_class, fetched_at
      FROM places.source_snapshot
      WHERE source_id = ${sourceId}
      ORDER BY fetched_at DESC, snapshot_id DESC
      LIMIT 1`);
    return rows[0] === undefined ? null : snapshotOf(rows[0]);
  }

  async byId(snapshotId: string): Promise<SourceSnapshot | null> {
    const { rows } = await this.database.query<SnapshotRow>(sql`
      SELECT snapshot_id, source_id, address, to_char(upstream_date, 'YYYY-MM-DD') AS upstream_date,
        upstream_checksum, sha256, bucket, object_key, size::text AS size, media_type,
        licence_class, fetched_at
      FROM places.source_snapshot
      WHERE snapshot_id = ${snapshotId}`);
    return rows[0] === undefined ? null : snapshotOf(rows[0]);
  }

  async recordCityInput(cityId: string, role: string, snapshotId: string): Promise<void> {
    await this.database.query(sql`
      INSERT INTO places.city_input (city_id, role, snapshot_id)
      VALUES (${cityId}, ${role}, ${snapshotId})
      ON CONFLICT (city_id, role) DO UPDATE
        SET snapshot_id = EXCLUDED.snapshot_id, recorded_at = now()
        WHERE places.city_input.snapshot_id IS DISTINCT FROM EXCLUDED.snapshot_id`);
  }

  async cityInputs(cityId: string): Promise<readonly CityInput[]> {
    const { rows } = await this.database.query<CityInputRow>(sql`
      SELECT i.role, s.snapshot_id, s.source_id, s.address,
        to_char(s.upstream_date, 'YYYY-MM-DD') AS upstream_date, s.upstream_checksum, s.sha256,
        s.bucket, s.object_key, s.size::text AS size, s.media_type, s.licence_class, s.fetched_at
      FROM places.city_input i
      JOIN places.source_snapshot s ON s.snapshot_id = i.snapshot_id
      WHERE i.city_id = ${cityId}
      ORDER BY i.role COLLATE "C"`);
    return rows.map((row) => ({ role: row.role, snapshot: snapshotOf(row) }));
  }

  /** The checksum the Source publishes at an address. */
  private async checksumAt(sourceId: string, address: string): Promise<string> {
    checkFetchAddress(address);
    const response = await this.request(
      sourceId,
      address,
      AbortSignal.timeout(this.settings.checksumTimeoutMs ?? DEFAULT_CHECKSUM_TIMEOUT_MS),
    );
    const checksum = checksumOf(await response.text());
    if (checksum === null) {
      throw new SnapshotDownloadError(address, 'it holds no MD5 or SHA-256 checksum');
    }
    return checksum;
  }

  private async download(sourceId: string, address: string) {
    const response = await this.request(sourceId, address);
    if (response.body === null) throw new SnapshotDownloadError(address, 'the answer has no body');
    return this.cache.receive(chunksOf(response.body));
  }

  private async request(
    sourceId: string,
    address: string,
    signal?: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.get(address, {
        sourceId,
        headers: { 'user-agent': this.settings.userAgent },
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      throw new SnapshotDownloadError(
        address,
        error instanceof Error ? error.message : String(error),
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new SnapshotDownloadError(address, `the Source answered ${response.status}`);
    }
    return response;
  }

  private checkStored(address: string, stored: PutOutcome, sha256: string): void {
    if (stored.sha256 !== sha256) {
      throw new Error(
        `The bucket hashed ${address} as ${stored.sha256}, the download as ${sha256}.`,
      );
    }
  }

  private async withChecksum(sourceId: string, checksum: string): Promise<SourceSnapshot | null> {
    const { rows } = await this.database.query<SnapshotRow>(sql`
      SELECT snapshot_id, source_id, address, to_char(upstream_date, 'YYYY-MM-DD') AS upstream_date,
        upstream_checksum, sha256, bucket, object_key, size::text AS size, media_type,
        licence_class, fetched_at
      FROM places.source_snapshot
      WHERE source_id = ${sourceId} AND upstream_checksum = ${checksum} AND sha256 IS NOT NULL
        AND removed_at IS NULL
      ORDER BY fetched_at DESC, snapshot_id DESC
      LIMIT 1`);
    return rows[0] === undefined ? null : snapshotOf(rows[0]);
  }

  private async ofUpstreamDate(
    sourceId: string,
    address: string,
    upstreamDate: string,
  ): Promise<SourceSnapshot | null> {
    const { rows } = await this.database.query<SnapshotRow>(sql`
      SELECT snapshot_id, source_id, address, to_char(upstream_date, 'YYYY-MM-DD') AS upstream_date,
        upstream_checksum, sha256, bucket, object_key, size::text AS size, media_type,
        licence_class, fetched_at
      FROM places.source_snapshot
      WHERE source_id = ${sourceId} AND address = ${address}
        AND upstream_date = ${upstreamDate}::date AND sha256 IS NOT NULL AND removed_at IS NULL
      ORDER BY fetched_at DESC, snapshot_id DESC
      LIMIT 1`);
    return rows[0] === undefined ? null : snapshotOf(rows[0]);
  }

  /** Whether the retention rule removed a snapshot's object (`snapshot-retention.ts`). */
  private async removed(snapshotId: string): Promise<boolean> {
    const { rows } = await this.database.query<{ readonly removed: boolean }>(sql`
      SELECT removed_at IS NOT NULL AS removed FROM places.source_snapshot
      WHERE snapshot_id = ${snapshotId}`);
    return rows[0]?.removed === true;
  }

  /** What a download of a known file learnt of its upstream, kept where the record knew nothing. */
  private async noteUpstream(
    known: SourceSnapshot,
    checksum: string | null,
    upstreamDate: string | null,
  ): Promise<SourceSnapshot> {
    if (
      (checksum === null || known.upstreamChecksum !== null) &&
      (upstreamDate === null || known.upstreamDate !== null)
    ) {
      return known;
    }
    await this.database.query(sql`
      UPDATE places.source_snapshot
      SET upstream_checksum = COALESCE(upstream_checksum, ${checksum}),
        upstream_date = COALESCE(upstream_date, ${upstreamDate}::date)
      WHERE snapshot_id = ${known.snapshotId}`);
    return (await this.byId(known.snapshotId)) ?? known;
  }

  private async record(file: {
    readonly snapshotId: string;
    readonly sourceId: string;
    readonly address: string;
    readonly upstreamDate: string | null;
    readonly upstreamChecksum: string | null;
    readonly stored: PutOutcome;
    readonly mediaType: string;
    readonly licence: LicenceClass;
  }): Promise<SourceSnapshot> {
    await this.database.query(sql`
      INSERT INTO places.source_snapshot
        (snapshot_id, source_id, address, upstream_date, upstream_checksum,
         sha256, bucket, object_key, size, media_type, licence_class)
      VALUES (${file.snapshotId}, ${file.sourceId}, ${file.address}, ${file.upstreamDate}::date,
        ${file.upstreamChecksum}, ${file.stored.sha256}, ${file.stored.bucket}, ${file.stored.key},
        ${file.stored.size}, ${file.mediaType}, ${file.licence})
      ON CONFLICT (snapshot_id) DO UPDATE SET removed_at = NULL
        WHERE places.source_snapshot.removed_at IS NOT NULL`);
    const recorded = await this.byId(file.snapshotId);
    if (recorded === null) throw new Error(`The snapshot ${file.snapshotId} was not recorded.`);
    return recorded;
  }
}
