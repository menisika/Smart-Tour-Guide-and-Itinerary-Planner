import { createHash } from 'node:crypto';

import type { City } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../../ports/object-store/testing/in-memory-object-store.ts';
import {
  MAP_ARCHIVE_MEDIA_TYPE,
  MapSourceLacksCityError,
  MapSourceNotConfiguredError,
  PmtilesCityMapCutter,
} from './city-map-cutter.ts';
import { MapArchiveError } from './map-archive.ts';
import { mapAreaOf } from './map-area.ts';
import {
  type MapExtractor,
  type MapExtractRequest,
  MapSourceUnavailableError,
} from './map-extractor.ts';
import { cityMapSettings } from './map-settings.ts';
import { writeMapArchive } from './testing/map-archive-writer.ts';

/**
 * The cutter with a double in place of the tool: what it asks to be cut, what
 * it makes of the answer, and what it refuses to publish. The real tool on a
 * real archive is `city-map-cutter.tool.test.ts`.
 */
const city: City = {
  cityId: 'somewhere',
  regionId: 'some-region',
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [30, 10],
          [30.02, 10],
          [30.02, 10.01],
          [30, 10.01],
          [30, 10],
        ],
      ],
    ],
  },
  timeZone: 'Etc/GMT-3',
  holidayCalendarId: 'some-calendar',
  graphMarginMeters: 400,
  languages: ['en'],
};

/** An archive as a cut is: tiles at the zooms named, under a header that states a depth. */
function cutOf(options: {
  readonly zooms?: readonly number[];
  readonly maxZoom?: number;
  readonly attribution?: string;
  readonly label?: string;
}): Uint8Array {
  const zooms = options.zooms ?? [0, 7, 15];
  return writeMapArchive({
    tiles: zooms.map((z) => ({
      z,
      x: 0,
      y: 0,
      content: new TextEncoder().encode(`${options.label ?? 'a tile'} at ${z}`),
    })),
    metadata: {
      name: 'a source',
      ...(options.attribution === undefined ? {} : { attribution: options.attribution }),
    },
    bounds: { west: 29, south: 9, east: 31, north: 11 },
    ...(options.maxZoom === undefined ? {} : { maxZoom: options.maxZoom }),
  });
}

class ExtractorDouble implements MapExtractor {
  readonly requests: MapExtractRequest[] = [];

  constructor(private readonly answer: (request: MapExtractRequest) => Uint8Array) {}

  extract(request: MapExtractRequest): Promise<Uint8Array> {
    this.requests.push(request);
    return new Promise((resolve) => {
      resolve(this.answer(request));
    });
  }
}

function cutterOf(
  answer: (request: MapExtractRequest) => Uint8Array,
  source: string | null = 'the configured source',
): { files: InMemoryObjectStore; extractor: ExtractorDouble; cutter: PmtilesCityMapCutter } {
  const files = new InMemoryObjectStore();
  const extractor = new ExtractorDouble(answer);
  return {
    files,
    extractor,
    cutter: new PmtilesCityMapCutter(files, extractor, cityMapSettings({ source })),
  };
}

