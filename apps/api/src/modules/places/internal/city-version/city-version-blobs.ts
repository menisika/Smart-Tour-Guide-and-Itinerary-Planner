import { Inject, Injectable } from '@nestjs/common';
import {
  type CityBlob,
  cityBlobSchema,
  type CityVersionPlace,
  cityVersionPlacesSchema,
} from '@promenade/contracts';

import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { canonicalJsonBytes, sha256Hex } from './canonical-json.ts';

/** Where the Places of a version lie in the object store, and as what. */
export const PLACES_BLOB = {
  // Read by the API alone, which hands the Places on: nothing fetches the file by its address.
  bucket: 'private',
  prefix: 'city-versions/places',
  mediaType: 'application/json',
  extension: 'json',
} as const;

/** A manifest names a blob the object store does not hold. */
export class MissingCityBlobError extends Error {
  constructor(readonly blob: CityBlob) {
    super(`The ${blob.bucket} bucket holds no object "${blob.key}", which a city version names.`);
    this.name = 'MissingCityBlobError';
  }
}

/** The object under the key of a blob is not the content the manifest names by its hash. */
export class CorruptCityBlobError extends Error {
  constructor(
    readonly blob: CityBlob,
    readonly found: { readonly sha256: string; readonly size: number },
  ) {
    super(
      `The object "${blob.key}" of the ${blob.bucket} bucket is not what its city version names: ` +
        `${found.size} bytes with the hash ${found.sha256}, where ${blob.size} bytes with the hash ${blob.sha256} were written.`,
    );
    this.name = 'CorruptCityBlobError';
  }
}

/**
 * The files of a city version in the object store (ADR-0010, point 5): each
 * written under the hash of its content, and read back only as that content.
 */
@Injectable()
export class CityVersionBlobs {
  constructor(@Inject(OBJECT_STORE) private readonly files: ObjectStore) {}

  /**
   * Writes the Places of a version as one blob of canonical JSON. The same
   * Places are the same bytes and therefore the same object: writing them
   * again writes nothing.
   */
  async writePlaces(places: readonly CityVersionPlace[]): Promise<CityBlob> {
    const content = canonicalJsonBytes(cityVersionPlacesSchema.parse(places));
    const stored = await this.files.put({
      bucket: PLACES_BLOB.bucket,
      prefix: PLACES_BLOB.prefix,
      content,
      mediaType: PLACES_BLOB.mediaType,
      extension: PLACES_BLOB.extension,
    });

    return cityBlobSchema.parse({
      bucket: stored.bucket,
      key: stored.key,
      sha256: stored.sha256,
      size: stored.size,
      mediaType: PLACES_BLOB.mediaType,
    });
  }

  /** The Places of a version, in the order that numbers them in its matrices. */
  async readPlaces(blob: CityBlob): Promise<readonly CityVersionPlace[]> {
    const content = await this.read(blob);

    return cityVersionPlacesSchema.parse(JSON.parse(new TextDecoder().decode(content)));
  }

  /**
   * The bytes of a blob, checked against the hash its manifest names: what a
   * version hands on is what was built, or nothing.
   */
  async read(blob: CityBlob): Promise<Uint8Array> {
    const stored = await this.files.get({ bucket: blob.bucket, key: blob.key });
    if (stored === null) throw new MissingCityBlobError(blob);

    const found = { sha256: sha256Hex(stored.content), size: stored.content.byteLength };
    if (found.sha256 !== blob.sha256 || found.size !== blob.size) {
      throw new CorruptCityBlobError(blob, found);
    }

    return stored.content;
  }
}
