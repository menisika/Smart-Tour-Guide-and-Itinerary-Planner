/**
 * The reader of photographs (S1.11-01, brought forward from S1.4-01; KNW-17,
 * NFR-19; ADR-0011, points 4 and 11; ADR-0010, points 3 and 5). For each
 * Place with a Wikidata item and no reading yet:
 *
 * 1. its item's image (P18) is read from Wikidata, fifty items a request;
 * 2. the file is read from Wikimedia Commons, fifty files a request, at the
 *    two widths a photograph is kept at — its thumbnail, its file page, and
 *    who made it under which licence;
 * 3. a file whose licence does not allow reuse — anything but public domain,
 *    CC0, CC BY and CC BY-SA — or whose author is not stated is not kept, and
 *    is counted by its licence;
 * 4. both thumbnails are fetched and put in the public bucket under the hash
 *    of their content, and the photograph is kept with its author as plain
 *    text, its licence, its file page and the day it was read.
 *
 * Every request goes through the client of every Source, which names the
 * client, keeps the stated limit of Wikimedia and obeys "retry after". A
 * Place gets its reading only once all of it is kept, so a run that stops —
 * a Source that does not answer, a file that cannot be fetched — leaves the
 * rest to the next run and changes nothing it kept; a run repeated asks
 * nothing of a Place read before.
 */
