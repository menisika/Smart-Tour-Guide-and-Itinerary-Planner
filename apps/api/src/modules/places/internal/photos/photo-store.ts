import { type Database, sql, type UnitOfWork } from '../../../../platform/database/index.ts';

/** What the last reading of a Place's photograph found (`places.place_photo_reading`). */
export type PhotoOutcome = 'kept' | 'no-image' | 'licence-refused' | 'no-author';

export interface PhotoReading {
  readonly placeId: string;
  readonly item: string;
  readonly fileTitle: string | null;
  readonly outcome: PhotoOutcome;
  readonly licence: string | null;
  readonly readAt: Date;
}

/** One width of a photograph kept in the public bucket. */
export interface StoredWidth {
  readonly key: string;
  readonly sha256: string;
  readonly width: number;
}

/** A photograph kept (`places.place_photo`), the Place's own image. */
export interface StoredPhoto {
  readonly placeId: string;
  readonly fileTitle: string;
  readonly small: StoredWidth;
  readonly large: StoredWidth;
  readonly author: string;
  readonly licence: string;
  readonly licenceUrl: string | null;
  readonly filePage: string;
  readonly retrievedAt: Date;
}

/** Where readings and photographs are kept: the tables of the module, or memory in a test. */
export interface PhotoStore {
  /** Which of these Places have been read already. */
  readIn(placeIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** Keeps a reading and, when it kept one, its photograph, together. */
  record(reading: PhotoReading, photo: StoredPhoto | null): Promise<void>;
  /** The photograph of each of these Places that has one. */
  photosOf(placeIds: readonly string[]): Promise<readonly StoredPhoto[]>;
}

interface PhotoRow {
  place_id: string;
  file_title: string;
  small_key: string;
  small_sha256: string;
  small_width: number;
  large_key: string;
  large_sha256: string;
  large_width: number;
  author: string;
  licence: string;
  licence_url: string | null;
  file_page: string;
  retrieved_at: Date;
}

/**
 * The identifiers of these that a Place of the base can have — a number of
 * its sequence. A Custom Place of a Route (`custom:…`) is no Place of the
 * base and has no photograph.
 */
function ofTheBase(placeIds: readonly string[]): string[] {
  return [...new Set(placeIds)].filter((id) => /^[1-9][0-9]{0,18}$/.test(id));
}

/** The tables of the places module: `places.place_photo_reading` and `places.place_photo`. */
export class SqlPhotoStore implements PhotoStore {
  constructor(
    private readonly database: Database,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async readIn(placeIds: readonly string[]): Promise<ReadonlySet<string>> {
    const ids = ofTheBase(placeIds);
    if (ids.length === 0) return new Set();
    const found = await this.database.query<{ place_id: string }>(sql`
      select place_id::text as place_id
        from places.place_photo_reading
       where place_id = any(${ids}::bigint[])
    `);
    return new Set(found.rows.map((row) => row.place_id));
  }

  async record(reading: PhotoReading, photo: StoredPhoto | null): Promise<void> {
    await this.unitOfWork.run(async (tx) => {
      await tx.query(sql`
        insert into places.place_photo_reading (place_id, item, file_title, outcome, licence, read_at)
        values (${reading.placeId}::bigint, ${reading.item}, ${reading.fileTitle},
                ${reading.outcome}, ${reading.licence}, ${reading.readAt})
        on conflict (place_id) do update
           set item = excluded.item, file_title = excluded.file_title, outcome = excluded.outcome,
               licence = excluded.licence, read_at = excluded.read_at
      `);
      if (photo === null) return;
      await tx.query(sql`
        insert into places.place_photo (
          place_id, rank, file_title, small_key, small_sha256, small_width,
          large_key, large_sha256, large_width, author, licence, licence_url, file_page, retrieved_at
        ) values (
          ${photo.placeId}::bigint, 0, ${photo.fileTitle}, ${photo.small.key}, ${photo.small.sha256},
          ${photo.small.width}, ${photo.large.key}, ${photo.large.sha256}, ${photo.large.width},
          ${photo.author}, ${photo.licence}, ${photo.licenceUrl}, ${photo.filePage}, ${photo.retrievedAt}
        )
        on conflict (place_id, rank) do update
           set file_title = excluded.file_title, small_key = excluded.small_key,
               small_sha256 = excluded.small_sha256, small_width = excluded.small_width,
               large_key = excluded.large_key, large_sha256 = excluded.large_sha256,
               large_width = excluded.large_width, author = excluded.author,
               licence = excluded.licence, licence_url = excluded.licence_url,
               file_page = excluded.file_page, retrieved_at = excluded.retrieved_at
      `);
    });
  }

  async photosOf(placeIds: readonly string[]): Promise<readonly StoredPhoto[]> {
    const ids = ofTheBase(placeIds);
    if (ids.length === 0) return [];
    const found = await this.database.query<PhotoRow>(sql`
      select place_id::text as place_id, file_title, small_key, small_sha256, small_width,
             large_key, large_sha256, large_width, author, licence, licence_url, file_page,
             retrieved_at
        from places.place_photo
       where place_id = any(${ids}::bigint[]) and rank = 0
       order by place_id
    `);
    return found.rows.map((row) => ({
      placeId: row.place_id,
      fileTitle: row.file_title,
      small: { key: row.small_key, sha256: row.small_sha256, width: row.small_width },
      large: { key: row.large_key, sha256: row.large_sha256, width: row.large_width },
      author: row.author,
      licence: row.licence,
      licenceUrl: row.licence_url,
      filePage: row.file_page,
      retrievedAt: row.retrieved_at,
    }));
  }
}

/** The store in memory, for the tests of the reader. */
export class InMemoryPhotoStore implements PhotoStore {
  readonly readings = new Map<string, PhotoReading>();
  readonly photos = new Map<string, StoredPhoto>();

  readIn(placeIds: readonly string[]): Promise<ReadonlySet<string>> {
    return Promise.resolve(new Set(placeIds.filter((id) => this.readings.has(id))));
  }

  record(reading: PhotoReading, photo: StoredPhoto | null): Promise<void> {
    this.readings.set(reading.placeId, reading);
    if (photo !== null) this.photos.set(photo.placeId, photo);
    return Promise.resolve();
  }

  photosOf(placeIds: readonly string[]): Promise<readonly StoredPhoto[]> {
    return Promise.resolve(
      [...new Set(placeIds)].sort().flatMap((id) => {
        const photo = this.photos.get(id);
        return photo === undefined ? [] : [photo];
      }),
    );
  }
}
