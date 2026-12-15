import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import { townRecordings, townSourcesDir } from '../gathering/testing/town-sources.ts';
import {
  defaultSourceClientSettings,
  SourceClient,
  type SourceFetch,
} from '../sources/source-client.ts';
import { RecordedSourceAnswers } from '../sources/source-recordings.ts';
import { ManualClock, TEST_USER_AGENT } from '../sources/testing/fake-sources.ts';
import { COMMONS_SOURCE, fileTitleOf } from './commons.ts';
import { PHOTOS_PREFIX, PhotoReader, type PlaceToRead, WIKIDATA_SOURCE } from './photo-reader.ts';
import { InMemoryPhotoStore } from './photo-store.ts';

/**
 * The reader of photographs on the answers recorded for the fixed town
 * (`fixtures/small-fixed-city/sources`, S1.11-01): its town hall, history
 * museum and old bridge name files of Commons under CC0, its planetarium a
 * file under the GFDL alone, and its other items no image. No test reaches a
 * Source.
 */
const NOW = new Date('2030-01-07T08:00:00Z');

/** The items of the town, as places of a test: invented identifiers of Places. */
const PLACES: readonly PlaceToRead[] = [
  { placeId: '11', item: 'Q900000011' },
  { placeId: '12', item: 'Q900000012' },
  { placeId: '14', item: 'Q900000014' },
  { placeId: '16', item: 'Q900000016' },
  { placeId: '17', item: 'Q900000017' },
];

interface Sent {
  readonly url: string;
  readonly userAgent: string | undefined;
}

async function recorded(): Promise<SourceFetch> {
  return (await RecordedSourceAnswers.read(townRecordings)).fetch;
}

/** A reader over `fetch`, keeping every request it sends. */
function readerOver(
  fetch: SourceFetch,
  files: InMemoryObjectStore,
  store: InMemoryPhotoStore,
): { readonly reader: PhotoReader; readonly sent: Sent[] } {
  const sent: Sent[] = [];
  const client = new SourceClient(
    (url, init) => {
      sent.push({ url, userAgent: init.headers['User-Agent'] });
      return fetch(url, init);
    },
    { ...defaultSourceClientSettings, userAgent: TEST_USER_AGENT },
    new ManualClock(),
  );
  return {
    reader: new PhotoReader({ wikimedia: new WikimediaClient(client), files, store }),
    sent,
  };
}

/** What the town's recordings say of an item's image: its title, its file page, its thumbnail at a width. */
async function recordedImage(item: string, width = 1280) {
  const entities = JSON.parse(
    await readFile(join(townSourcesDir, 'wikidata/entities.json'), 'utf8'),
  ) as {
    entities: Record<
      string,
      { claims: Record<string, { mainsnak: { datavalue: { value: string } } }[]> }
    >;
  };
  const name = entities.entities[item]?.claims['P18']?.[0]?.mainsnak.datavalue.value ?? '';
  const title = fileTitleOf(name);
  const answer = JSON.parse(
    await readFile(join(townSourcesDir, `commons/imageinfo-${String(width)}.json`), 'utf8'),
  ) as {
    query: {
      pages: { title: string; imageinfo: { thumburl: string; descriptionurl: string }[] }[];
    };
  };
  const page = answer.query.pages.find((one) => one.title === title)?.imageinfo[0];
  return { title, page: page?.descriptionurl ?? '', thumbnail: page?.thumburl ?? '' };
}

async function sha256Of(file: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(join(townSourcesDir, file)))
    .digest('hex');
}