import type { ObjectStore } from '../../../../ports/object-store/index.ts';
import { readWikidataItems } from '../popularity/connectors/wikidata-items.ts';
import { batchesOf, type WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import {
  SourceAskedToWaitError,
  SourceUnavailableError,
  type SourceTally,
} from '../sources/source-client.ts';
import {
  authorOf,
  COMMONS_HOST,
  COMMONS_METADATA_FIELDS,
  COMMONS_SOURCE,
  type CommonsFile,
  fileTitleOf,
  filesOfAnswer,
  imageInfoAnswerSchema,
  licenceNameOf,
  licenceUrlOf,
  reusableLicence,
} from './commons.ts';
import type { PhotoReading, PhotoStore, StoredPhoto, StoredWidth } from './photo-store.ts';

/** The Source Wikidata is read from, as the gathering names it. */
export const WIKIDATA_SOURCE = 'wikidata';

/** The property of a Wikidata item that names its image. */
export const IMAGE_PROPERTY = 'P18';

/**
 * The widths a photograph is kept at, in pixels: one for the square of a
 * stop — 44 points at three pixels a point, cut square from a landscape —
 * and one for the head of a page. Both are widths Wikimedia serves
 * thumbnails at without making them for the asking.
 */
export interface PhotoWidths {
  readonly small: number;
  readonly large: number;
}

export const PHOTO_WIDTHS: PhotoWidths = { small: 330, large: 1280 };

/** Where the photographs lie in the public bucket. */
export const PHOTOS_PREFIX = 'photos/places';

/** A Place to read, with the Wikidata item that is its. */
export interface PlaceToRead {
  readonly placeId: string;
  readonly item: string;
}

/** What one run of the reader did. */
export interface PhotoReadReport {
  /** The Places it was given. */
  readonly asked: number;
  /** Of those, the ones read before, left alone. */
  readonly alreadyRead: number;
  readonly kept: number;
  /** Places whose item names no image, or a file Commons does not have. */
  readonly noImage: number;
  /** Files whose licence does not allow reuse, by the licence Commons states. */
  readonly refused: Readonly<Record<string, number>>;
  /** Files whose author is not stated. */
  readonly noAuthor: number;
  /** Places not read in this run, with why: the next run reads them. */
  readonly failed: readonly string[];
  /** Why the run ended before its last Place, or `null`. */
  readonly stopped: string | null;
  /** The requests sent to each Source. */
  readonly requests: Readonly<Record<string, SourceTally>>;
}

export interface PhotoReaderParts {
  readonly wikimedia: WikimediaClient;
  readonly files: ObjectStore;
  readonly store: PhotoStore;
  readonly widths?: PhotoWidths;
}

const MEDIA_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** The file of each title at one width. */
async function filesAt(
  wikimedia: WikimediaClient,
  titles: readonly string[],
  width: number,
): Promise<Map<string, CommonsFile>> {
  const files = new Map<string, CommonsFile>();
  for (const batch of batchesOf([...titles])) {
    const answer = await wikimedia.action(
      COMMONS_SOURCE,
      COMMONS_HOST,
      {
        action: 'query',
        prop: 'imageinfo',
        titles: batch.join('|'),
        iiprop: 'url|extmetadata|mime',
        iiurlwidth: String(width),
        iiextmetadatafilter: COMMONS_METADATA_FIELDS,
        iiextmetadatalanguage: 'en',
      },
      imageInfoAnswerSchema,
    );
    for (const [title, file] of filesOfAnswer(answer, batch)) files.set(title, file);
  }
  return files;
}

export class PhotoReader {
  private readonly widths: PhotoWidths;

  constructor(private readonly parts: PhotoReaderParts) {
    this.widths = parts.widths ?? PHOTO_WIDTHS;
  }

  async read(places: readonly PlaceToRead[], now: Date): Promise<PhotoReadReport> {
    const { wikimedia, store } = this.parts;
    const unique = [...new Map(places.map((place) => [place.placeId, place])).values()];
    const read = await store.readIn(unique.map((place) => place.placeId));
    const pending = unique.filter((place) => !read.has(place.placeId));

    let kept = 0;
    let noImage = 0;
    let noAuthor = 0;
    const refused: Record<string, number> = {};
    const failed: string[] = [];
    let stopped: string | null = null;
    const reading = (
      place: PlaceToRead,
      outcome: PhotoReading['outcome'],
      fileTitle: string | null,
      licence: string | null,
    ): PhotoReading => ({
      placeId: place.placeId,
      item: place.item,
      fileTitle,
      outcome,
      licence,
      readAt: now,
    });

    try {
      if (pending.length > 0) {
        const items = await readWikidataItems(
          wikimedia,
          WIKIDATA_SOURCE,
          pending.map((place) => place.item),
        );
        const fileOf = new Map<string, string>();
        for (const place of pending) {
          const name = items.get(place.item)?.claims[IMAGE_PROPERTY]?.[0];
          if (name !== undefined) fileOf.set(place.placeId, fileTitleOf(name));
        }
        const titles = [...new Set(fileOf.values())].sort();
        const small = await filesAt(wikimedia, titles, this.widths.small);
        const large = await filesAt(wikimedia, titles, this.widths.large);

        for (const place of pending) {
          const title = fileOf.get(place.placeId);
          const smallFile = title === undefined ? undefined : small.get(title);
          const largeFile = title === undefined ? undefined : large.get(title);
          if (title === undefined || smallFile === undefined || largeFile === undefined) {
            await store.record(reading(place, 'no-image', title ?? null, null), null);
            noImage += 1;
            continue;
          }
          const { metadata } = smallFile;
          const stated = metadata['LicenseShortName'] ?? metadata['License'] ?? null;
          const family = reusableLicence(metadata);
          if (family === null) {
            const name = stated ?? 'not stated';
            refused[name] = (refused[name] ?? 0) + 1;
            await store.record(reading(place, 'licence-refused', title, stated), null);
            continue;
          }
          const author = authorOf(metadata);
          if (author === null) {
            await store.record(reading(place, 'no-author', title, stated), null);
            noAuthor += 1;
            continue;
          }
          let widths: { small: StoredWidth; large: StoredWidth };
          try {
            widths = {
              small: await this.keep(smallFile),
              large: await this.keep(largeFile),
            };
          } catch (error) {
            if (
              error instanceof SourceAskedToWaitError ||
              !(error instanceof SourceUnavailableError)
            ) {
              throw error;
            }
            failed.push(`${place.item}: ${error.message}`);
            continue;
          }
          const licence = licenceNameOf(metadata, family);
          const photo: StoredPhoto = {
            placeId: place.placeId,
            fileTitle: title,
            ...widths,
            author,
            licence,
            licenceUrl: licenceUrlOf(metadata),
            filePage: smallFile.page,
            retrievedAt: now,
          };
          await store.record(reading(place, 'kept', title, licence), photo);
          kept += 1;
        }
      }
    } catch (error) {
      if (!(error instanceof SourceUnavailableError)) throw error;
      stopped = error.message;
    }

    return {
      asked: unique.length,
      alreadyRead: unique.length - pending.length,
      kept,
      noImage,
      refused,
      noAuthor,
      failed,
      stopped,
      requests: {
        [WIKIDATA_SOURCE]: wikimedia.sources.tally(WIKIDATA_SOURCE),
        [COMMONS_SOURCE]: wikimedia.sources.tally(COMMONS_SOURCE),
      },
    };
  }

  /** Fetches a thumbnail and puts it in the public bucket under the hash of its content. */
  private async keep(file: CommonsFile): Promise<StoredWidth> {
    const answer = await this.parts.wikimedia.sources.send(COMMONS_SOURCE, file.thumbnail.url, {
      headers: { Accept: 'image/*' },
    });
    const mediaType = (answer.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
    const extension = MEDIA_EXTENSIONS[mediaType];
    if (extension === undefined) {
      await answer.body?.cancel();
      throw new SourceUnavailableError(
        COMMONS_SOURCE,
        `${file.thumbnail.url} answered "${mediaType}", which is no photograph`,
      );
    }
    const content = new Uint8Array(await answer.arrayBuffer());
    const stored = await this.parts.files.put({
      bucket: 'public',
      prefix: PHOTOS_PREFIX,
      content,
      mediaType,
      extension,
    });
    return { key: stored.key, sha256: stored.sha256, width: file.thumbnail.width };
  }
}
