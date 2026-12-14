import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  PLACE_PHOTOS_API,
  type PlacePhotosApi,
  type PlaceReferrers,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../src/modules/places/index.ts';
import {
  townGatheringFile,
  townRecordings,
  townSourcesDir,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { fileTitleOf } from '../src/modules/places/internal/photos/commons.ts';
import { ROUTE_PLACE_REFERENCES } from '../src/modules/planning/index.ts';
import {
  answered,
  ask,
  type FixedTown,
  publishFixedTown,
  routesOf,
  type RunningPlanning,
  townRequest,
} from './planning-fixed-town.ts';

/**
 * The photographs of Places (S1.11-01; `KNW-17`, `NFR-19`) over the fixed
 * town gathered from its Source doubles, against the Postgres and the object
 * storage of the compose environment: read from the answers recorded for
 * Wikidata and Wikimedia Commons, kept in the public bucket with their author,
 * licence and file page, and named with the Places of the Routes offered.
 */
interface PhotoRow {
  place_id: string;
  file_title: string;
  small_key: string;
  small_sha256: string;
  large_key: string;
  large_sha256: string;
  author: string;
  licence: string;
  licence_url: string | null;
  file_page: string;
}

/** The titles of the files the town's recorded items name as their image. */
async function imagesOf(items: readonly string[]): Promise<string[]> {
  const entities = JSON.parse(
    await readFile(join(townSourcesDir, 'wikidata/entities.json'), 'utf8'),
  ) as {
    entities: Record<
      string,
      { claims: Record<string, { mainsnak: { datavalue: { value: string } } }[]> }
    >;
  };
  return items.map((item) =>
    fileTitleOf(entities.entities[item]?.claims['P18']?.[0]?.mainsnak.datavalue.value ?? ''),
  );
}

describe('the photographs of the gathered town', () => {
  let fixed: FixedTown;
  let running: RunningPlanning;
  let photos: PlacePhotosApi;
  let cityId: string;

  const rows = async () =>
    (
      await fixed.database.query<PhotoRow>(
        `select place_id::text as place_id, file_title, small_key, small_sha256, large_key,
                large_sha256, author, licence, licence_url, file_page
           from places.place_photo order by place_id`,
      )
    ).rows;

  beforeAll(async () => {
    fixed = await publishFixedTown();
    running = await fixed.start();
    cityId = fixed.town.manifest.cityId;
    await running.app.get<PlacesGatheringApi>(PLACES_GATHERING_API).gather({
      gatheringFile: townGatheringFile,
      recordings: townRecordings,
      referrers: running.app.get<PlaceReferrers>(ROUTE_PLACE_REFERENCES),
    });
    photos = running.app.get<PlacePhotosApi>(PLACE_PHOTOS_API);
  }, 180_000);

  afterAll(async () => {
    await fixed.close();
  });

  it('keeps each file whose licence allows reuse at two widths in the public bucket, with its author, licence and file page, and refuses the others', async () => {
    const report = await photos.readPhotos({
      cityId,
      items: null,
      recordings: townRecordings,
      now: new Date('2030-01-07T08:00:00Z'),
    });

    expect(report).toMatchObject({
      cityId,
      unknownItems: [],
      alreadyRead: 0,
      kept: 3,
      refused: { GFDL: 1 },
      noAuthor: 0,
      failed: [],
      stopped: null,
    });
    const kept = await rows();
    // The files the town hall, the history museum and the old bridge name, as recorded.
    expect(kept.map((row) => row.file_title).sort()).toEqual(
      (await imagesOf(['Q900000011', 'Q900000012', 'Q900000016'])).sort(),
    );
    // A Custom Place of a Route is no Place of the base, and is asked about with the others.
    const shown = await photos.photosOf([
      'custom:6a0c3e2b-8f1d-4a57-9c3e-2b1d0f8e7a65',
      ...kept.map((row) => row.place_id),
    ]);
    expect(shown.size).toBe(kept.length);
    for (const row of kept) {
      expect(row).toMatchObject({ licence: 'CC0', author: expect.any(String) as string });
      expect(row.file_page).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      const photo = shown.get(row.place_id);
      expect(photo?.sourcePage).toBe(row.file_page);
      // Both widths are served by the public bucket, as they were read.
      for (const [url, sha256] of [
        [photo?.url, row.small_sha256],
        [photo?.largeUrl, row.large_sha256],
      ] as const) {
        const answer = await fetch(url ?? '');
        expect(answer.status).toBe(200);
        const content = new Uint8Array(await answer.arrayBuffer());
        expect(createHash('sha256').update(content).digest('hex')).toBe(sha256);
      }
    }
  });

  it('asks the Sources nothing and changes nothing when run again', async () => {
    const before = await rows();

    const report = await photos.readPhotos({
      cityId,
      items: null,
      recordings: townRecordings,
      now: new Date('2030-02-07T08:00:00Z'),
    });

    expect(report.kept).toBe(0);
    expect(report.alreadyRead).toBe(report.asked);
    for (const tally of Object.values(report.requests)) expect(tally.sent).toBe(0);
    expect(await rows()).toEqual(before);
  });

  it('names the photograph of each Place of the Routes offered that has one', async () => {
    const response = await answered(await ask(running, townRequest(fixed.town)));
    const kept = new Map((await rows()).map((row) => [row.place_id, row]));

    const shown = [
      ...response.places,
      ...routesOf(response).flatMap((offered) => offered.travel?.spares ?? []),
    ];
    expect(shown.some((place) => place.photo !== undefined)).toBe(true);
    for (const place of shown) {
      expect(place.photo?.sourcePage).toBe(kept.get(place.placeId)?.file_page);
    }
  });
});
