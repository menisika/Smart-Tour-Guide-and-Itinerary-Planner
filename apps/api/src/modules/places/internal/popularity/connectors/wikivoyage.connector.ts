import { distanceMeters } from '@promenade/geo';
import { z } from 'zod';

import type { SourceSnapshots } from '../../sources/source-snapshots.ts';
import type {
  ObserveRequest,
  PopularityObservation,
  PopularityPlace,
  PopularitySource,
  SourceReading,
} from '../popularity-source.ts';
import { keepAnswers } from './answers-document.ts';
import { normalisedName } from './names.ts';
import { plainText, templateCalls } from './wikitext.ts';
import { batchesOf, type WikimediaClient } from './wikimedia-client.ts';

/** How the listings of a city's travel guide are read and matched. */
export const wikivoyageOptionsSchema = z.strictObject({
  /** The language editions of Wikivoyage to read, where the city has a name in that language. */
  editions: z.array(z.string().regex(/^[a-z]{2,3}(-[a-z]+)?$/)),
  /** The templates of a listing. */
  templates: z.array(z.string().min(1)),
  /** The level of a listing by its type (`see`, `do`, …). */
  typeLevels: z.record(z.string(), z.number()),
  otherTypeLevel: z.number(),
  /** How far a listing without a Wikidata item may lie from the Place whose name it has. */
  strictRadiusMeters: z.number().positive(),
  /** Letters a name comparison counts as one, by the letter they become. */
  letterFolds: z.record(z.string().min(1), z.string()).default({}),
});
export type WikivoyageOptions = z.infer<typeof wikivoyageOptionsSchema>;

const pagesSchema = z.looseObject({
  query: z
    .looseObject({
      pages: z
        .array(
          z.looseObject({
            title: z.string(),
            missing: z.unknown().optional(),
            invalid: z.unknown().optional(),
            revisions: z
              .array(
                z.looseObject({
                  revid: z.number(),
                  slots: z.looseObject({ main: z.looseObject({ content: z.string() }) }),
                }),
              )
              .optional(),
          }),
        )
        .default([]),
    })
    .optional(),
});

const allPagesSchema = z.looseObject({
  query: z
    .looseObject({ allpages: z.array(z.looseObject({ title: z.string() })).default([]) })
    .optional(),
});

/** A listing of a travel guide, as it was read. */
export interface Listing {
  readonly edition: string;
  readonly page: string;
  readonly type: string;
  readonly name: string;
  readonly alt: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly wikidata: string | null;
}

interface Article {
  readonly edition: string;
  readonly title: string;
  readonly revision: number;
  readonly content: string;
}

