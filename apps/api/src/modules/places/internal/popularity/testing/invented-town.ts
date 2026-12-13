import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { z } from 'zod';

import { STARTING_POPULARITY_CONFIG } from '../popularity-config.ts';
import {
  type ObserveRequest,
  type PopularityCityName,
  type PopularityPlace,
  sharedOfOneRun,
} from '../popularity-source.ts';
import { actionOf, FakeSources } from '../../sources/testing/fake-sources.ts';
import { qrankOptionsSchema } from '../connectors/qrank.connector.ts';
import { WIKIDATA_HOST } from '../connectors/wikidata-items.ts';
import { placeOf } from './in-memory-popularity-places.ts';

/** The fixtures of the invented town: `apps/api/fixtures/popularity/invented-town`. */
export const INVENTED_TOWN_DIR = join(
  import.meta.dirname,
  '../../../../../../fixtures/popularity/invented-town',
);

const townSchema = z.object({
  cityId: z.string(),
  cityNames: z.array(z.object({ locale: z.string(), name: z.string() })),
  places: z.array(
    z.object({
      placeId: z.string(),
      kindId: z.string(),
      areaIds: z.array(z.string()),
      tags: z.record(z.string(), z.string()),
      location: z.object({ latitude: z.number(), longitude: z.number() }),
      names: z.array(z.string()),
    }),
  ),
});

/** The Places and the names of the invented town. */
export function inventedTown(): {
  readonly cityId: string;
  readonly cityNames: readonly PopularityCityName[];
  readonly places: readonly PopularityPlace[];
} {
  const town = townSchema.parse(
    JSON.parse(readFileSync(join(INVENTED_TOWN_DIR, 'town.json'), 'utf8')),
  );
  return {
    cityId: town.cityId,
    cityNames: town.cityNames,
    places: town.places.map(({ placeId, ...rest }) => placeOf(placeId, rest)),
  };
}

/** A file of the invented town, parsed as JSON. */
export function townAnswer(name: string): unknown {
  return JSON.parse(readFileSync(join(INVENTED_TOWN_DIR, name), 'utf8'));
}

/** A file of the invented town, as text. */
export function townText(name: string): string {
  return readFileSync(join(INVENTED_TOWN_DIR, name), 'utf8');
}

/** The day the runs of the connectors' tests take place on. */
export const TOWN_DAY = '2031-01-06';

/** The options the starting configuration gives a Source. */
export function startingOptionsOf(sourceId: string): unknown {
  const settings = STARTING_POPULARITY_CONFIG.settings.sources[sourceId];
  if (settings === undefined)
    throw new Error(`The starting configuration names no Source "${sourceId}".`);
  return settings.options;
}

/**
 * What a run hands a Source for the invented town: its Places and names, the
 * Source's options of the starting configuration unless others are given,
 * and what the Sources of one run share — pass the same `shared` to two
 * requests to put them in one run.
 */
export function townRequest(
  sourceId: string,
  rest: Partial<Pick<ObserveRequest, 'options' | 'places' | 'cityNames' | 'shared' | 'day'>> = {},
): ObserveRequest {
  const town = inventedTown();
  return {
    cityId: town.cityId,
    cityNames: rest.cityNames ?? town.cityNames,
    places: rest.places ?? town.places,
    options: rest.options ?? startingOptionsOf(sourceId),
    day: rest.day ?? TOWN_DAY,
    shared: rest.shared ?? sharedOfOneRun(),
  };
}

/**
 * Every Source of popularity of the invented town as one double of the
 * network: the items of Wikidata, the file of QRank — its day by HEAD, its
 * content compressed as the real one is — and the English guide of the town
 * in Wikivoyage with its one sub-page, with no Russian article.
 */
export function townSources(): FakeSources {
  const qrank = qrankOptionsSchema.parse(startingOptionsOf('qrank')).address;
  const english = inventedTown().cityNames.find((one) => one.locale === 'en')?.name ?? '';
  return new FakeSources()
    .on(actionOf(WIKIDATA_HOST, { action: 'wbgetentities' }), {
      body: townAnswer('wikidata-entities.json'),
    })
    .on((url) => url.href === qrank, {
      headers: { 'Last-Modified': 'Mon, 30 Dec 2030 06:00:00 GMT' },
      body: new Uint8Array(gzipSync(townText('qrank.csv'))),
    })
    .on(actionOf('en.wikivoyage.org', { prop: 'revisions', titles: english }), {
      body: townAnswer('wikivoyage-en-guide.json'),
    })
    .on(actionOf('en.wikivoyage.org', { list: 'allpages', apprefix: `${english}/` }), {
      body: townAnswer('wikivoyage-en-sub-pages.json'),
    })
    .on(actionOf('en.wikivoyage.org', { prop: 'revisions', titles: `${english}/Old Town` }), {
      body: townAnswer('wikivoyage-en-old-town.json'),
    })
    .on(actionOf('ru.wikivoyage.org', { prop: 'revisions' }), {
      body: townAnswer('wikivoyage-ru-missing.json'),
    });
}
