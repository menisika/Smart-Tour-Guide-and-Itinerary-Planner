import { placeKinds } from '@promenade/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { FaultyObjectStore } from '../../../../ports/object-store/testing/faulty-object-store.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { canonicalJsonBytes, sha256Hex } from './canonical-json.ts';
import {
  CityVersionBlobs,
  CorruptCityBlobError,
  MissingCityBlobError,
  PLACES_BLOB,
} from './city-version-blobs.ts';
import { fallbackRules1 } from './fallback-rules.ts';
import { placeOfBase } from './testing/places-of-base.ts';
import { assembleVersionPlaces } from './version-places.ts';

const { places } = assembleVersionPlaces({
  kinds: placeKinds,
  places: [placeOfBase('1'), placeOfBase('2', { kindId: 'lodging', experience: 'inside' })],
  rejectedAsStops: new Set(),
  rules: fallbackRules1,
});

describe('the files of a city version', () => {
  let files: InMemoryObjectStore;
  let blobs: CityVersionBlobs;

  beforeEach(() => {
    files = new InMemoryObjectStore();
    blobs = new CityVersionBlobs(files);
  });

  it('writes the Places as one blob of canonical JSON, named by the hash of its content', async () => {
    const blob = await blobs.writePlaces(places);
    const content = canonicalJsonBytes(places);

    expect(blob).toEqual({
      bucket: PLACES_BLOB.bucket,
      key: `${PLACES_BLOB.prefix}/${sha256Hex(content)}.json`,
      sha256: sha256Hex(content),
      size: content.byteLength,
      mediaType: 'application/json',
    });
    expect((await files.get(blob))?.content).toEqual(content);
  });

  it('writes the same Places once: the second time nothing is sent', async () => {
    const first = await blobs.writePlaces(places);
    const second = await blobs.writePlaces(places.map((place) => ({ ...place })));

    expect(second).toEqual(first);
    expect(files.writes).toBe(1);
  });

  it('reads the Places back as they were written', async () => {
    expect(await blobs.readPlaces(await blobs.writePlaces(places))).toEqual(places);
  });

  it('refuses to write what is not a Place of a version', async () => {
    const [first] = places;
    if (first === undefined) throw new Error('No Place to break.');

    await expect(blobs.writePlaces([{ ...first, popularity: -1 }])).rejects.toThrow();
    expect(files.writes).toBe(0);
  });

  it('says which blob is missing when the store does not hold it', async () => {
    const blob = await blobs.writePlaces(places);
    await files.delete(blob);

    await expect(blobs.read(blob)).rejects.toBeInstanceOf(MissingCityBlobError);
  });

  it('hands on no bytes that are not the content the manifest names', async () => {
    const blob = await blobs.writePlaces(places);
    const other = await blobs.writePlaces(places.slice(0, 1));

    // A manifest that names one object by the hash of another.
    await expect(blobs.read({ ...blob, key: other.key })).rejects.toBeInstanceOf(
      CorruptCityBlobError,
    );
  });

  it('lets a failure of the store through, for whoever asked to deal with', async () => {
    const faulty = new FaultyObjectStore(files);
    const blob = await blobs.writePlaces(places);
    faulty.inject('get', { kind: 'fail' });

    await expect(new CityVersionBlobs(faulty).read(blob)).rejects.toThrow();
    // The fault is gone with the request it failed: the next one reads the blob.
    expect(await new CityVersionBlobs(faulty).read(blob)).toHaveLength(blob.size);
  });
});