describe('the photographs of Places from Wikidata and Wikimedia Commons (KNW-17, NFR-19)', () => {
  it('keeps the file of each item whose licence allows reuse, at two widths in the public bucket, with its author, licence and file page', async () => {
    const files = new InMemoryObjectStore();
    const store = new InMemoryPhotoStore();
    const { reader, sent } = readerOver(await recorded(), files, store);

    const report = await reader.read(PLACES, NOW);

    expect(report).toMatchObject({
      asked: 5,
      alreadyRead: 0,
      kept: 3,
      noImage: 1,
      refused: { GFDL: 1 },
      noAuthor: 0,
      failed: [],
      stopped: null,
    });
    const townHall = store.photos.get('11');
    const townHallImage = await recordedImage('Q900000011');
    expect(townHall).toEqual({
      placeId: '11',
      fileTitle: townHallImage.title,
      small: {
        key: `${PHOTOS_PREFIX}/${await sha256Of('commons/town-hall-330.jpg')}.jpg`,
        sha256: await sha256Of('commons/town-hall-330.jpg'),
        width: 330,
      },
      large: {
        key: `${PHOTOS_PREFIX}/${await sha256Of('commons/town-hall-1280.jpg')}.jpg`,
        sha256: await sha256Of('commons/town-hall-1280.jpg'),
        width: 1280,
      },
      author: 'Jebulon',
      licence: 'CC0',
      licenceUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
      filePage: townHallImage.page,
      retrievedAt: NOW,
    });
    for (const photo of store.photos.values()) {
      for (const width of [photo.small, photo.large]) {
        const object = await files.head({ bucket: 'public', key: width.key });
        expect(object?.mediaType).toBe('image/jpeg');
      }
    }
    expect(store.readings.get('14')).toMatchObject({
      outcome: 'licence-refused',
      fileTitle: (await recordedImage('Q900000014')).title,
      licence: 'GFDL',
    });
    expect(store.readings.get('17')).toMatchObject({ outcome: 'no-image', fileTitle: null });

    // A file refused is never fetched; every request names the client and nothing else.
    const refusedFile = await recordedImage('Q900000014');
    expect(sent.some(({ url }) => url === refusedFile.thumbnail)).toBe(false);
    expect(new Set(sent.map(({ userAgent }) => userAgent))).toEqual(new Set([TEST_USER_AGENT]));
    expect(report.requests).toEqual({
      [WIKIDATA_SOURCE]: { sent: 1, throttled: 0, failed: 0 },
      [COMMONS_SOURCE]: { sent: 2 + 6, throttled: 0, failed: 0 },
    });
  });

  it('asks nothing and changes nothing when run again', async () => {
    const files = new InMemoryObjectStore();
    const store = new InMemoryPhotoStore();
    await readerOver(await recorded(), files, store).reader.read(PLACES, NOW);
    const writes = files.writes;
    const kept = new Map(store.photos);

    const again = readerOver(await recorded(), files, store);
    const report = await again.reader.read(PLACES, new Date('2030-02-01T00:00:00Z'));

    expect(report).toMatchObject({ asked: 5, alreadyRead: 5, kept: 0, noImage: 0, refused: {} });
    expect(again.sent).toEqual([]);
    expect(files.writes).toBe(writes);
    expect(store.photos).toEqual(kept);
  });

  it('stops when a Source does not answer, keeps nothing half-read, and the next run goes on', async () => {
    const files = new InMemoryObjectStore();
    const store = new InMemoryPhotoStore();
    const down: SourceFetch = () => Promise.resolve(new Response('down', { status: 500 }));

    const stopped = await readerOver(down, files, store).reader.read(PLACES, NOW);

    expect(stopped.stopped).toMatch(/answered 500/);
    expect(store.readings.size).toBe(0);
    expect(files.writes).toBe(0);

    const report = await readerOver(await recorded(), files, store).reader.read(PLACES, NOW);
    expect(report).toMatchObject({ alreadyRead: 0, kept: 3, stopped: null });
  });

  it('leaves a Place whose thumbnail cannot be fetched to the next run, and keeps the others', async () => {
    const files = new InMemoryObjectStore();
    const store = new InMemoryPhotoStore();
    const answers = await recorded();
    const bridge = await recordedImage('Q900000016');
    const bridgeGone: SourceFetch = (url, init) =>
      url === bridge.thumbnail
        ? Promise.resolve(new Response('gone', { status: 404 }))
        : answers(url, init);

    const report = await readerOver(bridgeGone, files, store).reader.read(PLACES, NOW);

    expect(report.kept).toBe(2);
    expect(report.failed).toEqual([expect.stringMatching(/^Q900000016: .*answered 404/)]);
    expect(store.readings.has('16')).toBe(false);

    const next = await readerOver(answers, files, store).reader.read(PLACES, NOW);
    expect(next).toMatchObject({ alreadyRead: 4, kept: 1 });
    expect(store.photos.get('16')?.author).toBe('DimiTalen');
  });
});
