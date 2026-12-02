import { Inject, Injectable } from '@nestjs/common';
import type { CityVersionManifest, CityVersionPlace, TravelMode } from '@promenade/contracts';

import type { PublishedCity } from '../../places.api.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { CityVersionRegister } from './city-version-register.ts';

/** What the reader asks of the register of versions. */
export type PublishedRegister = Pick<CityVersionRegister, 'publishedManifest'>;
/** What the reader asks of the files of a version. */
export type PublishedBlobs = Pick<CityVersionBlobs, 'read' | 'readPlaces'>;

/** The Places of the published version of a city, with the manifest that names them. */
export interface PublishedPlaces {
  readonly manifest: CityVersionManifest;
  readonly places: readonly CityVersionPlace[];
}

interface Held<Content> {
  readonly versionId: string;
  /** A promise, so that two requests that arrive together fetch the files once. */
  readonly content: Promise<Content>;
}

/**
 * The published version of each city, read (ADR-0009, point 4: city data is
 * loaded per city, when first needed).
 *
 * Which version is the published one is asked of the database every time —
 * a new version is read by the next request, with no timer and no signal.
 * The files of a version never change, so they are fetched once and kept:
 * for each city the Places, and the network of each Travel Mode asked for,
 * of its published version only. When another version is published the old
 * files are let go.
 */
@Injectable()
export class PublishedCities {
  private readonly placesOfCity = new Map<string, Held<readonly CityVersionPlace[]>>();
  private readonly networkOfCity = new Map<
    string,
    Held<Pick<PublishedCity, 'graph' | 'nodes' | 'matrix'>>
  >();

  constructor(
    @Inject(CityVersionRegister) private readonly register: PublishedRegister,
    @Inject(CityVersionBlobs) private readonly blobs: PublishedBlobs,
  ) {}

  /** The manifest of the published version of the city, or `null` when it has none. */
  manifest(cityId: string): Promise<CityVersionManifest | null> {
    return this.register.publishedManifest(cityId);
  }

  /** The Places of the published version of the city, or `null` when it has none. */
  async places(cityId: string): Promise<PublishedPlaces | null> {
    const manifest = await this.register.publishedManifest(cityId);
    if (manifest === null) return null;

    return { manifest, places: await this.placesOf(manifest) };
  }

  /**
   * The published version of the city with the network of the Travel Mode,
   * or `null` when the city has no published version or the version has no
   * network for that mode.
   */
  async city(cityId: string, travelMode: TravelMode): Promise<PublishedCity | null> {
    const manifest = await this.register.publishedManifest(cityId);
    if (manifest === null) return null;

    const network = manifest.networks.find((one) => one.travelMode === travelMode);
    if (network === undefined) return null;

    const [places, files] = await Promise.all([
      this.placesOf(manifest),
      held(this.networkOfCity, `${travelMode} ${cityId}`, manifest.versionId, async () => {
        const [graph, nodes, matrix] = await Promise.all([
          this.blobs.read(network.graph),
          this.blobs.read(network.nodes),
          this.blobs.read(network.matrix),
        ]);
        return { graph, nodes, matrix };
      }),
    ]);

    return { manifest, places, ...files };
  }

  private placesOf(manifest: CityVersionManifest): Promise<readonly CityVersionPlace[]> {
    return held(this.placesOfCity, manifest.cityId, manifest.versionId, () =>
      this.blobs.readPlaces(manifest.places),
    );
  }
}

/**
 * What is kept under the key if it is of this version, and otherwise what
 * `fetch` gives, kept in its place. A fetch that fails is not kept: the next
 * request tries again.
 */
function held<Content>(
  kept: Map<string, Held<Content>>,
  key: string,
  versionId: string,
  fetch: () => Promise<Content>,
): Promise<Content> {
  const known = kept.get(key);
  if (known?.versionId === versionId) return known.content;

  const content = fetch();
  const entry: Held<Content> = { versionId, content };
  kept.set(key, entry);
  content.catch(() => {
    if (kept.get(key) === entry) kept.delete(key);
  });

  return content;
}