describe('cutting the map of a city', () => {
  it('asks for the box of the boundary and the margin, out of the configured source', async () => {
    const { cutter, extractor } = cutterOf(() => cutOf({}));

    await cutter.cutMap(city);

    expect(extractor.requests).toEqual([
      { source: 'the configured source', area: mapAreaOf(city.boundary, city.graphMarginMeters) },
    ]);
    const [request] = extractor.requests;
    // Wider than the boundary: a walk that leaves the city has a map behind it.
    expect(request?.area.west).toBeLessThan(30);
    expect(request?.area.north).toBeGreaterThan(10.01);
  });

  it('asks for another box for another city: which city is an argument', async () => {
    const { cutter, extractor } = cutterOf(() => cutOf({}));
    const wider: City = { ...city, cityId: 'somewhere-wider', graphMarginMeters: 2000 };

    await cutter.cutMap(city);
    await cutter.cutMap(wider);

    expect(extractor.requests[1]?.area).toEqual(mapAreaOf(city.boundary, 2000));
    expect(extractor.requests[1]?.area).not.toEqual(extractor.requests[0]?.area);
  });

  it('puts the cut into the public bucket under the hash of its content', async () => {
    const cut = cutOf({});
    const { cutter, files } = cutterOf(() => cut);

    const map = await cutter.cutMap(city);

    const sha256 = createHash('sha256').update(cut).digest('hex');
    expect(map.archive).toEqual({
      bucket: 'public',
      key: `city-versions/maps/${sha256}.pmtiles`,
      sha256,
      size: cut.byteLength,
      mediaType: MAP_ARCHIVE_MEDIA_TYPE,
    });
    const stored = await files.get(map.archive);
    expect(stored?.mediaType).toBe('application/vnd.pmtiles');
    expect(Buffer.from(stored?.content ?? []).equals(Buffer.from(cut))).toBe(true);
  });

  it('names one object for the same cut, and writes it once', async () => {
    const { cutter, files } = cutterOf(() => cutOf({}));

    const first = await cutter.cutMap(city);
    const second = await cutter.cutMap(city);

    expect(second).toEqual(first);
    expect(files.writes).toBe(1);
  });

  it('names another object when the source gives other tiles', async () => {
    const first = await cutterOf(() => cutOf({ label: 'as drawn on one day' })).cutter.cutMap(city);
    const second = await cutterOf(() => cutOf({ label: 'as drawn on the next' })).cutter.cutMap(
      city,
    );

    expect(second.archive.sha256).not.toBe(first.archive.sha256);
    expect(second.archive.key).not.toBe(first.archive.key);
  });

  it('credits the map as the archive does, in plain text', async () => {
    const { cutter } = cutterOf(() =>
      cutOf({
        attribution:
          '<a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a>',
      }),
    );

    expect((await cutter.cutMap(city)).attribution).toBe('© OpenStreetMap');
  });

  it('credits OpenStreetMap when the archive credits nobody', async () => {
    const { cutter } = cutterOf(() => cutOf({}));

    expect((await cutter.cutMap(city)).attribution).toBe('© OpenStreetMap');
  });
});

describe('what the cutter refuses to publish', () => {
  it('cuts nothing while no source is configured', async () => {
    const { cutter, extractor, files } = cutterOf(() => cutOf({}), null);

    await expect(cutter.cutMap(city)).rejects.toBeInstanceOf(MapSourceNotConfiguredError);
    expect(extractor.requests).toEqual([]);
    expect(files.writes).toBe(0);
  });

  it('refuses a cut that holds only what the upper zooms show of everywhere', async () => {
    // What a source that draws another place answers: the tiles that cover half a continent.
    const { cutter, files } = cutterOf(() => cutOf({ zooms: [0, 3, 5], maxZoom: 15 }));

    const failure = await cutter.cutMap(city).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MapSourceLacksCityError);
    expect(failure).toMatchObject({ cityId: 'somewhere', source: 'the configured source' });
    expect((failure as Error).message).toMatch(
      /down to zoom 5, and the source goes down to zoom 15/,
    );
    expect(files.writes).toBe(0);
  });

  it('refuses a cut of no tile at all', async () => {
    const { cutter, files } = cutterOf(() => cutOf({ zooms: [], maxZoom: 15 }));

    await expect(cutter.cutMap(city)).rejects.toThrow(/the cut holds no tile/);
    expect(files.writes).toBe(0);
  });

  it('refuses what is not an archive', async () => {
    const { cutter, files } = cutterOf(() => new TextEncoder().encode('<html>Not found</html>'));

    await expect(cutter.cutMap(city)).rejects.toBeInstanceOf(MapArchiveError);
    expect(files.writes).toBe(0);
  });

  it('refuses an archive of pictures: a base map is vector tiles', async () => {
    const pictures = cutOf({});
    pictures[99] = 2; // the type of the tiles, in the header: PNG

    const { cutter, files } = cutterOf(() => pictures);

    await expect(cutter.cutMap(city)).rejects.toThrow(/holds png tiles/);
    expect(files.writes).toBe(0);
  });

  it('passes on that the source is unavailable, with the way out', async () => {
    const { cutter, files } = cutterOf(() => {
      throw new MapSourceUnavailableError('the configured source', '404 Not Found');
    });

    await expect(cutter.cutMap(city)).rejects.toThrow(/unavailable: 404 Not Found[^]*Planetiler/);
    expect(files.writes).toBe(0);
  });
});