function coordinateOf(written: string | undefined): number | null {
  if (written === undefined) return null;
  const text = written.trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

/** The listings of one page of a travel guide; a bare marker without a name is not one. */
export function listingsOf(
  article: { readonly edition: string; readonly title: string; readonly content: string },
  options: WikivoyageOptions,
): Listing[] {
  const listings: Listing[] = [];
  for (const call of templateCalls(article.content, options.templates)) {
    const params = call.params;
    const name = plainText(params['name'] ?? '');
    if (name === '') continue;
    const item = (params['wikidata'] ?? params['wdid'] ?? '').trim();
    const type = (
      call.name === 'listing' || call.name === 'marker' ? (params['type'] ?? 'other') : call.name
    )
      .trim()
      .toLowerCase();
    listings.push({
      edition: article.edition,
      page: article.title,
      type,
      name,
      alt: plainText(params['alt'] ?? ''),
      latitude: coordinateOf(params['lat']),
      longitude: coordinateOf(params['long'] ?? params['lon']),
      wikidata: /^Q[1-9][0-9]*$/.test(item) ? item : null,
    });
  }
  return listings;
}

/**
 * The Places a listing is about: those whose Wikidata item it names, or else
 * the one Place within the strict radius whose name equals one of its names.
 * Two such Places, or a name that is only similar, match nothing — a match
 * below the strict threshold is unknown, never "not there" (ADR-0030, point 7).
 */
export function placesOfListing(
  listing: Listing,
  places: readonly PopularityPlace[],
  options: WikivoyageOptions,
): { readonly places: readonly PopularityPlace[]; readonly match: 'link' | 'name' } {
  if (listing.wikidata !== null) {
    const linked = places.filter((place) => place.wikidataItem === listing.wikidata);
    if (linked.length > 0) return { places: linked, match: 'link' };
  }
  if (listing.latitude === null || listing.longitude === null) return { places: [], match: 'name' };
  const at = { latitude: listing.latitude, longitude: listing.longitude };
  const names = new Set(
    [listing.name, listing.alt]
      .filter((name) => name !== '')
      .map((name) => normalisedName(name, options.letterFolds))
      .filter((name) => name !== ''),
  );
  const near = places.filter(
    (place) =>
      distanceMeters(at, place.location) <= options.strictRadiusMeters &&
      place.names.some((name) => names.has(normalisedName(name, options.letterFolds))),
  );
  return { places: near.length === 1 ? near : [], match: 'name' };
}

/**
 * A listing in a city's travel guide on Wikivoyage (ADR-0015, point 7): a
 * marker of significance. The guide is the article of each configured
 * edition titled with the city's name in that language, with its sub-pages;
 * its listings are matched to Places by their Wikidata item, or by name and
 * position under the strict threshold. A Place no listing matches is unknown
 * to it.
 */
export class WikivoyageConnector implements PopularitySource {
  readonly sourceId = 'wikivoyage-listings';
  readonly family = 'significance';
  readonly reach = 'every-place-of-the-city';
  readonly missing = 'unknown';
  readonly licence = 'open';
  readonly licenceName = 'CC-BY-SA-4.0';

  constructor(
    private readonly client: WikimediaClient,
    private readonly snapshots: SourceSnapshots,
  ) {}

  async observe(request: ObserveRequest): Promise<SourceReading> {
    const options = wikivoyageOptionsSchema.parse(request.options);
    const articles: Article[] = [];
    for (const edition of options.editions) {
      const name = request.cityNames.find(
        (one) => one.locale.toLowerCase().split('-')[0] === edition,
      )?.name;
      if (name === undefined) continue;
      articles.push(...(await this.guideOf(edition, name)));
    }

    const listings = articles.flatMap((article) => listingsOf(article, options));
    const best = new Map<string, { level: number; record: string; match: 'link' | 'name' }>();
    for (const listing of listings) {
      const level = options.typeLevels[listing.type] ?? options.otherTypeLevel;
      const matched = placesOfListing(listing, request.places, options);
      for (const place of matched.places) {
        const known = best.get(place.placeId);
        if (known === undefined || level > known.level) {
          best.set(place.placeId, {
            level,
            record: `${listing.edition}:${listing.page}#${listing.name}`.slice(0, 512),
            match: matched.match,
          });
        }
      }
    }

    const observations: PopularityObservation[] = request.places.flatMap((place) => {
      const found = best.get(place.placeId);
      return found === undefined
        ? []
        : [
            {
              placeId: place.placeId,
              found: true,
              value: found.level,
              record: found.record,
              match: found.match,
              matchScore: found.match === 'name' ? 1 : null,
            },
          ];
    });

    if (articles.length === 0) return { period: request.day, snapshot: null, observations };
    const snapshot = await keepAnswers(this.snapshots, {
      sourceId: this.sourceId,
      address: articles
        .map((article) => `https://${article.edition}.wikivoyage.org/wiki/${article.title}`)
        .join(' ')
        .slice(0, 2048),
      day: request.day,
      content: {
        source: this.sourceId,
        articles: articles.map((article) => ({
          edition: article.edition,
          title: article.title,
          revision: article.revision,
        })),
        listings: listings.map((listing) => ({ ...listing })),
      },
    });
    return { period: request.day, snapshot, observations };
  }

  /** The article titled with the city's name in one edition, and its sub-pages. */
  private async guideOf(edition: string, cityName: string): Promise<Article[]> {
    const host = `${edition}.wikivoyage.org`;
    const main = await this.pages(host, [cityName], true);
    const [first] = main;
    if (first === undefined) return [];

    const listed = await this.client.action(
      this.sourceId,
      host,
      {
        action: 'query',
        list: 'allpages',
        apnamespace: '0',
        apprefix: `${first.title}/`,
        aplimit: '50',
      },
      allPagesSchema,
    );
    const subPages = (listed.query?.allpages ?? []).map((page) => page.title).sort();
    const rest: Article[] = [];
    for (const batch of batchesOf(subPages)) rest.push(...(await this.pages(host, batch, false)));
    return [first, ...rest].map((article) => ({ ...article, edition }));
  }

  private async pages(
    host: string,
    titles: readonly string[],
    follow: boolean,
  ): Promise<Article[]> {
    const answer = await this.client.action(
      this.sourceId,
      host,
      {
        action: 'query',
        prop: 'revisions',
        rvprop: 'content|ids',
        rvslots: 'main',
        titles: titles.join('|'),
        ...(follow ? { redirects: '1' } : {}),
      },
      pagesSchema,
    );
    return (answer.query?.pages ?? [])
      .filter((page) => page.missing === undefined && page.invalid === undefined)
      .flatMap((page) => {
        const revision = page.revisions?.[0];
        return revision === undefined
          ? []
          : [
              {
                edition: '',
                title: page.title,
                revision: revision.revid,
                content: revision.slots.main.content,
              },
            ];
      })
      .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  }
}
